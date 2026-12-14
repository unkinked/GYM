import { z } from 'zod';
import { type DB, type Row, all, get, run, transaction } from './database.js';
import { type EntitySpec, entityFor, writeSchema } from './entities.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { isUuid, nowIso, toSnake, uuid } from '../lib/util.js';

export interface Ctx {
  db: DB;
  userId: string;
  deviceId?: string | null;
}
export interface WriteOpts {
  origin?: 'api' | 'sync' | 'import' | 'system';
  expectedVersion?: number | null;
  /** Permite escribir campos readOnly (uso interno del servidor). */
  internal?: boolean;
  /** Timestamp a usar (p. ej. importaciones). */
  at?: string;
}
type Rec = Record<string, unknown>;

const BASE_FIELDS = ['id', 'version', 'createdAt', 'updatedAt', 'deletedAt', 'userId'];

/** Tablas padre a validar por pertenencia del usuario. */
const PARENT_CHECKS: Record<string, Record<string, string>> = {
  routine_days: { routineId: 'routines' },
  routine_exercises: { routineDayId: 'routine_days' },
  workout_exercises: { workoutId: 'workouts', machineSettingId: 'machine_settings' },
  workout_sets: { workoutExerciseId: 'workout_exercises' },
  rotation_plans: { routineId: 'routines' },
  machines: { gymId: 'gyms', weightScaleId: 'weight_scales' },
  warmup_plans: { routineDayId: 'routine_days' },
  warmup_sessions: { planId: 'warmup_plans', workoutId: 'workouts' },
  exercise_ratings: { exerciseId: 'exercises', workoutId: 'workouts' },
  machine_settings: { machineId: 'machines', exerciseId: 'exercises' },
  scale_captures: { machineId: 'machines', weightScaleId: 'weight_scales' },
  progression_decisions: { exerciseId: 'exercises', routineExerciseId: 'routine_exercises', machineId: 'machines', appliedWorkoutId: 'workouts' },
};

/** Ganchos de cálculo: se ejecutan sobre el registro combinado antes de guardar. */
const computeHooks = new Map<string, (merged: Rec, ctx: Ctx) => Rec>();
export function registerComputeHook(table: string, fn: (merged: Rec, ctx: Ctx) => Rec): void {
  computeHooks.set(table, fn);
}

const col = (spec: EntitySpec, name: string): string => spec.fields[name]?.column ?? toSnake(name);

export function serialize(spec: EntitySpec, row: Row | undefined): Rec | null {
  if (!row) return null;
  const out: Rec = {
    id: row.id,
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
  for (const [name, f] of Object.entries(spec.fields)) {
    const c = (f.column ?? toSnake(name)).replace(/"/g, '');
    const v = row[c];
    if (v === null || v === undefined) out[name] = f.default !== undefined ? structuredClone(f.default) : f.type === 'bool' ? false : null;
    else if (f.type === 'bool') out[name] = Number(v) === 1;
    else if (f.type === 'json') out[name] = JSON.parse(String(v));
    else if (f.type === 'int' || f.type === 'real') out[name] = Number(v);
    else out[name] = v;
  }
  return out;
}

function toDbValue(type: string, v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (type === 'bool') return v ? 1 : 0;
  if (type === 'json') return JSON.stringify(v);
  return v;
}

function visibleWhere(spec: EntitySpec): string {
  return spec.globalReadable ? '(user_id = ? OR user_id IS NULL)' : 'user_id = ?';
}

/** El catálogo global (user_id NULL) es de sólo lectura para los clientes. */
function guardGlobal(row: Row, opts: WriteOpts): void {
  if (row.user_id === null && !opts.internal && opts.origin !== 'system') {
    throw new AppError(403, 'FORBIDDEN', 'El catálogo global es de sólo lectura; crea un registro propio para personalizarlo');
  }
}

export function getRow(ctx: Ctx, spec: EntitySpec, id: string): Row | undefined {
  return get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ? AND ${visibleWhere(spec)}`, id, ctx.userId);
}

export function findById(ctx: Ctx, resource: string, id: string, includeDeleted = false): Rec | null {
  const spec = mustSpec(resource);
  const row = getRow(ctx, spec, id);
  if (!row || (!includeDeleted && row.deleted_at)) return null;
  return serialize(spec, row);
}

export function mustSpec(resource: string): EntitySpec {
  const spec = entityFor(resource);
  if (!spec) throw notFound(`Recurso '${resource}'`);
  return spec;
}

function stripBase(data: Rec): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(data)) if (!BASE_FIELDS.includes(k)) out[k] = v;
  return out;
}

function validate(spec: EntitySpec, data: Rec, mode: 'create' | 'update', internal: boolean): Rec {
  const clean = stripBase(data);
  if (internal) {
    // Validación interna: sólo filtra a campos conocidos
    const out: Rec = {};
    for (const k of Object.keys(clean)) if (spec.fields[k]) out[k] = clean[k];
    return out;
  }
  const res = writeSchema(spec, mode).safeParse(clean);
  if (!res.success) {
    throw badRequest(
      'Datos inválidos',
      res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code })),
    );
  }
  return res.data as Rec;
}

function checkParents(ctx: Ctx, spec: EntitySpec, data: Rec): void {
  const checks = PARENT_CHECKS[spec.table];
  if (!checks) return;
  for (const [field, table] of Object.entries(checks)) {
    const v = data[field];
    if (v === undefined || v === null) continue;
    const r = get(ctx.db, `SELECT user_id FROM ${table} WHERE id = ?`, v);
    if (!r || (r.user_id !== null && r.user_id !== ctx.userId)) {
      throw badRequest(`Referencia inválida en ${field}`, [{ path: field, message: 'No existe o no pertenece al usuario' }]);
    }
  }
}

function logChange(ctx: Ctx, spec: EntitySpec, id: string, op: 'upsert' | 'delete', version: number, before: Row | undefined, origin: string, at: string, ownerId: unknown): void {
  run(
    ctx.db,
    'INSERT INTO change_log (user_id, entity, entity_id, op, version, device_id, origin, before_data, changed_at) VALUES (?,?,?,?,?,?,?,?,?)',
    ownerId ?? null,
    spec.resource,
    id,
    op,
    version,
    ctx.deviceId ?? null,
    origin,
    before ? JSON.stringify(serialize(spec, before)) : null,
    at,
  );
}

/** Crea un registro. Si el id ya existe para el usuario, la operación es idempotente y devuelve el actual. */
export function create(ctx: Ctx, resource: string, input: Rec, opts: WriteOpts = {}): { record: Rec; created: boolean } {
  const spec = mustSpec(resource);
  const id = (input.id as string | undefined) ?? uuid();
  if (!isUuid(id)) throw badRequest('id debe ser UUID', [{ path: 'id' }]);
  return transaction(ctx.db, () => {
    const existing = get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, id);
    if (existing) {
      if (existing.user_id !== null && existing.user_id !== ctx.userId) throw new AppError(409, 'CONFLICT', 'id en uso');
      return { record: serialize(spec, existing)!, created: false };
    }
    let data = validate(spec, input, 'create', !!opts.internal);
    if (opts.internal) {
      for (const [k, f] of Object.entries(spec.fields)) {
        if (f.required && (data[k] === undefined || data[k] === null)) throw badRequest(`Falta ${k}`, [{ path: k }]);
      }
    }
    checkParents(ctx, spec, data);
    const hook = computeHooks.get(spec.table);
    if (hook) data = { ...data, ...hook(data, ctx) };
    const at = opts.at ?? nowIso();
    const cols = ['id', 'user_id', 'version', 'created_at', 'updated_at'];
    const vals: unknown[] = [id, ctx.userId, 1, at, at];
    for (const [k, v] of Object.entries(data)) {
      const f = spec.fields[k];
      if (!f || v === undefined) continue;
      cols.push(col(spec, k));
      vals.push(toDbValue(f.type, v === null && f.default !== undefined ? f.default : v));
    }
    try {
      run(ctx.db, `INSERT INTO ${spec.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...vals);
    } catch (e) {
      const msg = (e as Error).message;
      if (/UNIQUE/.test(msg)) throw new AppError(409, 'CONFLICT', 'Registro duplicado', [{ message: msg.replace(/.*: /, '') }]);
      if (/FOREIGN KEY/.test(msg)) throw badRequest('Referencia inexistente');
      throw e;
    }
    logChange(ctx, spec, id, 'upsert', 1, undefined, opts.origin ?? 'api', at, ctx.userId);
    return { record: serialize(spec, get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, id))!, created: true };
  });
}

/** Actualización parcial con control optimista opcional por versión. */
export function update(ctx: Ctx, resource: string, id: string, input: Rec, opts: WriteOpts = {}): Rec {
  const spec = mustSpec(resource);
  return transaction(ctx.db, () => {
    const before = getRow(ctx, spec, id);
    if (!before) throw notFound();
    guardGlobal(before, opts);
    const currentVersion = Number(before.version);
    if (opts.expectedVersion != null && opts.expectedVersion !== currentVersion) {
      throw new AppError(409, 'VERSION_CONFLICT', 'El registro cambió en el servidor', [
        { expectedVersion: opts.expectedVersion, currentVersion, serverRecord: serialize(spec, before) },
      ]);
    }
    let data = validate(spec, input, 'update', !!opts.internal);
    checkParents(ctx, spec, data);
    const hook = computeHooks.get(spec.table);
    if (hook) {
      const merged = { ...serialize(spec, before)!, ...data };
      data = { ...data, ...hook(merged, ctx) };
    }
    const at = opts.at ?? nowIso();
    const sets = ['version = version + 1', 'updated_at = ?'];
    const vals: unknown[] = [at];
    if (input.deletedAt === null && before.deleted_at) sets.push('deleted_at = NULL'); // restaurar
    for (const [k, v] of Object.entries(data)) {
      const f = spec.fields[k];
      if (!f || v === undefined) continue;
      sets.push(`${col(spec, k)} = ?`);
      vals.push(toDbValue(f.type, v === null && f.default !== undefined ? f.default : v));
    }
    try {
      run(ctx.db, `UPDATE ${spec.table} SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    } catch (e) {
      if (/UNIQUE/.test((e as Error).message)) throw new AppError(409, 'CONFLICT', 'Registro duplicado');
      throw e;
    }
    logChange(ctx, spec, id, 'upsert', currentVersion + 1, before, opts.origin ?? 'api', at, before.user_id);
    return serialize(spec, get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, id))!;
  });
}

/** Eliminación lógica: conserva la fila con deleted_at para que los dispositivos la reciban al sincronizar. */
export function softDelete(ctx: Ctx, resource: string, id: string, opts: WriteOpts = {}): Rec {
  const spec = mustSpec(resource);
  return transaction(ctx.db, () => {
    const before = getRow(ctx, spec, id);
    if (!before) throw notFound();
    guardGlobal(before, opts);
    const currentVersion = Number(before.version);
    if (opts.expectedVersion != null && opts.expectedVersion !== currentVersion) {
      throw new AppError(409, 'VERSION_CONFLICT', 'El registro cambió en el servidor', [{ currentVersion, serverRecord: serialize(spec, before) }]);
    }
    if (before.deleted_at) return serialize(spec, before)!;
    const at = opts.at ?? nowIso();
    run(ctx.db, `UPDATE ${spec.table} SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?`, at, at, id);
    logChange(ctx, spec, id, 'delete', currentVersion + 1, before, opts.origin ?? 'api', at, before.user_id);
    return serialize(spec, get(ctx.db, `SELECT * FROM ${spec.table} WHERE id = ?`, id))!;
  });
}

export interface ListQuery {
  limit?: number;
  cursor?: string;
  updatedSince?: string;
  includeDeleted?: boolean;
  filters?: Record<string, string>;
  orderBy?: string;
}

export function list(ctx: Ctx, resource: string, q: ListQuery = {}): { items: Rec[]; nextCursor: string | null } {
  const spec = mustSpec(resource);
  const limit = Math.min(Math.max(q.limit ?? 100, 1), 500);
  const where = [visibleWhere(spec)];
  const params: unknown[] = [ctx.userId];
  if (!q.includeDeleted) where.push('deleted_at IS NULL');
  if (q.updatedSince) {
    where.push('updated_at > ?');
    params.push(q.updatedSince);
  }
  for (const [k, v] of Object.entries(q.filters ?? {})) {
    if (!spec.filterable?.includes(k)) throw badRequest(`Filtro no permitido: ${k}`);
    where.push(`${col(spec, k)} = ?`);
    params.push(v);
  }
  if (q.cursor) {
    const [u, id] = Buffer.from(q.cursor, 'base64url').toString().split('|');
    where.push('(updated_at > ? OR (updated_at = ? AND id > ?))');
    params.push(u, u, id);
  }
  const rows = all(ctx.db, `SELECT * FROM ${spec.table} WHERE ${where.join(' AND ')} ORDER BY updated_at, id LIMIT ?`, ...params, limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => serialize(spec, r)!),
    nextCursor: hasMore && last ? Buffer.from(`${String(last.updated_at)}|${String(last.id)}`).toString('base64url') : null,
  };
}

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  cursor: z.string().optional(),
  updatedSince: z.string().datetime({ offset: true }).optional(),
  includeDeleted: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
