/**
 * Protocolo de sincronización offline-first.
 * push: operaciones idempotentes por opId con control optimista (baseVersion) y fusión por campos
 *       cuando los cambios del servidor y del cliente no se solapan.
 * pull: feed incremental basado en change_log.seq (cursor opaco), devolviendo el estado actual del registro.
 */
import { z } from 'zod';
import { all, get, run, transaction } from '../db/database.js';
import { ENTITIES, entityFor, type EntitySpec } from '../db/entities.js';
import { type Ctx, create, serialize, softDelete, update } from '../db/repository.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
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

function applyOp(ctx: Ctx, deviceId: string, op: Op): OpResult {
  const base: OpResult = { opId: op.opId, status: 'applied', entity: op.entity, entityId: op.entityId, version: null, serverRecord: null, conflictId: null, error: null };
  const spec = entityFor(op.entity);
  if (!spec) return { ...base, status: 'rejected', error: { code: 'VALIDATION_ERROR', message: `Entidad desconocida: ${op.entity}` } };
  const row = get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, op.entityId);
  if (row && row.user_id !== null && row.user_id !== ctx.userId) return { ...base, status: 'rejected', error: { code: 'FORBIDDEN', message: 'El registro pertenece a otro usuario' } };
  const current = row ? serialize(spec, row)! : null;
  const sctx: Ctx = { ...ctx, deviceId };
  const data = writableData(spec, op.data);

  if (op.op === 'delete') {
    if (!current) return { ...base, version: null };
    if (current.deletedAt) return { ...base, version: Number(current.version), serverRecord: current };
    if (op.baseVersion != null && op.baseVersion !== current.version) {
      const changed = serverChangedFields(ctx, spec, op.entityId, op.baseVersion, current);
      if (changed === null || changed.size > 0) {
        return { ...base, status: 'conflict', version: Number(current.version), serverRecord: current, conflictId: recordConflict(ctx, deviceId, op, current) };
      }
    }
    const rec = softDelete(sctx, op.entity, op.entityId, { origin: 'sync' });
    return { ...base, version: Number(rec.version), serverRecord: rec };
  }

  // upsert
  if (!current) {
    const { record } = create(sctx, op.entity, { ...data, id: op.entityId }, { origin: 'sync' });
    return { ...base, version: Number(record.version), serverRecord: record };
  }
  const restoring = op.data && 'deletedAt' in op.data && op.data.deletedAt === null;
  const input = restoring ? { ...data, deletedAt: null } : data;
  if (op.baseVersion == null || op.baseVersion === current.version) {
    if (current.deletedAt && !restoring) {
      // Edición de un registro eliminado en el servidor → conflicto explícito
      return { ...base, status: 'conflict', version: Number(current.version), serverRecord: current, conflictId: recordConflict(ctx, deviceId, op, current) };
    }
    const rec = update(sctx, op.entity, op.entityId, input, { origin: 'sync' });
    return { ...base, version: Number(rec.version), serverRecord: rec };
  }
  // Versión distinta: intentar fusión por campos
  const changed = serverChangedFields(ctx, spec, op.entityId, op.baseVersion, current);
  const clientChanged = Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(current[k]));
  if (changed && !changed.has('deletedAt') && !clientChanged.some((k) => changed.has(k))) {
    const rec = clientChanged.length ? update(sctx, op.entity, op.entityId, Object.fromEntries(clientChanged.map((k) => [k, data[k]])), { origin: 'sync' }) : current;
    return { ...base, version: Number(rec.version), serverRecord: rec, merged: true };
  }
  return { ...base, status: 'conflict', version: Number(current.version), serverRecord: current, conflictId: recordConflict(ctx, deviceId, op, current) };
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
      byOp.set(op.opId, { ...(JSON.parse(String(done.result)) as OpResult), status: 'duplicate' });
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
  run(ctx.db, 'UPDATE devices SET last_push_at = ?, last_seen_at = ? WHERE id = ?', nowIso(), nowIso(), body.deviceId);
  // Los resultados se devuelven en el orden de envío del cliente (un opId repetido en el lote recibe el mismo resultado)
  const results = body.operations.map((op) => byOp.get(op.opId)!);
  const count = (st: OpResult['status']) => results.filter((r) => r.status === st).length;
  const summary: PushSummary = { applied: count('applied'), duplicate: count('duplicate'), conflict: count('conflict'), rejected: count('rejected'), allApplied: false };
  summary.allApplied = summary.conflict === 0 && summary.rejected === 0;
  return { results, cursor: encodeCursor(maxSeq(ctx)), summary };
}

export const encodeCursor = (seq: number) => Buffer.from(`v1:${seq}`).toString('base64url');
export function decodeCursor(c: string | undefined): number {
  if (!c || c === '0') return 0;
  const s = Buffer.from(c, 'base64url').toString();
  const m = s.match(/^v1:(\d+)$/);
  if (!m) throw badRequest('Cursor inválido');
  return Number(m[1]);
}
const maxSeq = (ctx: Ctx) => Number(get(ctx.db, 'SELECT COALESCE(MAX(seq),0) AS s FROM change_log WHERE user_id = ? OR user_id IS NULL', ctx.userId)?.s ?? 0);

export function pull(ctx: Ctx, cursor: string | undefined, limit = 500, deviceId?: string) {
  const since = decodeCursor(cursor);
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
      return rec ? { seq: Number(r.seq), entity: r.entity, entityId: r.entity_id, op: rec.deletedAt ? 'delete' : 'upsert', version: Number(rec.version), record: rec, changedAt: r.changed_at } : null;
    })
    .filter(Boolean);
  const last = page.length ? Number(page[page.length - 1]!.seq) : since;
  if (deviceId) run(ctx.db, 'UPDATE devices SET last_pull_seq = MAX(last_pull_seq, ?), last_seen_at = ? WHERE id = ?', last, nowIso(), deviceId);
  return { changes, cursor: encodeCursor(last), hasMore };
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
    serverCursor: encodeCursor(server),
    deviceCursor: encodeCursor(lastPull),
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
    return { conflictId: id, resolution, record };
  });
}
