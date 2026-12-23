/**
 * Personas que usan este servidor (tres como máximo). Cada una sólo ve sus datos: todo se filtra por user_id.
 *
 * La app instala plantillas con identificadores fijos (perfil, rutina, gimnasio…), iguales en todos los teléfonos.
 * Para que no choquen, los de las personas añadidas se guardan con una marca propia y se devuelven sin ella.
 */
import { type DB, all, get, run, transaction } from '../db/database.js';
import { AppError, notFound } from '../lib/errors.js';
import { nowIso, uuid } from '../lib/util.js';

export const MAX_PEOPLE = 3;

/** Plantillas personales; 10, 20 y 30 son músculos, equipos y ejercicios, comunes a todos. */
const TEMPLATE = /\b(00|33|4[0-9]|5[0-9])000000-0000-4000-8000-([0-9a-f]{12})\b/gi;
const SHARED_CATALOG = /^[123]0000000-0000-4000-8000-[0-9a-f]{12}$/i;
export const isSharedCatalogId = (id: string): boolean => SHARED_CATALOG.test(id);

const tagOf = (userId: string) => userId.replace(/-/g, '').slice(0, 10).toLowerCase();
export function scopeIds(userId: string, text: string): string {
  const t = tagOf(userId);
  return text.replace(TEMPLATE, (_m, kind: string, n: string) => `${kind}${t.slice(0, 6)}-${t.slice(6)}-4000-8000-${n}`);
}
export function unscopeIds(userId: string, text: string): string {
  const t = tagOf(userId);
  return text.replace(new RegExp(`\\b([0-9]{2})${t.slice(0, 6)}-${t.slice(6)}-4000-8000-([0-9a-f]{12})\\b`, 'gi'), '$1000000-0000-4000-8000-$2');
}
export const hasScopedIds = (db: DB, userId: string): boolean => Number(get(db, 'SELECT scoped_ids FROM users WHERE id = ?', userId)?.scoped_ids ?? 0) === 1;

export function ownerId(db: DB): string | null {
  const u = get(db, 'SELECT id FROM users ORDER BY created_at, rowid LIMIT 1');
  return u ? String(u.id) : null;
}

export function listPeople(db: DB) {
  const owner = ownerId(db);
  return all(db, 'SELECT id, name, username FROM users ORDER BY created_at, rowid').map((u) => {
    const id = String(u.id);
    const w = get(db, "SELECT COUNT(*) AS n, MAX(started_at) AS last FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND status = 'finished'", id);
    const d = get(db, 'SELECT COUNT(*) AS n, MAX(COALESCE(last_push_at, last_seen_at)) AS last FROM devices WHERE user_id = ? AND revoked_at IS NULL', id);
    const recent = all(db, `SELECT w.title, w.started_at,
        (SELECT COUNT(*) FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
          WHERE we.workout_id = w.id AND s.completed = 1 AND s.deleted_at IS NULL AND we.deleted_at IS NULL) AS sets
      FROM workouts w WHERE w.user_id = ? AND w.deleted_at IS NULL AND w.status = 'finished' ORDER BY w.started_at DESC LIMIT 5`, id);
    return {
      id, name: u.name ? String(u.name) : id === owner ? 'Tú' : 'Sin nombre', owner: id === owner, username: u.username ? String(u.username) : null,
      workouts: Number(w?.n ?? 0), lastWorkoutAt: (w?.last as string) ?? null, phones: Number(d?.n ?? 0), lastSyncAt: (d?.last as string) ?? null,
      recent: recent.map((r) => ({ title: String(r.title), startedAt: String(r.started_at), sets: Number(r.sets) })),
    };
  });
}

export function addPerson(db: DB, name: string) {
  return transaction(db, () => {
    if (!ownerId(db)) throw new AppError(409, 'INVALID_STATE', 'Vincula primero tu propio teléfono');
    if (Number(get(db, 'SELECT COUNT(*) AS n FROM users')?.n ?? 0) >= MAX_PEOPLE) throw new AppError(409, 'INVALID_STATE', `Este servidor admite ${MAX_PEOPLE} personas como máximo`);
    const id = uuid();
    run(db, 'INSERT INTO users (id, name, scoped_ids, created_at, updated_at) VALUES (?,?,1,?,?)', id, name.trim(), nowIso(), nowIso());
    return { id };
  });
}

export function requirePerson(db: DB, id: string): void {
  if (!get(db, 'SELECT 1 AS x FROM users WHERE id = ?', id)) throw notFound('Persona');
}

export function listFeedback(db: DB) {
  const names = new Map(listPeople(db).map((p) => [p.id, p.name]));
  return all(db, 'SELECT user_id, category, body, sent_at, app_version FROM app_feedback WHERE deleted_at IS NULL ORDER BY sent_at DESC LIMIT 100')
    .map((f) => ({ person: names.get(String(f.user_id)) ?? '—', category: f.category, body: f.body, sentAt: f.sent_at, appVersion: f.app_version ?? null }));
}
