import { planLoad, type AdvisorInput, type AdvisorSet, type LoadAdvice } from '@shared/logic/load-advisor';
import { trainingTrend } from './trainingTrend';
import { db } from '@/persistence/db';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { planNextSession, suggestNextSet, type CoachSessionPlan, type CoachSessionInput } from '@shared/logic/progression';
import { loadRecentTraining } from './recentTraining';
import type { Workout, WorkoutSet } from '@/types/api';
import { toIsoDate } from '@/utils/dates';

export type Entry = WorkoutFull['exercises'][number];
export type Advice = { trend?: string | null; title: string; why: string; load?: { weightValue: number; weightUnit: 'kg' | 'lb' } };
export const loadLabel = (value: number, unit: string, mode: WorkoutSet['weightEntryMode']) =>
  value + ' ' + unit + (mode === 'per_hand' ? ' por mano' : mode === 'per_side' ? ' por lado' : ' en total');

/** En polea sólo se propone un peso si se conoce la escala: si no, podría sugerir una placa que no existe. */
const canSuggestLoad = (loadType: WorkoutSet['loadType'], input?: CoachSessionInput) =>
  ['external','barbell','dumbbell','machine_weight','smith'].includes(loadType) || (loadType === 'cable' && Boolean(input?.scale));

export function sessionAdvice(result: CoachSessionPlan, set: WorkoutSet, input?: CoachSessionInput): Advice {
  const why = [...result.reasons, ...result.uncertaintyReasons].join(' ');
  const titles = {
    MAINTAIN_WEIGHT: 'Mantén la carga', INCREASE_WEIGHT: 'Revisa el siguiente incremento',
    INCREASE_REPS: 'Prioriza repeticiones', REVIEW_LOAD: 'Revisa la carga',
    INSUFFICIENT_DATA: 'Faltan datos comparables', NO_RECOMMENDATION: 'Sin propuesta de carga',
  };
  const title = titles[result.outcome];
  const s = result.suggested;
  const reps = s?.repsTarget ? ' · ' + s.repsTarget + ' reps' : '';
  if (!s?.weightValue || !s.weightUnit || !canSuggestLoad(set.loadType, input))
    return { title: title + (result.outcome === 'INCREASE_REPS' ? reps : ''), why };
  const load = { weightValue: s.weightValue, weightUnit: s.weightUnit };
  return { title: loadLabel(load.weightValue, load.weightUnit, set.weightEntryMode) + reps, why, load };
}

export function nextAdvice(input: CoachSessionInput, sets: WorkoutSet[], next?: WorkoutSet): Advice {
  if (!next) return { title: 'Series de trabajo completas', why: 'Revisa los datos antes de pasar al siguiente ejercicio.' };
  const todaySets = sets.filter(s => s.weightEntryMode === next.weightEntryMode && s.loadType === next.loadType &&
    ['normal', 'failure', 'failed_attempt'].includes(s.setType));
  const plan = suggestNextSet({ ...input, todaySets });
  const why = plan.reasons.join(' ');
  const s = plan.suggested;
  const title = { REPEAT: 'Mantén la carga', REDUCE_LOAD: 'Revisa la carga', TARGET_REACHED: 'Objetivo completado', NO_RECOMMENDATION: 'Sin propuesta de peso' }[plan.action];
  if (!s?.weightValue || !s.weightUnit || (plan.action === 'REDUCE_LOAD' && !(s.weightKg != null && s.weightKg < (todaySets.filter(t => t.completed || t.setType === 'failed_attempt').at(-1)?.weightKg ?? 0))) ||
    !canSuggestLoad(next.loadType, input)) return { title, why };
  const load = { weightValue: s.weightValue, weightUnit: s.weightUnit };
  return { title: loadLabel(load.weightValue, load.weightUnit, next.weightEntryMode) +
    (s.repsTarget ? ' · ' + s.repsTarget + ' reps' : ''), load, why };
}

export async function readCoachContext(w: Workout, entry: Entry) {
  const [day, routine, machines, logs] = await Promise.all([
    w.routineDayId ? db.routineDays.get(w.routineDayId) : null,
    entry.routineExerciseId ? db.routineExercises.get(entry.routineExerciseId) : null,
    db.machines.where('exerciseId').equals(entry.exerciseId).toArray(),
    db.recoveryLogs.where('date').equals(toIsoDate(new Date(w.startedAt))).toArray(),
  ]);
  const available = machines.filter(m => !m.deletedAt);
  const min = routine?.repsMin ?? null;
  const max = routine?.repsMax ?? null;
  const blocked = Boolean(w.discomfort || entry.discomfort || logs.some(l => !l.deletedAt && l.discomfort));
  const context = { min, max, available, blocked, input: null };
  const set = entry.sets.find(s => ['normal','failure','failed_attempt'].includes(s.setType));
  if (blocked || !set) return { ...context, suggestion: null };
  const input = await workoutRepo.getCoachInput(entry.exerciseId, {
    machineId: entry.machineId, entryMode: set.weightEntryMode, loadType: set.loadType,
    routineExerciseId: entry.routineExerciseId, setsTarget: routine?.setsMin ?? null,
    repsMin: min, repsMax: max, rirTarget: routine?.rirTarget ?? null, through: w.startedAt,
    intensityClass: (day ? day.intensity === 'light' : /liger[oa]/i.test(w.title)) ? 'light' : 'normal',
  });
  const latest = logs.filter(l => !l.deletedAt && l.fatigue != null).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  input.currentFatigue = latest?.fatigue ?? null;
  if (w.status !== 'finished') {
    const ex = await db.exercises.get(entry.exerciseId);
    if (ex?.primaryMuscleId) {
      input.primaryMuscleSlug = (await db.muscles.get(ex.primaryMuscleId))?.slug;
      input.recentLoad = await loadRecentTraining();
    }
  }
  const plan = planNextSession(input);
  // Primera vez con este ejercicio: no hay nada que comparar todavía
  const suggestion = (set.loadType === 'machine_weight' && !entry.machineId) || (plan.outcome === 'INSUFFICIENT_DATA' && !input.history.length)
    ? { trend: null, title: 'Escribe tu primer peso', why: 'Aún no hay datos de este ejercicio. Empieza con un peso que controles; desde la siguiente serie te recomendaré cuánto poner.' }
    : { ...sessionAdvice(plan, set, input), trend: trainingTrend(input) };
  return { ...context, input, suggestion };
}

const WORK = new Set(['normal', 'failure', 'failed_attempt']);
type RawSet = Pick<WorkoutSet, 'setType' | 'weightValue' | 'weightUnit' | 'reps' | 'rir' | 'completed'>;
const toAdvisorSets = (sets: RawSet[]): AdvisorSet[] => sets
  .filter((s) => WORK.has(s.setType) && (s.completed || s.setType === 'failed_attempt') && s.weightValue && s.weightUnit)
  .map((s) => ({ weightValue: s.weightValue!, weightUnit: s.weightUnit!, reps: s.reps ?? 0, rir: s.rir, ...(s.setType === 'failed_attempt' ? { failed: true } : {}) }));

/** Datos para recomendar peso: series de hoy y sesiones anteriores del mismo ejercicio, máquina y tipo de día. */
export function advisorInput(input: CoachSessionInput, sets: WorkoutSet[], at: string): AdvisorInput {
  const model = sets.find((s) => WORK.has(s.setType));
  const comparable = input.history
    .filter((h) => !h.discomfort && (h.intensityClass ?? 'normal') === (input.intensityClass ?? 'normal') && Date.parse(h.startedAt) < Date.parse(at))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const same = comparable.filter((h) => (h.machineId ?? null) === (input.machineId ?? null));
  // Si la última vez no se eligió máquina, esa sesión sigue sirviendo de referencia
  const history = same.length ? same : comparable.filter((h) => !h.machineId);
  return {
    loadType: input.loadType,
    target: { sets: input.target.sets, repsMin: input.target.repsMin, repsMax: input.target.repsMax, rirTarget: input.target.rirTarget },
    today: toAdvisorSets(sets.filter((s) => s.weightEntryMode === model?.weightEntryMode && s.loadType === model?.loadType)),
    previous: history.map((h) => ({ daysAgo: Math.max(0, Math.floor((Date.parse(at) - Date.parse(h.startedAt)) / 86_400_000)), sets: toAdvisorSets(h.sets.filter((s) => s.verificationStatus === 'verified') as RawSet[]) }))
      .filter((h) => h.sets.length).slice(0, 4),
    scale: input.scale ?? null,
    fatigue: input.currentFatigue ?? null,
    lightDay: input.intensityClass === 'light',
  };
}

export function describeAdvice(a: LoadAdvice, mode: WorkoutSet['weightEntryMode']): Advice {
  return {
    title: `${loadLabel(a.weightValue, a.weightUnit, mode)} · ${a.reps} reps`,
    why: a.reason + (a.approx ? ' Usa el escalón más parecido que tengas.' : ''),
    load: { weightValue: a.weightValue, weightUnit: a.weightUnit },
  };
}

/** Con qué peso empezar la semana siguiente, según lo hecho en esta sesión. */
export function nextWeekStart(input: CoachSessionInput, sets: WorkoutSet[]): LoadAdvice | null {
  const now = advisorInput({ ...input, history: [] }, sets, new Date().toISOString());
  return planLoad({ ...now, fatigue: null, today: [], previous: [{ daysAgo: 7, sets: now.today }] })?.advice ?? null;
}
