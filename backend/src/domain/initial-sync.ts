/**
 * RC3 — Sincronización inicial: clasifica lo que trae el teléfono frente a lo que ya existe en el PC
 * ANTES de mezclar nada. No escribe datos: sólo devuelve un plan (las escrituras siguen yendo por /sync/push).
 */
import { type DB, all, get } from '../db/database.js';
import { entityFor } from '../db/entities.js';
import { normalizeText, nowIso, uuid } from '../lib/util.js';
import type { Ctx } from '../db/repository.js';
import { isSharedCatalogId } from '../modules/people.js';

export interface InitialRecord { entity: string; id: string; version?: number; updatedAt?: string; deletedAt?: string | null; naturalKey?: Record<string, unknown> }
export interface PlanItem { entity: string; localId: string; classification: 'same' | 'pc_newer' | 'phone_newer' | 'conflict' | 'duplicate' | 'phone_only' | 'incompatible'; action: 'none' | 'pull' | 'push' | 'resolve' | 'remap' | 'skip'; serverId: string | null; serverVersion: number | null; reason: string }

const MIN2 = 2 * 60_000;
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? null : String(v));

/** Busca el registro equivalente por clave natural (ver RC3_CONTRACT §4.2). Devuelve id del servidor o null. */
function naturalMatch(db: DB, userId: string, entity: string, nk: Record<string, unknown>, remap: Map<string, string>): { id: string; why: string } | null {
  const R = (id: unknown) => (typeof id === 'string' ? remap.get(id) ?? id : null);
  switch (entity) {
    case 'exercises': {
      const name = str(nk.name);
      if (!name) return null;
      const n = normalizeText(name);
      for (const r of all(db, 'SELECT id, name, user_id FROM exercises WHERE deleted_at IS NULL AND (user_id IS NULL OR user_id = ?)', userId)) {
        if (normalizeText(String(r.name)) === n) return { id: String(r.id), why: r.user_id ? 'Mismo nombre que un ejercicio personalizado del PC' : 'Ejercicio del catálogo global (mismo nombre)' };
      }
      return null;
    }
    case 'routines': {
      const name = str(nk.name);
      if (!name) return null;
      const n = normalizeText(name);
      const r = all(db, 'SELECT id, name FROM routines WHERE user_id = ? AND deleted_at IS NULL', userId).find((x) => normalizeText(String(x.name)) === n);
      return r ? { id: String(r.id), why: 'Rutina con el mismo nombre (no se duplica la rutina por defecto)' } : null;
    }
    case 'routine-days': {
      const rid = R(nk.routineId);
      if (!rid || nk.weekday == null) return null;
      const r = get(db, 'SELECT id FROM routine_days WHERE user_id = ? AND routine_id = ? AND weekday = ? AND deleted_at IS NULL', userId, rid, Number(nk.weekday));
      return r ? { id: String(r.id), why: 'Mismo día de la misma rutina' } : null;
    }
    case 'workouts': {
      const started = str(nk.startedAt);
      if (!started || Number.isNaN(Date.parse(started))) return null;
      const t = Date.parse(started);
      const lo = new Date(t - MIN2).toISOString();
      const hi = new Date(t + MIN2).toISOString();
      const r = get(db, 'SELECT id, source FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND started_at BETWEEN ? AND ? ORDER BY started_at LIMIT 1', userId, lo, hi);
      return r ? { id: String(r.id), why: r.source === 'hevy_import' ? 'Mismo inicio (±2 min) que un entrenamiento importado de Hevy' : 'Mismo inicio (±2 min) que un entrenamiento del PC' } : null;
    }
    case 'workout-exercises': {
      const wid = R(nk.workoutId);
      const eid = R(nk.exerciseId);
      if (!wid || !eid || nk.position == null) return null;
      const r = get(db, 'SELECT id FROM workout_exercises WHERE user_id = ? AND workout_id = ? AND exercise_id = ? AND position = ? AND deleted_at IS NULL', userId, wid, eid, Number(nk.position));
      return r ? { id: String(r.id), why: 'Mismo ejercicio en la misma posición del mismo entrenamiento' } : null;
    }
    case 'workout-sets': {
      const weid = R(nk.workoutExerciseId);
      if (!weid || nk.position == null) return null;
      const r = get(db, 'SELECT id FROM workout_sets WHERE user_id = ? AND workout_exercise_id = ? AND position = ? AND deleted_at IS NULL', userId, weid, Number(nk.position));
      return r ? { id: String(r.id), why: 'Misma serie (posición) del mismo ejercicio' } : null;
    }
    case 'body-measurements': {
      const at = str(nk.measuredAt);
      if (!at) return null;
      const r = get(db, 'SELECT id FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND substr(measured_at,1,10) = ? AND (weight_kg IS ? OR ABS(weight_kg - ?) < 0.05)', userId, at.slice(0, 10), nk.weightKg ?? null, Number(nk.weightKg ?? 0));
      return r ? { id: String(r.id), why: 'Medición del mismo día con el mismo peso' } : null;
    }
    default:
      return null;
  }
}

/** Orden de dependencias para resolver claves naturales encadenadas (rutina → día; entrenamiento → ejercicio → serie). */
const ORDER = ['exercises', 'routines', 'routine-days', 'routine-exercises', 'workouts', 'workout-exercises', 'workout-sets'];
const rank = (e: string) => { const i = ORDER.indexOf(e); return i < 0 ? ORDER.length : i; };

export function buildInitialPlan(ctx: Ctx, body: { deviceId: string; lastSyncAt?: string | null; records: InitialRecord[] }) {
  const { db, userId } = ctx;
  const lastSync = body.lastSyncAt ? Date.parse(body.lastSyncAt) : null;
  const remap = new Map<string, string>();
  const items: PlanItem[] = [];
  const records = [...body.records].sort((a, b) => rank(a.entity) - rank(b.entity));
  const seenServerIds = new Set<string>();

  for (const rec of records) {
    const spec = entityFor(rec.entity);
    if (!spec) { items.push({ entity: rec.entity, localId: rec.id, classification: 'incompatible', action: 'skip', serverId: null, serverVersion: null, reason: 'Entidad desconocida para este servidor' }); continue; }
    const row = get(db, `SELECT id, user_id, version, updated_at, deleted_at FROM ${spec.table} WHERE id = ?`, rec.id);
    if (row) {
      seenServerIds.add(String(row.id));
      const sv = Number(row.version);
      if (row.user_id == null || (String(row.user_id) !== userId && isSharedCatalogId(rec.id))) {
        items.push({ entity: rec.entity, localId: rec.id, classification: 'same', action: 'none', serverId: String(row.id), serverVersion: sv, reason: 'Registro del catálogo global (sólo lectura)' });
        continue;
      }
      if (String(row.user_id) !== userId) { items.push({ entity: rec.entity, localId: rec.id, classification: 'incompatible', action: 'skip', serverId: null, serverVersion: null, reason: 'Id en uso por otro usuario' }); continue; }
      const phoneT = rec.updatedAt ? Date.parse(rec.updatedAt) : NaN;
      const serverT = Date.parse(String(row.updated_at));
      if ((rec.version ?? sv) === sv && (Number.isNaN(phoneT) || phoneT === serverT)) {
        items.push({ entity: rec.entity, localId: rec.id, classification: 'same', action: 'none', serverId: rec.id, serverVersion: sv, reason: 'Idéntico' });
      } else if (!Number.isNaN(phoneT) && phoneT > serverT) {
        // El teléfono es más nuevo. Sólo es seguro subirlo si el PC no cambió desde la última sincronización.
        const serverChangedSince = lastSync == null ? sv > 1 : serverT > lastSync;
        if (serverChangedSince) items.push({ entity: rec.entity, localId: rec.id, classification: 'conflict', action: 'resolve', serverId: rec.id, serverVersion: sv, reason: 'Ambos lados cambiaron; nunca se sobrescribe la versión más nueva del teléfono' });
        else items.push({ entity: rec.entity, localId: rec.id, classification: 'phone_newer', action: 'push', serverId: rec.id, serverVersion: sv, reason: 'El teléfono tiene una versión más reciente' });
      } else if (!Number.isNaN(phoneT) && phoneT < serverT && (rec.version ?? 0) <= sv) {
        items.push({ entity: rec.entity, localId: rec.id, classification: 'pc_newer', action: 'pull', serverId: rec.id, serverVersion: sv, reason: 'El PC tiene una versión más reciente (p. ej. corrección de unidades)' });
      } else {
        items.push({ entity: rec.entity, localId: rec.id, classification: 'conflict', action: 'resolve', serverId: rec.id, serverVersion: sv, reason: 'Versiones divergentes' });
      }
      continue;
    }
    if (spec.globalReadable && rec.entity !== 'exercises') {
      items.push({ entity: rec.entity, localId: rec.id, classification: 'incompatible', action: 'skip', serverId: null, serverVersion: null, reason: 'El catálogo global no se crea desde el teléfono' });
      continue;
    }
    const m = rec.naturalKey ? naturalMatch(db, userId, rec.entity, rec.naturalKey, remap) : null;
    if (m) {
      remap.set(rec.id, m.id);
      seenServerIds.add(m.id);
      items.push({ entity: rec.entity, localId: rec.id, classification: 'duplicate', action: 'remap', serverId: m.id, serverVersion: Number(get(db, `SELECT version FROM ${spec.table} WHERE id = ?`, m.id)?.version ?? 1), reason: m.why });
    } else {
      items.push({ entity: rec.entity, localId: rec.id, classification: 'phone_only', action: 'push', serverId: null, serverVersion: null, reason: 'Sólo existe en el teléfono' });
    }
  }

  // Lo que sólo está en el PC (se recupera con /sync/pull): recuento por entidad, sin listar ids.
  const pcOnlyByEntity: Record<string, number> = {};
  let pcOnly = 0;
  const phoneIdsByEntity = new Map<string, Set<string>>();
  for (const it of items) if (it.serverId) (phoneIdsByEntity.get(it.entity) ?? phoneIdsByEntity.set(it.entity, new Set()).get(it.entity)!).add(it.serverId);
  for (const e of ['profiles', 'preferences', 'body-measurements', 'routines', 'routine-days', 'routine-exercises', 'workouts', 'workout-exercises', 'workout-sets', 'personal-records', 'exercise-preferences', 'gyms', 'machines', 'bars', 'plates', 'weight-scales', 'rotation-plans', 'warmup-sessions', 'exercise-ratings']) {
    const spec = entityFor(e);
    if (!spec) continue;
    const total = Number(get(db, `SELECT COUNT(*) AS n FROM ${spec.table} WHERE user_id = ? AND deleted_at IS NULL`, userId)?.n ?? 0);
    const n = total - (phoneIdsByEntity.get(e)?.size ?? 0);
    if (n > 0) { pcOnlyByEntity[e] = n; pcOnly += n; }
  }
  const c = (k: PlanItem['classification']) => items.filter((i) => i.classification === k).length;
  const summary = { pcOnly, phoneOnly: c('phone_only'), same: c('same'), duplicates: c('duplicate'), incompatible: c('incompatible'), conflicts: c('conflict'), phoneNewer: c('phone_newer'), pcNewer: c('pc_newer') };
  return { planId: uuid(), generatedAt: nowIso(), summary, pcOnlyByEntity, items, remap: Object.fromEntries(remap), blocking: summary.conflicts > 0 || summary.incompatible > 0 };
}

/** Resumen de lo que el PC puede devolver a una instalación limpia. */
export function initialSummary(ctx: Ctx) {
  const { db, userId } = ctx;
  const n = (sql: string, ...p: unknown[]) => Number(get(db, sql, ...p)?.n ?? 0);
  const w = get(db, "SELECT COUNT(*) AS n, MIN(started_at) AS first, MAX(started_at) AS last FROM workouts WHERE user_id = ? AND deleted_at IS NULL", userId);
  const sets = get(db, `SELECT COUNT(*) AS n, COALESCE(SUM(s.reps),0) AS reps FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
                         WHERE s.user_id = ? AND s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL`, userId);
  // Misma regla que /media (rc3.ts): rutina propia más reciente o, si no hay, la plantilla personal del usuario
  const active = get(db, `SELECT id, name FROM routines WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL
                          ORDER BY is_template ASC, updated_at DESC LIMIT 1`, userId);
  const media = get(db, "SELECT COUNT(*) AS n, COALESCE(SUM(size_bytes),0) AS b FROM media_assets WHERE deleted_at IS NULL AND availability = 'available' AND review_status <> 'rejected'");
  return {
    workouts: Number(w?.n ?? 0), sets: Number(sets?.n ?? 0), reps: Number(sets?.reps ?? 0),
    routines: n('SELECT COUNT(*) AS n FROM routines WHERE user_id = ? AND deleted_at IS NULL', userId),
    activeRoutine: active ? { id: String(active.id), name: String(active.name) } : null,
    firstWorkoutAt: (w?.first as string) ?? null, lastWorkoutAt: (w?.last as string) ?? null,
    bodyMeasurements: n('SELECT COUNT(*) AS n FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL', userId),
    mediaAvailable: Number(media?.n ?? 0), mediaBytes: Number(media?.b ?? 0),
  };
}
