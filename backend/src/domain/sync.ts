/**
 * Protocolo de sincronización offline-first.
 * push: operaciones idempotentes por opId con control optimista (baseVersion) y fusión por campos
 *       cuando los cambios del servidor y del cliente no se solapan.
 * pull: feed incremental basado en change_log.seq (cursor opaco), devolviendo el estado actual del registro.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { all, get, run, transaction } from '../db/database.js';
import { ENTITIES, entityFor, writeSchema, type EntitySpec } from '../db/entities.js';
import { type Ctx, create, lacksRequiredParent, serialize, softDelete, update, withMissingRefs } from '../db/repository.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { isSharedCatalogId } from '../modules/people.js';
import { nowIso, uuid } from '../lib/util.js';

type Rec = Record<string, unknown>;

export const pushSchema = z.object({
  deviceId: z.string().uuid(),
  operations: z
    .array(
      z.object({
        opId: z.string().uuid(),
        entity: z.string(),
        entityId: z.string().uuid(),
        op: z.enum(['upsert', 'delete']),
        baseVersion: z.number().int().min(0).nullable().optional(),
        data: z.record(z.string(), z.unknown()).optional(),
        clientUpdatedAt: z.string().optional(),
      }),
    )
    .max(500),
});
export type PushBody = z.infer<typeof pushSchema>;
type Op = PushBody['operations'][number];

export interface OpResult {
  opId: string;
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  entity: string;
  entityId: string;
  version: number | null;
  serverRecord: Rec | null;
  conflictId: string | null;
  merged?: boolean;
  error: { code: string; message: string; details?: unknown[] } | null;
}

function writableData(spec: EntitySpec, data: Rec = {}): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(data)) {
    const f = spec.fields[k];
    if (f && !f.readOnly) out[k] = v;
  }
  return out;
}

/** Campos que cambiaron en el servidor desde baseVersion (según el historial). */
function serverChangedFields(ctx: Ctx, spec: EntitySpec, id: string, baseVersion: number, current: Rec): Set<string> | null {
  const firstAfter = get(ctx.db, 'SELECT before_data FROM change_log WHERE entity = ? AND entity_id = ? AND version > ? ORDER BY seq LIMIT 1', spec.resource, id, baseVersion);
  if (!firstAfter?.before_data) return null; // sin instantánea: no se puede fusionar con seguridad
  const snap = JSON.parse(String(firstAfter.before_data)) as Rec;
  if (Number(snap.version) !== baseVersion) return null;
  const changed = new Set<string>();
  for (const k of Object.keys(spec.fields)) if (JSON.stringify(snap[k]) !== JSON.stringify(current[k])) changed.add(k);
  if (JSON.stringify(snap.deletedAt) !== JSON.stringify(current.deletedAt)) changed.add('deletedAt');
  return changed;
}

function recordConflict(ctx: Ctx, deviceId: string, op: Op, server: Rec): string {
  const id = uuid();
  run(ctx.db, 'INSERT INTO sync_conflicts (id, user_id, device_id, op_id, entity, entity_id, base_version, server_version, client_data, server_data, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.userId, deviceId, op.opId, op.entity, op.entityId, op.baseVersion ?? null, Number(server.version), JSON.stringify({ op: op.op, data: op.data ?? {} }), JSON.stringify(server), 'open', nowIso());
  return id;
}

/** Registros únicos por usuario: aunque cada dispositivo use su propio id, hablan de lo mismo. */
const NATURAL_KEYS: Record<string, Array<[field: string, column: string]>> = {
  profiles: [],
  preferences: [],
  'personal-records': [['exerciseId', 'exercise_id'], ['recordType', 'record_type']],
  'exercise-preferences': [['exerciseId', 'exercise_id']],
};
function findByNaturalKey(ctx: Ctx, spec: EntitySpec, data: Rec) {
  const key = NATURAL_KEYS[spec.resource];
  if (!key || key.some(([f]) => typeof data[f] !== 'string')) return undefined;
  const where = ['user_id = ?', 'deleted_at IS NULL', ...key.map(([, c]) => `${c} = ?`)].join(' AND ');
  return get(ctx.db, `SELECT * FROM ${spec.table} WHERE ${where}`, ctx.userId, ...key.map(([f]) => data[f]));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isBlank = (v: unknown) => v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && v.length === 0);
const withoutNulls = (data: Rec): Rec => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null && v !== undefined));

/**
 * El cliente envía un registro que cree nuevo (sin baseVersion) y el servidor ya lo tiene: app reinstalada,
 * otro PC o plantilla repetida. Sólo se completan huecos; si hay valores distintos, decide el usuario.
 */
function clientWinsOverExisting(ctx: Ctx, spec: EntitySpec, current: Rec, changes: Rec): boolean {
  if (spec.resource === 'exercise-preferences') return true;
  if (spec.resource === 'preferences' && current.version === 1) {
    // Preferencias por defecto creadas por el propio servidor: nadie las ha elegido todavía
    const first = get(ctx.db, "SELECT origin FROM change_log WHERE entity = 'preferences' AND entity_id = ? AND version = 1", current.id);
    if (first && first.origin !== 'sync') return true;
  }
  return Object.keys(changes).every((k) => isBlank(current[k]));
}

function park(ctx: Ctx, deviceId: string, op: Op): void {
  run(ctx.db, 'INSERT OR IGNORE INTO sync_parked_operations (op_id, user_id, device_id, entity, entity_id, op, base_version, data, client_updated_at, received_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    op.opId, ctx.userId, deviceId, op.entity, op.entityId, op.op, op.baseVersion ?? null, JSON.stringify(op.data ?? {}), op.clientUpdatedAt ?? null, nowIso());
}

/** Vuelve a intentar lo apartado: se guarda si ya llegó aquello de lo que depende. */
function retryParked(ctx: Ctx): void {
  for (const r of all(ctx.db, 'SELECT * FROM sync_parked_operations WHERE user_id = ? ORDER BY received_at, base_version, rowid', ctx.userId)) {
    const spec = entityFor(String(r.entity));
    if (!spec) continue;
    const data = JSON.parse(String(r.data)) as Rec;
    if (lacksRequiredParent(ctx, spec, data)) continue;
    transaction(ctx.db, () => {
      // Si el registro ya existe, el teléfono envió después una versión más reciente
      if (!get(ctx.db, `SELECT 1 AS x FROM ${spec.table} WHERE id = ?`, r.entity_id)) {
        const merged = { ...writableData(spec, data), id: r.entity_id };
        if (!writeSchema(spec, 'create').safeParse(writableData(spec, data)).success) return;
        create({ ...ctx, deviceId: String(r.device_id) }, spec.resource, merged, { origin: 'sync' });
      }
      run(ctx.db, 'DELETE FROM sync_parked_operations WHERE op_id = ?', r.op_id);
    });
  }
}

function applyOp(ctx: Ctx, deviceId: string, op: Op): OpResult {
  const base: OpResult = { opId: op.opId, status: 'applied', entity: op.entity, entityId: op.entityId, version: null, serverRecord: null, conflictId: null, error: null };
  const spec = entityFor(op.entity);
  if (!spec) {
    // App más nueva que este servidor: el cambio se guarda completo para no perderlo ni frenar los demás
    if (!/^[a-z][a-z0-9-]{1,60}$/.test(op.entity)) return { ...base, status: 'rejected', error: { code: 'VALIDATION_ERROR', message: 'Entidad desconocida' } };
    park(ctx, deviceId, op);
    return base;
  }
  const data = writableData(spec, op.data);
  const own = get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, op.entityId);
  const row = own ?? (op.op === 'upsert' ? findByNaturalKey(ctx, spec, data) : undefined);
  // Catálogo de fábrica (músculos, equipos, ejercicios): ya lo trajo otra persona y es el mismo en todos los teléfonos
  if (row && row.user_id !== null && row.user_id !== ctx.userId && isSharedCatalogId(op.entityId)) return base;
  if (row && row.user_id !== null && row.user_id !== ctx.userId) return { ...base, status: 'rejected', error: { code: 'FORBIDDEN', message: 'El registro pertenece a otro usuario' } };
  const current = row ? serialize(spec, row)! : null;
  const sctx: Ctx = { ...ctx, deviceId };
  const entityId = row ? String(row.id) : op.entityId;
  const baseVersion = own ? op.baseVersion ?? null : null;
  const conflict = (record: Rec, clientData = op.data): OpResult => {
    const server = withMissingRefs(ctx, spec, record);
    return {
      ...base, status: 'conflict', version: Number(server.version), serverRecord: server,
      conflictId: recordConflict(ctx, deviceId, { ...op, entityId, data: clientData }, server),
    };
  };
  const applied = (rec: Rec, extra: Partial<OpResult> = {}): OpResult => ({ ...base, version: Number(rec.version), serverRecord: withMissingRefs(ctx, spec, rec), ...extra });

  if (op.op === 'delete') {
    if (!current) return { ...base, version: null };
    if (current.deletedAt) return applied(current);
    if (baseVersion != null && baseVersion < Number(current.version)) {
      const changed = serverChangedFields(ctx, spec, entityId, baseVersion, current);
      if (changed === null || changed.size > 0) return conflict(current);
    }
    return applied(softDelete(sctx, op.entity, entityId, { origin: 'sync' }));
  }

  // upsert
  if (!current) {
    if (lacksRequiredParent(ctx, spec, data) && writeSchema(spec, 'create').safeParse(data).success) {
      // Pertenece a algo que sólo tiene el PC anterior: se guarda aparte hasta que llegue
      park(ctx, deviceId, op);
      return base;
    }
    const { record } = create(sctx, op.entity, { ...data, id: op.entityId }, { origin: 'sync' });
    return applied(record);
  }
  if (own && isSuperseded(ctx, deviceId, spec, op, data, current)) return applied(current);
  const restoring = op.data && 'deletedAt' in op.data && op.data.deletedAt === null;
  // Edición de un registro eliminado en el servidor → conflicto explícito
  if (current.deletedAt && !restoring && (baseVersion == null || baseVersion >= Number(current.version))) return conflict(current);

  if (baseVersion == null) {
    if (row!.user_id === null) return applied(current); // catálogo común: manda el del servidor
    const filled = withoutNulls(data);
    const changes = Object.fromEntries(Object.entries(filled).filter(([k, v]) => !same(v, current[k])));
    if (!current.deletedAt) {
      if (!Object.keys(changes).length) return applied(current);
      if (spec.resource === 'personal-records') {
        if (Number(filled.value) <= Number(current.value)) return applied(current);
      } else if (!clientWinsOverExisting(ctx, spec, current, changes)) return conflict(current, filled);
    }
    return applied(update(sctx, op.entity, entityId, current.deletedAt ? { ...changes, deletedAt: null } : changes, { origin: 'sync' }));
  }

  // Una versión del cliente por delante de la del servidor sólo ocurre tras restaurar una copia: el teléfono es más reciente
  if (baseVersion >= Number(current.version)) {
    return applied(update(sctx, op.entity, entityId, restoring ? { ...data, deletedAt: null } : data, { origin: 'sync' }));
  }
  // Versión distinta: intentar fusión por campos
  const changed = serverChangedFields(ctx, spec, entityId, baseVersion, current);
  const clientChanged = Object.keys(data).filter((k) => !same(data[k], current[k]));
  if (changed && !changed.has('deletedAt') && !clientChanged.some((k) => overlaps(k, changed))) {
    const rec = clientChanged.length ? update(sctx, op.entity, entityId, Object.fromEntries(clientChanged.map((k) => [k, data[k]])), { origin: 'sync' }) : current;
    return applied(rec, { merged: true });
  }
  return conflict(current);
}

/** Un número y su unidad son un solo dato: fusionar «100» de un lado con «lb» del otro inventaría un peso. */
const FIELD_GROUPS = [['weightValue', 'weightUnit', 'weightEntryMode', 'loadType'], ['values', 'unit'], ['secondaryValues', 'secondaryUnit']];
const overlaps = (field: string, changed: Set<string>) =>
  changed.has(field) || FIELD_GROUPS.some((g) => g.includes(field) && g.some((k) => changed.has(k)));

/**
 * Un paso intermedio no válido (p. ej. unas repeticiones mal escritas y corregidas después) deja de importar si el
 * mismo teléfono ya envió cambios posteriores de ese registro. Cada cambio aceptado sube la versión en uno, así que
 * una versión mayor que la de partida, escrita sólo por este dispositivo, significa que hay uno más reciente.
 */
function isSuperseded(ctx: Ctx, deviceId: string, spec: EntitySpec, op: Op, data: Rec, current: Rec): boolean {
  if (Number(current.version) <= (op.baseVersion ?? 0) || writeSchema(spec, 'update').safeParse(data).success) return false;
  return !get(ctx.db, 'SELECT 1 AS x FROM change_log WHERE entity = ? AND entity_id = ? AND device_id IS NOT ? LIMIT 1', spec.resource, op.entityId, deviceId);
}

/** Orden de dependencias (padres antes que hijos) = orden del registro de entidades. */
const ENTITY_ORDER = new Map(ENTITIES.map((e, i) => [e.resource as string, i]));
export function dependencyOrder(ops: PushBody['operations']): PushBody['operations'] {
  // Orden estable: conserva el orden relativo de las operaciones de una misma entidad
  return ops.map((op, i) => ({ op, i, k: ENTITY_ORDER.get(op.entity) ?? Number.MAX_SAFE_INTEGER })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.op);
}

export interface PushSummary { applied: number; duplicate: number; conflict: number; rejected: number; allApplied: boolean }

export function push(ctx: Ctx, body: PushBody): { results: OpResult[]; cursor: string; summary: PushSummary } {
  const dev = get(ctx.db, 'SELECT id FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL', body.deviceId, ctx.userId);
  if (!dev) throw badRequest('deviceId no vinculado a este usuario');
  const byOp = new Map<string, OpResult>();
  for (const op of dependencyOrder(body.operations)) {
    if (byOp.has(op.opId)) continue; // opId repetido dentro del mismo lote
    const done = get(ctx.db, 'SELECT result, user_id FROM sync_operations WHERE op_id = ?', op.opId);
    if (done) {
      const prev = JSON.parse(String(done.result)) as OpResult;
      // Si la respuesta con el conflicto se perdió, el reintento debe volver a mostrarlo mientras siga abierto
      const open = prev.conflictId && get(ctx.db, "SELECT 1 AS x FROM sync_conflicts WHERE id = ? AND status = 'open'", prev.conflictId);
      byOp.set(op.opId, { ...prev, status: open ? 'conflict' : 'duplicate' });
      continue;
    }
    let res: OpResult;
    try {
      res = transaction(ctx.db, () => applyOp(ctx, body.deviceId, op));
    } catch (e) {
      const err = e instanceof AppError ? e : null;
      res = { opId: op.opId, status: 'rejected', entity: op.entity, entityId: op.entityId, version: null, serverRecord: null, conflictId: null, error: { code: err?.code ?? 'INTERNAL_ERROR', message: err?.message ?? 'Error interno', details: err?.details } };
    }
    // Los rechazos por validación no se memorizan para permitir corregir y reintentar con el mismo opId
    if (res.status !== 'rejected') {
      run(ctx.db, 'INSERT OR IGNORE INTO sync_operations (op_id, user_id, device_id, entity, entity_id, result, received_at) VALUES (?,?,?,?,?,?,?)',
        op.opId, ctx.userId, body.deviceId, op.entity, op.entityId, JSON.stringify(res), nowIso());
    }
    byOp.set(op.opId, res);
  }
  retryParked(ctx);
  run(ctx.db, 'UPDATE devices SET last_push_at = ?, last_seen_at = ? WHERE id = ?', nowIso(), nowIso(), body.deviceId);
  // Los resultados se devuelven en el orden de envío del cliente (un opId repetido en el lote recibe el mismo resultado)
  const results = body.operations.map((op) => byOp.get(op.opId)!);
  const count = (st: OpResult['status']) => results.filter((r) => r.status === st).length;
  const summary: PushSummary = { applied: count('applied'), duplicate: count('duplicate'), conflict: count('conflict'), rejected: count('rejected'), allApplied: false };
  summary.allApplied = summary.conflict === 0 && summary.rejected === 0;
  return { results, cursor: encodeCursor(ctx, maxSeq(ctx)), summary };
}

/** Motivos de rechazo agrupados para el registro del servidor: sin datos del usuario. */
export function rejectionReasons(results: OpResult[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of results) {
    if (r.status !== 'rejected') continue;
    const paths = (r.error?.details ?? []).map((d) => (d && typeof d === 'object' && 'path' in d ? String((d as Rec).path) : '')).filter(Boolean);
    const key = `${r.entity}: ${r.error?.message ?? 'sin motivo'}${paths.length ? ` (${[...new Set(paths)].join(', ')})` : ''}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/**
 * El cursor incluye una huella del cambio al que apunta. Si se restaura una copia antigua, esa fila ya no existe
 * o es otra, y el dispositivo debe volver a recibirlo todo.
 */
function fingerprint(ctx: Ctx, seq: number): string | null {
  const r = get(ctx.db, 'SELECT entity_id, version, changed_at FROM change_log WHERE seq = ?', seq);
  return r ? createHash('sha256').update(`${String(r.entity_id)}|${String(r.version)}|${String(r.changed_at)}`).digest('hex').slice(0, 12) : null;
}
function encodeCursor(ctx: Ctx, seq: number): string {
  const fp = seq > 0 ? fingerprint(ctx, seq) : null;
  return Buffer.from(fp ? `v1:${seq}:${fp}` : `v1:${seq}`).toString('base64url');
}
function decodeCursor(c: string | undefined): { seq: number; fp: string | null } {
  if (!c || c === '0') return { seq: 0, fp: null };
  const m = Buffer.from(c, 'base64url').toString().match(/^v1:(\d+)(?::([0-9a-f]{12}))?$/);
  if (!m) throw badRequest('Cursor inválido');
  return { seq: Number(m[1]), fp: m[2] ?? null };
}
const maxSeq = (ctx: Ctx) => Number(get(ctx.db, 'SELECT COALESCE(MAX(seq),0) AS s FROM change_log WHERE user_id = ? OR user_id IS NULL', ctx.userId)?.s ?? 0);

export function pull(ctx: Ctx, cursor: string | undefined, limit = 500, deviceId?: string) {
  const from = decodeCursor(cursor);
  const reset = from.seq > 0 && (from.fp ? fingerprint(ctx, from.seq) !== from.fp : from.seq > maxSeq(ctx));
  const since = reset ? 0 : from.seq;
  const lim = Math.min(Math.max(limit, 1), 2000);
  const rows = all(ctx.db, 'SELECT seq, entity, entity_id, op, version, changed_at FROM change_log WHERE seq > ? AND (user_id = ? OR user_id IS NULL) ORDER BY seq LIMIT ?', since, ctx.userId, lim + 1);
  const hasMore = rows.length > lim;
  const page = rows.slice(0, lim);
  // Compactar: un registro aparece una sola vez (su último cambio en la página) con su estado actual
  const latest = new Map<string, Rec>();
  for (const r of page) latest.set(`${String(r.entity)}|${String(r.entity_id)}`, r);
  const changes = [...latest.values()]
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map((r) => {
      const spec = entityFor(String(r.entity))!;
      const rec = serialize(spec, get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, r.entity_id));
      return rec ? { seq: Number(r.seq), entity: r.entity, entityId: r.entity_id, op: rec.deletedAt ? 'delete' : 'upsert', version: Number(rec.version), record: withMissingRefs(ctx, spec, rec), changedAt: r.changed_at } : null;
    })
    .filter(Boolean);
  const last = page.length ? Number(page[page.length - 1]!.seq) : since;
  if (deviceId) run(ctx.db, `UPDATE devices SET last_pull_seq = ${reset ? '?' : 'MAX(last_pull_seq, ?)'}, last_seen_at = ? WHERE id = ?`, last, nowIso(), deviceId);
  return { changes, cursor: encodeCursor(ctx, last), hasMore, reset };
}

export function status(ctx: Ctx, deviceId: string) {
  const dev = get(ctx.db, 'SELECT * FROM devices WHERE id = ?', deviceId);
  const server = maxSeq(ctx);
  const lastPull = Number(dev?.last_pull_seq ?? 0);
  const pending = Number(get(ctx.db, 'SELECT COUNT(*) AS n FROM change_log WHERE seq > ? AND (user_id = ? OR user_id IS NULL)', lastPull, ctx.userId)?.n ?? 0);
  const conflicts = Number(get(ctx.db, "SELECT COUNT(*) AS n FROM sync_conflicts WHERE user_id = ? AND status = 'open'", ctx.userId)?.n ?? 0);
  return {
    deviceId,
    serverTime: nowIso(),
    serverCursor: encodeCursor(ctx, server),
    deviceCursor: encodeCursor(ctx, lastPull),
    pendingChangesForDevice: pending,
    openConflicts: conflicts,
    lastPushAt: dev?.last_push_at ?? null,
    lastSeenAt: dev?.last_seen_at ?? null,
  };
}

export function listConflicts(ctx: Ctx) {
  return all(ctx.db, "SELECT * FROM sync_conflicts WHERE user_id = ? AND status = 'open' ORDER BY created_at", ctx.userId).map((r) => ({
    id: r.id, deviceId: r.device_id, opId: r.op_id, entity: r.entity, entityId: r.entity_id, baseVersion: r.base_version,
    serverVersion: r.server_version, client: JSON.parse(String(r.client_data)), server: JSON.parse(String(r.server_data)), createdAt: r.created_at,
  }));
}

export function resolveConflict(ctx: Ctx, id: string, resolution: 'keep_server' | 'use_client' | 'merged', mergedData?: Rec) {
  return transaction(ctx.db, () => {
    const c = get(ctx.db, "SELECT * FROM sync_conflicts WHERE id = ? AND user_id = ?", id, ctx.userId);
    if (!c) throw notFound('Conflicto');
    if (c.status !== 'open') throw new AppError(409, 'INVALID_STATE', 'El conflicto ya fue resuelto');
    const spec = entityFor(String(c.entity))!;
    let record: Rec | null = serialize(spec, get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, c.entity_id));
    const client = JSON.parse(String(c.client_data)) as { op: string; data: Rec };
    if (resolution === 'use_client') {
      record = client.op === 'delete'
        ? softDelete(ctx, String(c.entity), String(c.entity_id), { origin: 'sync' })
        : update(ctx, String(c.entity), String(c.entity_id), { ...writableData(spec, client.data), deletedAt: null }, { origin: 'sync' });
    } else if (resolution === 'merged') {
      if (!mergedData) throw badRequest('data es obligatorio para resolution=merged');
      record = update(ctx, String(c.entity), String(c.entity_id), { ...writableData(spec, mergedData), deletedAt: null }, { origin: 'sync' });
    }
    run(ctx.db, "UPDATE sync_conflicts SET status = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?", resolution, nowIso(), id);
    return { conflictId: id, resolution, record: record && withMissingRefs(ctx, spec, record) };
  });
}
