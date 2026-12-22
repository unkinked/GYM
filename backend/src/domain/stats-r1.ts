/**
 * Estadísticas de la Release 1: seguimiento corporal, comparaciones por período, series por grupo muscular,
 * frecuencia, recuperación, fuerza relativa e historial por máquina.
 * Reglas: nunca se inventan datos (null + nota), la fuerza sólo se compara entre ejercicio + máquina idénticos,
 * y no se emiten objetivos automáticos, dietas ni diagnósticos.
 */
import { all, get } from '../db/database.js';
import type { Ctx } from '../db/repository.js';
import { badRequest, notFound } from '../lib/errors.js';
import { epley1RM, isEffectiveSet, isValidForStats, round2, setVolumeKg, type SummarySet } from '../../../shared/logic/summary.js';
import type { BodyStats, ComparePeriod, PeriodComparison, PeriodMetrics } from '../../../shared/types.js';
import { activePhase } from './r1-common.js';
import { localDate, userTimeZone } from './rotation-apply.js';
import { dayStart, isoWeekStart } from './services.js';

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const STRENGTH_NOTE = 'Mantener la fuerza no demuestra por sí solo que se conserve la masa muscular.';
type Rec = Record<string, unknown>;

/** Límites en UTC de un rango de días del usuario: [inicio de from, inicio del día siguiente a to). */
function bounds(ctx: Ctx, from?: string, to?: string): [string, string] {
  const tz = userTimeZone(ctx);
  const isDay = (d?: string): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d > '1000' && d < '9999');
  return [isDay(from) ? dayStart(from, tz) : from ?? '0000', isDay(to) ? dayStart(to, tz, 1) : to ?? '9999'];
}

// ------------------------------------------------------------------ Seguimiento corporal
const MEASURE_FIELDS = ['weight_kg', 'body_fat_percent', 'waist_cm', 'neck_cm', 'chest_cm', 'shoulders_cm', 'arm_left_cm', 'arm_right_cm', 'forearm_left_cm', 'forearm_right_cm', 'abdomen_cm', 'hips_cm', 'thigh_left_cm', 'thigh_right_cm', 'calf_left_cm', 'calf_right_cm'];
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function bodyStats(ctx: Ctx, from?: string, to?: string): BodyStats {
  const rows = all(ctx.db, `SELECT measured_at, ${MEASURE_FIELDS.join(', ')} FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND measured_at >= ? AND measured_at < ? ORDER BY measured_at`, ctx.userId, ...bounds(ctx, from, to));
  const tz = userTimeZone(ctx);
  // Un valor por día (el último registrado ese día)
  const byDay = new Map<string, number>();
  for (const r of rows) if (r.weight_kg != null) byDay.set(localDate(String(r.measured_at), tz), Number(r.weight_kg));
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const weight = days.map(([date, kg]) => {
    const t = Date.parse(date);
    const win = days.filter(([d]) => Date.parse(d) > t - 7 * DAY && Date.parse(d) <= t).map(([, v]) => v);
    // Media móvil de 7 días sólo con ≥3 registros en la ventana; si no, null (sin interpolar)
    return { date, weightKg: kg, avg7: win.length >= 3 ? round2(win.reduce((a, b) => a + b, 0) / win.length) : null };
  });
  const weeks = new Map<string, number[]>();
  for (const [d, kg] of days) weeks.set(isoWeekStart(`${d}T12:00:00Z`, 'UTC'), [...(weeks.get(isoWeekStart(`${d}T12:00:00Z`, 'UTC')) ?? []), kg]);
  let prevAvg: number | null = null;
  let prevWeek: string | null = null;
  const weeklyChange = [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, v]) => {
    const avgKg = round2(v.reduce((a, b) => a + b, 0) / v.length);
    // Variación sólo respecto a la semana inmediatamente anterior con datos
    const consecutive = prevWeek && Date.parse(weekStart) - Date.parse(prevWeek) === 7 * DAY;
    const changeKg = prevAvg != null && consecutive ? round2(avgKg - prevAvg) : null;
    prevAvg = avgKg;
    prevWeek = weekStart;
    return { weekStart, avgKg, changeKg, measurements: v.length };
  });
  const waist = rows.filter((r) => r.waist_cm != null).map((r) => ({ date: localDate(String(r.measured_at), tz), waistCm: Number(r.waist_cm) }));
  const pick = (r: Rec | undefined) => (r ? Object.fromEntries(MEASURE_FIELDS.map((f) => [camel(f), r[f] == null ? null : Number(r[f])])) : null);
  const notes: string[] = [];
  if (rows.length < 2) notes.push('Hay menos de dos mediciones: no se pueden calcular tendencias.');
  if (weight.some((w) => w.avg7 == null)) notes.push('La media móvil de 7 días sólo se muestra con al menos 3 registros en la ventana.');
  notes.push('Las tendencias de peso no son objetivos ni recomendaciones; no se generan metas de pérdida de peso ni dietas.');
  return { measurementsCount: rows.length, weight, weeklyChange, waist, latest: pick(rows[rows.length - 1]), first: pick(rows[0]), notes };
}

// ------------------------------------------------------------------ Datos de entrenamientos
interface WSet extends SummarySet { workoutId: string; startedAt: string; machineId: string | null; primaryMuscleId: string | null }
function setsBetween(ctx: Ctx, from: string, to: string): WSet[] {
  return all(
    ctx.db,
    `SELECT s.id, s.set_type, s.warmup_kind, s.reps, s.weight_kg, s.effective_load_kg, s.completed, s.verification_status, s.duration_seconds, s.load_type,
            we.exercise_id, we.machine_id, w.id AS workout_id, w.started_at, e.primary_muscle_id
       FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
      WHERE w.user_id = ? AND w.status = 'finished' AND w.deleted_at IS NULL AND we.deleted_at IS NULL AND s.deleted_at IS NULL
        AND w.started_at >= ? AND w.started_at < ?`,
    ctx.userId, ...bounds(ctx, from, to),
  ).map((r) => ({
    id: String(r.id), exerciseId: String(r.exercise_id), setType: r.set_type as never, warmupKind: (r.warmup_kind as never) ?? null,
    reps: r.reps == null ? null : Number(r.reps), weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
    effectiveLoadKg: r.effective_load_kg == null ? null : Number(r.effective_load_kg), completed: Number(r.completed) === 1,
    verificationStatus: r.verification_status as never, durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
    loadType: (r.load_type as string) ?? null, workoutId: String(r.workout_id), startedAt: String(r.started_at),
    machineId: (r.machine_id as string) ?? null, primaryMuscleId: (r.primary_muscle_id as string) ?? null,
  }));
}

function metrics(ctx: Ctx, from: string, to: string): PeriodMetrics {
  const range = bounds(ctx, from, to);
  const sets = setsBetween(ctx, from, to);
  const eff = sets.filter(isEffectiveSet);
  const avg = (sql: string, col: string) => {
    const r = get(ctx.db, sql, ctx.userId, ...range);
    return r?.[col] == null ? null : round2(Number(r[col]));
  };
  const sessions = Number(get(ctx.db, "SELECT COUNT(*) AS n FROM workouts WHERE user_id = ? AND status = 'finished' AND deleted_at IS NULL AND started_at >= ? AND started_at < ?", ctx.userId, ...range)?.n ?? 0);
  return {
    from, to, sessions, effectiveSets: eff.length, totalReps: eff.reduce((a, s) => a + (s.reps ?? 0), 0),
    validVolumeKg: round2(sets.reduce((a, s) => a + setVolumeKg(s), 0)),
    avgEnergy: avg("SELECT AVG(energy) AS v FROM workouts WHERE user_id = ? AND status = 'finished' AND deleted_at IS NULL AND started_at >= ? AND started_at < ?", 'v'),
    avgFatigue: avg("SELECT AVG(fatigue) AS v FROM workouts WHERE user_id = ? AND status = 'finished' AND deleted_at IS NULL AND started_at >= ? AND started_at < ?", 'v'),
    avgSleepHours: (() => { const r = get(ctx.db, 'SELECT AVG(sleep_hours) AS v FROM recovery_logs WHERE user_id = ? AND deleted_at IS NULL AND date >= ? AND date <= ?', ctx.userId, from, to); return r?.v == null ? null : round2(Number(r.v)); })(),
    bodyweightAvgKg: avg('SELECT AVG(weight_kg) AS v FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND measured_at >= ? AND measured_at < ?', 'v'),
    measurements: Number(get(ctx.db, 'SELECT COUNT(*) AS n FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND measured_at >= ? AND measured_at < ?', ctx.userId, ...range)?.n ?? 0),
  };
}

function bestE1rm(sets: WSet[]): Map<string, { exerciseId: string; machineId: string | null; v: number }> {
  const m = new Map<string, { exerciseId: string; machineId: string | null; v: number }>();
  for (const s of sets) {
    if (!isValidForStats(s) || s.effectiveLoadKg == null) continue;
    const e = epley1RM(s.effectiveLoadKg, s.reps ?? 0);
    if (e == null) continue;
    const k = `${s.exerciseId}|${s.machineId ?? ''}`;
    if (!m.has(k) || m.get(k)!.v < e) m.set(k, { exerciseId: s.exerciseId, machineId: s.machineId, v: e });
  }
  return m;
}

export function compare(ctx: Ctx, period: ComparePeriod, q: { from?: string; to?: string; workoutId?: string } = {}): PeriodComparison {
  const tz = userTimeZone(ctx);
  const today = localDate(Date.now(), tz);
  const now = Date.parse(today); // el día del usuario; los rangos se restan en días completos
  let cur: [string, string];
  let prev: [string, string] | null;
  const notes: string[] = [STRENGTH_NOTE];
  switch (period) {
    case 'previous_week': {
      const ws = isoWeekStart(`${today}T12:00:00Z`, 'UTC');
      cur = [ws, today];
      prev = [iso(Date.parse(ws) - 7 * DAY), iso(Date.parse(ws) - DAY)];
      break;
    }
    case 'last_30_days': cur = [iso(now - 29 * DAY), today]; prev = [iso(now - 59 * DAY), iso(now - 30 * DAY)]; break;
    case 'last_90_days': cur = [iso(now - 89 * DAY), today]; prev = [iso(now - 179 * DAY), iso(now - 90 * DAY)]; break;
    case 'phase_start': {
      const ph = activePhase(ctx);
      if (!ph) throw badRequest('No hay una etapa activa (training-phases) para comparar con su inicio');
      cur = [ph.startDate, today];
      const len = Math.max(1, Math.round((now - Date.parse(ph.startDate)) / DAY));
      prev = [iso(Date.parse(ph.startDate) - len * DAY), iso(Date.parse(ph.startDate) - DAY)];
      notes.push(`Etapa «${ph.name}» desde ${ph.startDate}; se compara con un período de igual duración previo al inicio.`);
      break;
    }
    case 'custom': {
      if (!q.from || !q.to) throw badRequest('Indica from y to (YYYY-MM-DD)');
      cur = [q.from, q.to];
      const len = Math.max(1, Math.round((Date.parse(q.to) - Date.parse(q.from)) / DAY) + 1);
      prev = [iso(Date.parse(q.from) - len * DAY), iso(Date.parse(q.from) - DAY)];
      break;
    }
    case 'last_equivalent': {
      const w = q.workoutId
        ? get(ctx.db, 'SELECT id, routine_day_id, title, started_at FROM workouts WHERE id = ? AND user_id = ?', q.workoutId, ctx.userId)
        : get(ctx.db, "SELECT id, routine_day_id, title, started_at FROM workouts WHERE user_id = ? AND status = 'finished' AND deleted_at IS NULL ORDER BY started_at DESC LIMIT 1", ctx.userId);
      if (!w) throw notFound('Entrenamiento');
      const p = w.routine_day_id
        ? get(ctx.db, "SELECT started_at FROM workouts WHERE user_id = ? AND routine_day_id = ? AND id <> ? AND status = 'finished' AND deleted_at IS NULL AND started_at < ? ORDER BY started_at DESC LIMIT 1", ctx.userId, w.routine_day_id, w.id, w.started_at)
        : get(ctx.db, "SELECT started_at FROM workouts WHERE user_id = ? AND title = ? AND id <> ? AND status = 'finished' AND deleted_at IS NULL AND started_at < ? ORDER BY started_at DESC LIMIT 1", ctx.userId, w.title, w.id, w.started_at);
      const d = localDate(String(w.started_at), tz);
      const pd = p ? localDate(String(p.started_at), tz) : null;
      cur = [d, d];
      prev = pd ? [pd, pd] : null;
      if (!p) notes.push('No hay una sesión equivalente anterior.');
      break;
    }
    default:
      throw badRequest('period inválido');
  }
  const current = metrics(ctx, cur[0], cur[1]);
  const previous = prev ? metrics(ctx, prev[0], prev[1]) : null;
  const a = bestE1rm(setsBetween(ctx, cur[0], cur[1]));
  const b = prev ? bestE1rm(setsBetween(ctx, prev[0], prev[1])) : new Map();
  const keys = new Set([...a.keys(), ...b.keys()]);
  const strength = [...keys].map((k) => {
    const x = a.get(k) ?? b.get(k)!;
    return { exerciseId: x.exerciseId, machineId: x.machineId, currentBestE1rmKg: a.get(k) ? round2(a.get(k)!.v) : null, previousBestE1rmKg: b.get(k) ? round2(b.get(k)!.v) : null };
  });
  if (previous && previous.sessions === 0) notes.push('El período anterior no tiene entrenamientos registrados.');
  return { period, current, previous, strength, notes };
}

// ------------------------------------------------------------------ Series por grupo muscular, frecuencia, recuperación
export function muscleSets(ctx: Ctx, weeks = 12) {
  const tz = userTimeZone(ctx);
  const from = iso(Date.parse(isoWeekStart(new Date().toISOString(), tz)) - (weeks - 1) * 7 * DAY);
  const sets = setsBetween(ctx, from, localDate(Date.now(), tz)).filter(isEffectiveSet);
  const names = new Map(all(ctx.db, 'SELECT id, slug, name FROM muscles WHERE deleted_at IS NULL').map((m) => [String(m.id), { slug: String(m.slug), name: String(m.name) }]));
  const acc = new Map<string, number>();
  for (const s of sets) {
    const k = `${isoWeekStart(s.startedAt, tz)}|${s.primaryMuscleId ?? 'sin_musculo'}`;
    acc.set(k, (acc.get(k) ?? 0) + 1);
  }
  return [...acc.entries()].map(([k, n]) => {
    const [weekStart, muscleId] = k.split('|') as [string, string];
    const m = names.get(muscleId);
    return { weekStart, muscleId: muscleId === 'sin_musculo' ? null : muscleId, muscleSlug: m?.slug ?? null, muscleName: m?.name ?? 'Sin músculo asignado', effectiveSets: n };
  }).sort((a, b) => a.weekStart.localeCompare(b.weekStart) || b.effectiveSets - a.effectiveSets);
}

export function frequency(ctx: Ctx, weeks = 12) {
  const tz = userTimeZone(ctx);
  const from = iso(Date.parse(isoWeekStart(new Date().toISOString(), tz)) - (weeks - 1) * 7 * DAY);
  const ws = all(ctx.db, "SELECT started_at, summary FROM workouts WHERE user_id = ? AND status = 'finished' AND deleted_at IS NULL AND started_at >= ? ORDER BY started_at", ctx.userId, bounds(ctx, from)[0]);
  const acc = new Map<string, { sessions: number; compliance: number[] }>();
  for (const w of ws) {
    const k = isoWeekStart(String(w.started_at), tz);
    const e = acc.get(k) ?? { sessions: 0, compliance: [] };
    e.sessions++;
    const sum = w.summary ? (JSON.parse(String(w.summary)) as { routineCompliance?: number | null }) : null;
    if (sum?.routineCompliance != null) e.compliance.push(sum.routineCompliance);
    acc.set(k, e);
  }
  return [...acc.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, e]) => ({
    weekStart, sessions: e.sessions, avgCompliance: e.compliance.length ? round2(e.compliance.reduce((a, b) => a + b, 0) / e.compliance.length) : null, sessionsWithPlan: e.compliance.length,
  }));
}

export function recovery(ctx: Ctx, from?: string, to?: string) {
  return all(ctx.db, 'SELECT date, sleep_hours, sleep_quality, energy, fatigue, stress FROM recovery_logs WHERE user_id = ? AND deleted_at IS NULL AND date >= ? AND date <= ? ORDER BY date', ctx.userId, from ?? '0000-00-00', to ?? '9999-12-31').map((r) => ({
    date: String(r.date), sleepHours: r.sleep_hours == null ? null : Number(r.sleep_hours), sleepQuality: r.sleep_quality == null ? null : Number(r.sleep_quality),
    energy: r.energy == null ? null : Number(r.energy), fatigue: r.fatigue == null ? null : Number(r.fatigue), stress: r.stress == null ? null : Number(r.stress),
  }));
}

/** 1RM estimado ÷ peso corporal (medición a ±7 días). Agrupado por máquina para no mezclar equipos. */
export function relativeStrength(ctx: Ctx, exerciseId: string) {
  const sets = setsBetween(ctx, '0000-01-01', '9999-12-31').filter((s) => s.exerciseId === exerciseId);
  const bw = all(ctx.db, 'SELECT measured_at, weight_kg FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL ORDER BY measured_at', ctx.userId).map((r) => ({ t: Date.parse(String(r.measured_at)), kg: Number(r.weight_kg) }));
  const byWorkout = new Map<string, { date: string; machineId: string | null; e1rm: number }>();
  for (const s of sets) {
    if (!isValidForStats(s) || s.effectiveLoadKg == null) continue;
    const e = epley1RM(s.effectiveLoadKg, s.reps ?? 0);
    if (e == null) continue;
    const prev = byWorkout.get(s.workoutId);
    if (!prev || prev.e1rm < e) byWorkout.set(s.workoutId, { date: localDate(s.startedAt, userTimeZone(ctx)), machineId: s.machineId, e1rm: e });
  }
  const points = [...byWorkout.values()].sort((a, b) => a.date.localeCompare(b.date)).map((p) => {
    const t = Date.parse(p.date);
    const near = bw.filter((b) => Math.abs(b.t - t) <= 7 * DAY).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
    return { date: p.date, machineId: p.machineId, e1rmKg: round2(p.e1rm), bodyweightKg: near?.kg ?? null, relative: near ? round2(p.e1rm / near.kg) : null };
  });
  const notes = [STRENGTH_NOTE];
  if (points.some((p) => p.relative == null)) notes.push('Sin medición de peso corporal a ±7 días: la fuerza relativa no se calcula (no se interpola).');
  return { exerciseId, points, notes };
}

/** Historial de una máquina concreta (series realizadas con ella). */
export function machineHistory(ctx: Ctx, machineId: string) {
  if (!get(ctx.db, 'SELECT 1 FROM machines WHERE id = ? AND user_id = ?', machineId, ctx.userId)) throw notFound('Máquina');
  return all(
    ctx.db,
    `SELECT w.id AS workout_id, w.started_at, we.exercise_id, e.name AS exercise_name, we.machine_setting_id, s.id AS set_id, s.position, s.set_type, s.warmup_kind,
            s.weight_value, s.weight_unit, s.weight_kg, s.machine_level, s.reps, s.rir, s.completed, s.verification_status
       FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id JOIN exercises e ON e.id = we.exercise_id
      WHERE we.machine_id = ? AND w.user_id = ? AND w.deleted_at IS NULL AND we.deleted_at IS NULL AND s.deleted_at IS NULL
      ORDER BY w.started_at DESC, we.position, s.position LIMIT 2000`,
    machineId, ctx.userId,
  ).map((r) => ({
    workoutId: r.workout_id, startedAt: r.started_at, exerciseId: r.exercise_id, exerciseName: r.exercise_name, machineSettingId: r.machine_setting_id ?? null,
    setId: r.set_id, position: Number(r.position), setType: r.set_type, warmupKind: r.warmup_kind ?? null, weightValue: r.weight_value == null ? null : Number(r.weight_value),
    weightUnit: r.weight_unit ?? null, weightKg: r.weight_kg == null ? null : Number(r.weight_kg), machineLevel: r.machine_level == null ? null : Number(r.machine_level),
    reps: r.reps == null ? null : Number(r.reps), rir: r.rir == null ? null : Number(r.rir), completed: Number(r.completed) === 1, verificationStatus: r.verification_status,
  }));
}
