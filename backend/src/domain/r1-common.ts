/**
 * Utilidades compartidas por los módulos de la Release 1 (calentamiento, aproximación, progresión, estadísticas).
 * Sólo lectura de datos del usuario; las escrituras pasan por el repositorio genérico.
 */
import { all, get } from '../db/database.js';
import { type Ctx, findById, registerComputeHook } from '../db/repository.js';
import { notFound } from '../lib/errors.js';
import {
  DEFAULT_APPROACH_PREFERENCES,
  DEFAULT_PROGRESSION_PREFERENCES,
  DEFAULT_WARMUP_PREFERENCES,
  type PhaseType,
  type ProgressionPreferences,
  type WarmupPreferences,
  type WeightUnit,
} from '../../../shared/types.js';
import type { ProgressionSession } from '../../../shared/logic/progression.js';
import type { DayExercise } from '../../../shared/logic/warmup.js';

type Rec = Record<string, unknown>;

// ------------------------------------------------------------------ Preferencias con valores por defecto
export function mergeWarmupPrefs(v: unknown): WarmupPreferences {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<WarmupPreferences>;
  return { ...DEFAULT_WARMUP_PREFERENCES, ...o, approach: { ...DEFAULT_APPROACH_PREFERENCES, ...(o.approach ?? {}) } };
}
export function mergeProgressionPrefs(v: unknown): ProgressionPreferences {
  return { ...DEFAULT_PROGRESSION_PREFERENCES, ...((v && typeof v === 'object' ? v : {}) as Partial<ProgressionPreferences>) };
}
// Normaliza siempre al guardar (API, sync o servidor): nunca quedan objetos parciales almacenados
registerComputeHook('preferences', (m) => ({ warmup: mergeWarmupPrefs(m.warmup), progression: mergeProgressionPrefs(m.progression) }));

function prefsRow(ctx: Ctx): Rec | undefined {
  return get(ctx.db, 'SELECT warmup, progression, timezone FROM preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId);
}
export function warmupPrefs(ctx: Ctx): WarmupPreferences {
  const r = prefsRow(ctx);
  return mergeWarmupPrefs(r?.warmup ? JSON.parse(String(r.warmup)) : null);
}
export function progressionPrefs(ctx: Ctx): ProgressionPreferences {
  const r = prefsRow(ctx);
  return mergeProgressionPrefs(r?.progression ? JSON.parse(String(r.progression)) : null);
}

// ------------------------------------------------------------------ Etapa y recuperación
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
export function activePhase(ctx: Ctx, date = todayIso()): { id: string; type: PhaseType; name: string; startDate: string; endDate: string | null } | null {
  const r = get(ctx.db, 'SELECT id, type, name, start_date, end_date FROM training_phases WHERE user_id = ? AND deleted_at IS NULL AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date DESC LIMIT 1', ctx.userId, date, date);
  return r ? { id: String(r.id), type: r.type as PhaseType, name: String(r.name), startDate: String(r.start_date), endDate: (r.end_date as string) ?? null } : null;
}
export function declaredFatigue(ctx: Ctx, date = todayIso()): number | null {
  const r = get(ctx.db, 'SELECT fatigue FROM recovery_logs WHERE user_id = ? AND deleted_at IS NULL AND date = ? ORDER BY updated_at DESC LIMIT 1', ctx.userId, date);
  return r?.fatigue == null ? null : Number(r.fatigue);
}

// ------------------------------------------------------------------ Rutina del día
export interface DayInfo {
  routineDayId: string | null;
  weekday: number | null;
  name: string | null;
  intensity: 'normal' | 'light' | 'optional' | 'rest';
  dayType: 'training' | 'light' | 'optional' | 'rest';
  exercises: Array<DayExercise & { routineExerciseId: string; section: string | null; position: number; setsMin: number | null; repsMin: number | null; repsMax: number | null; rirTarget: number | null; primaryMuscleId: string | null }>;
}
const DAY_TYPE: Record<string, DayInfo['dayType']> = { normal: 'training', light: 'light', optional: 'optional', rest: 'rest' };

export function dayInfo(ctx: Ctx, routineDayId: string): DayInfo {
  const day = findById(ctx, 'routine-days', routineDayId);
  if (!day) throw notFound('Día de rutina');
  const rows = all(
    ctx.db,
    `SELECT re.id, re.exercise_id, re.section, re.position, re.sets_min, re.reps_min, re.reps_max, re.rir_target,
            e.name, e.load_type, e.movement_pattern, e.primary_muscle_id, m.slug AS primary_slug
       FROM routine_exercises re JOIN exercises e ON e.id = re.exercise_id LEFT JOIN muscles m ON m.id = e.primary_muscle_id
      WHERE re.routine_day_id = ? AND re.deleted_at IS NULL AND re.is_active = 1 AND re.exercise_id IS NOT NULL ORDER BY re.position`,
    routineDayId,
  );
  const seenSection = new Set<string>();
  const exercises = rows.map((r) => {
    const section = (r.section as string) ?? '';
    const isPrincipal = !seenSection.has(section);
    seenSection.add(section);
    const secondary = all(ctx.db, "SELECT m.slug FROM exercise_muscles em JOIN muscles m ON m.id = em.muscle_id WHERE em.exercise_id = ? AND em.role = 'secondary' AND em.deleted_at IS NULL", r.exercise_id).map((x) => String(x.slug));
    return {
      exerciseId: String(r.exercise_id), name: String(r.name), muscles: [String(r.primary_slug ?? ''), ...secondary].filter(Boolean),
      movementPattern: (r.movement_pattern as string) ?? null, loadType: (r.load_type as string) ?? null, isPrincipal,
      routineExerciseId: String(r.id), section: (r.section as string) ?? null, position: Number(r.position),
      setsMin: r.sets_min == null ? null : Number(r.sets_min), repsMin: r.reps_min == null ? null : Number(r.reps_min),
      repsMax: r.reps_max == null ? null : Number(r.reps_max), rirTarget: r.rir_target == null ? null : Number(r.rir_target),
      primaryMuscleId: (r.primary_muscle_id as string) ?? null,
    };
  });
  const intensity = (String(day.intensity ?? 'normal') as DayInfo['intensity']);
  return { routineDayId, weekday: (day.weekday as number) ?? null, name: String(day.name), intensity, dayType: DAY_TYPE[intensity] ?? 'training', exercises };
}

/** Día de la rutina activa (la más reciente no archivada) para un día de la semana. */
export function routineDayForWeekday(ctx: Ctx, weekday: number): string | null {
  const r = get(
    ctx.db,
    `SELECT rd.id FROM routine_days rd JOIN routines r ON r.id = rd.routine_id
      WHERE r.user_id = ? AND r.deleted_at IS NULL AND r.archived_at IS NULL AND rd.deleted_at IS NULL AND rd.weekday = ?
      ORDER BY r.updated_at DESC LIMIT 1`,
    ctx.userId, weekday,
  );
  return r ? String(r.id) : null;
}

// ------------------------------------------------------------------ Historial por ejercicio
/** Sesiones terminadas con el ejercicio (más recientes primero), con sus series y metadatos de equivalencia. */
export function exerciseHistory(ctx: Ctx, exerciseId: string, limit = 24): ProgressionSession[] {
  const rows = all(
    ctx.db,
    `SELECT w.id AS workout_id, w.started_at, w.fatigue, w.discomfort AS w_disc, we.id AS we_id, we.machine_id, we.discomfort AS we_disc, rd.intensity
       FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id LEFT JOIN routine_days rd ON rd.id = w.routine_day_id
      WHERE we.exercise_id = ? AND w.user_id = ? AND w.status = 'finished' AND w.deleted_at IS NULL AND we.deleted_at IS NULL
      ORDER BY w.started_at DESC LIMIT ?`,
    exerciseId, ctx.userId, limit,
  );
  return rows.map((r) => ({
    workoutId: String(r.workout_id), startedAt: String(r.started_at), machineId: (r.machine_id as string) ?? null,
    intensityClass: r.intensity === 'light' ? 'light' : 'normal', discomfort: Number(r.w_disc) === 1 || Number(r.we_disc) === 1,
    fatigue: r.fatigue == null ? null : Number(r.fatigue),
    sets: all(ctx.db, 'SELECT set_type, warmup_kind, weight_value, weight_unit, weight_kg, reps, rir, rpe, completed, verification_status FROM workout_sets WHERE workout_exercise_id = ? AND deleted_at IS NULL ORDER BY position', r.we_id).map((s) => ({
      setType: s.set_type as never, warmupKind: (s.warmup_kind as never) ?? null,
      weightValue: s.weight_value == null ? null : Number(s.weight_value), weightUnit: (s.weight_unit as WeightUnit) ?? null,
      weightKg: s.weight_kg == null ? null : Number(s.weight_kg), reps: s.reps == null ? null : Number(s.reps),
      rir: s.rir == null ? null : Number(s.rir), rpe: s.rpe == null ? null : Number(s.rpe),
      completed: Number(s.completed) === 1, verificationStatus: s.verification_status as never,
    })),
  }));
}

// ------------------------------------------------------------------ Cargas disponibles
export interface AvailableLoads {
  loadType: string;
  scale: { values: number[]; unit: WeightUnit; source: 'machine_scale' | 'weight_scale' } | null;
  bar: { value: number; unit: WeightUnit } | null;
  plates: Array<{ value: number; unit: WeightUnit }>;
}
export function availableLoads(ctx: Ctx, exerciseId: string, machineId: string | null): AvailableLoads {
  const ex = get(ctx.db, 'SELECT load_type FROM exercises WHERE id = ?', exerciseId);
  const loadType = String(ex?.load_type ?? 'external');
  const scaleOf = (id: unknown, source: 'machine_scale' | 'weight_scale') => {
    if (!id) return null;
    const s = get(ctx.db, 'SELECT unit, "values" AS v FROM weight_scales WHERE id = ? AND user_id = ? AND deleted_at IS NULL', id, ctx.userId);
    if (!s || s.unit === 'level') return null;
    return { values: JSON.parse(String(s.v)) as number[], unit: s.unit as WeightUnit, source };
  };
  let scale: AvailableLoads['scale'] = null;
  if (machineId) {
    const m = get(ctx.db, 'SELECT weight_scale_id FROM machines WHERE id = ? AND user_id = ? AND deleted_at IS NULL', machineId, ctx.userId);
    scale = scaleOf(m?.weight_scale_id, 'machine_scale');
  }
  if (!scale && loadType === 'dumbbell') {
    const s = get(ctx.db, "SELECT id FROM weight_scales WHERE user_id = ? AND deleted_at IS NULL AND kind = 'dumbbell' ORDER BY updated_at DESC LIMIT 1", ctx.userId);
    scale = scaleOf(s?.id, 'weight_scale');
  }
  let bar: AvailableLoads['bar'] = null;
  let plates: AvailableLoads['plates'] = [];
  if (loadType === 'barbell' || loadType === 'smith') {
    const b = get(ctx.db, `SELECT weight_value, weight_unit FROM bars WHERE user_id = ? AND deleted_at IS NULL AND ${loadType === 'smith' ? "kind = 'smith'" : "(kind IS NULL OR kind <> 'smith')"} ORDER BY updated_at DESC LIMIT 1`, ctx.userId);
    if (b) bar = { value: Number(b.weight_value), unit: b.weight_unit as WeightUnit };
    plates = all(ctx.db, 'SELECT weight_value, weight_unit FROM plates WHERE user_id = ? AND deleted_at IS NULL AND (pairs IS NULL OR pairs > 0)', ctx.userId).map((p) => ({ value: Number(p.weight_value), unit: p.weight_unit as WeightUnit }));
  }
  return { loadType, scale, bar, plates };
}

/** Escala (lista de valores) utilizable por el motor de progresión. Para barra: barra + pares del disco más pequeño. */
export function progressionScale(l: AvailableLoads): { values: number[]; unit: WeightUnit } | null {
  if (l.scale) return { values: l.scale.values, unit: l.scale.unit };
  if (l.bar && l.plates.length) {
    const toKg = (v: number, u: WeightUnit) => (u === 'lb' ? v * 0.45359237 : v);
    const barKg = toKg(l.bar.value, l.bar.unit);
    const step = 2 * Math.min(...l.plates.map((p) => toKg(p.value, p.unit)));
    return { values: Array.from({ length: 121 }, (_, k) => Math.round((barKg + k * step) * 100) / 100), unit: 'kg' };
  }
  return null;
}

/** Máquina usada más recientemente con el ejercicio (no se asumen equivalencias entre máquinas). */
export function lastMachineFor(ctx: Ctx, exerciseId: string): string | null {
  const r = get(ctx.db, "SELECT we.machine_id FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id WHERE we.exercise_id = ? AND w.user_id = ? AND w.deleted_at IS NULL AND we.deleted_at IS NULL ORDER BY w.started_at DESC LIMIT 1", exerciseId, ctx.userId);
  return (r?.machine_id as string) ?? null;
}
