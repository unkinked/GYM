/**
 * Exportación de los datos del usuario (Release 1). Sólo datos propios (user_id = usuario) y los registros
 * del catálogo global referenciados se identifican por id. Los CSV neutralizan fórmulas (=,+,-,@).
 */
import { all } from '../db/database.js';
import { ENTITIES } from '../db/entities.js';
import { type Ctx, serialize } from '../db/repository.js';
import { badRequest } from '../lib/errors.js';
import { nowIso } from '../lib/util.js';

export function exportJson(ctx: Ctx, appVersion: string, schemaVersion: number) {
  const data: Record<string, unknown[]> = {};
  for (const spec of ENTITIES) {
    data[spec.resource] = all(ctx.db, `SELECT * FROM ${spec.table} WHERE user_id = ? ORDER BY created_at, id`, ctx.userId).map((r) => serialize(spec, r));
  }
  return { format: 'true-gym-export', formatVersion: 1, exportedAt: nowIso(), appVersion, schemaVersion, note: 'Incluye registros eliminados lógicamente (deletedAt). Las fotos no se incluyen: usa una copia de seguridad.', data };
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // evita inyección de fórmulas
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (header: string[], rows: unknown[][]) => [header.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';

export function exportCsv(ctx: Ctx, type: string): { fileName: string; csv: string } {
  if (type === 'sets') {
    const rows = all(ctx.db, `SELECT w.started_at, w.title, e.name AS exercise, we.machine_id, s.position, s.set_type, s.warmup_kind, s.weight_value, s.weight_unit, s.weight_kg,
        s.effective_load_kg, s.weight_entry_mode, s.load_type, s.assist_kg, s.added_kg, s.reps, s.duration_seconds, s.distance_meters, s.rir, s.rpe, s.completed, s.verification_status, s.notes
      FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
      WHERE w.user_id = ? AND s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL ORDER BY w.started_at, we.position, s.position`, ctx.userId);
    const h = ['started_at', 'title', 'exercise', 'machine_id', 'position', 'set_type', 'warmup_kind', 'weight_value', 'weight_unit', 'weight_kg', 'effective_load_kg', 'weight_entry_mode', 'load_type', 'assist_kg', 'added_kg', 'reps', 'duration_seconds', 'distance_meters', 'rir', 'rpe', 'completed', 'verification_status', 'notes'];
    return { fileName: 'true-gym-series.csv', csv: toCsv(h, rows.map((r) => h.map((k) => r[k]))) };
  }
  if (type === 'workouts') {
    const rows = all(ctx.db, "SELECT id, started_at, ended_at, title, status, paused_seconds, warmup_seconds, cooldown_seconds, energy, fatigue, difficulty, discomfort, source, notes, summary FROM workouts WHERE user_id = ? AND deleted_at IS NULL ORDER BY started_at", ctx.userId);
    const h = ['id', 'started_at', 'ended_at', 'title', 'status', 'paused_seconds', 'warmup_seconds', 'cooldown_seconds', 'energy', 'fatigue', 'difficulty', 'discomfort', 'source', 'notes', 'valid_volume_kg', 'effective_sets', 'total_reps'];
    return {
      fileName: 'true-gym-entrenamientos.csv',
      csv: toCsv(h, rows.map((r) => {
        const s = r.summary ? (JSON.parse(String(r.summary)) as Record<string, unknown>) : {};
        return [...h.slice(0, 14).map((k) => r[k]), s.validVolumeKg ?? null, s.completedSets ?? null, s.totalReps ?? null];
      })),
    };
  }
  if (type === 'measurements') {
    const h = ['measured_at', 'weight_kg', 'body_fat_percent', 'waist_cm', 'neck_cm', 'chest_cm', 'shoulders_cm', 'arm_left_cm', 'arm_right_cm', 'forearm_left_cm', 'forearm_right_cm', 'abdomen_cm', 'hips_cm', 'thigh_left_cm', 'thigh_right_cm', 'calf_left_cm', 'calf_right_cm', 'source', 'notes'];
    const rows = all(ctx.db, `SELECT ${h.join(', ')} FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL ORDER BY measured_at`, ctx.userId);
    return { fileName: 'true-gym-mediciones.csv', csv: toCsv(h, rows.map((r) => h.map((k) => r[k]))) };
  }
  throw badRequest('type debe ser sets, workouts o measurements');
}
