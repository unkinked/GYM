import { trainingTrend } from './trainingTrend';
import { db } from '@/persistence/db';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { planNextSession, suggestNextSet, type CoachSessionPlan, type CoachSessionInput } from '@shared/logic/progression';
import { loadRecentTraining } from './recentTraining';
import type { Workout, WorkoutSet } from '@/types/api';
import { toIsoDate } from '@/utils/dates';

export type Entry = WorkoutFull['exercises'][number];
export type ExplanationRequest = {
  kind: 'next_set' | 'next_session'; codes: string[]; uncertainty: 'low' | 'medium' | 'high';
  outcome?: string; action?: string;
};
export type Advice = { trend?: string | null; request?: ExplanationRequest; title: string; why: string; load?: { weightValue: number; weightUnit: 'kg' | 'lb' } };
export const loadLabel = (value: number, unit: string, mode: WorkoutSet['weightEntryMode']) =>
  value + ' ' + unit + (mode === 'per_hand' ? ' por mano' : mode === 'per_side' ? ' por lado' : ' en total');

/** En polea sólo se propone un peso si se conoce la escala: si no, podría sugerir una placa que no existe. */
const canSuggestLoad = (loadType: WorkoutSet['loadType'], input?: CoachSessionInput) =>
  ['external','barbell','dumbbell','machine_weight','smith'].includes(loadType) || (loadType === 'cable' && Boolean(input?.scale));

export function sessionAdvice(result: CoachSessionPlan, set: WorkoutSet, input?: CoachSessionInput): Advice {
  const { kind, codes, uncertainty, outcome } = result;
  const request = { kind, codes, uncertainty, outcome };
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
    return { request, title: title + (result.outcome === 'INCREASE_REPS' ? reps : ''), why };
  const load = { weightValue: s.weightValue, weightUnit: s.weightUnit };
  return { request, title: loadLabel(load.weightValue, load.weightUnit, set.weightEntryMode) + reps, why, load };
}

export function nextAdvice(input: CoachSessionInput, sets: WorkoutSet[], next?: WorkoutSet): Advice {
  if (!next) return { title: 'Series de trabajo completas', why: 'Revisa los datos antes de pasar al siguiente ejercicio.' };
  const todaySets = sets.filter(s => s.weightEntryMode === next.weightEntryMode && s.loadType === next.loadType &&
    ['normal', 'failure', 'failed_attempt'].includes(s.setType));
  const plan = suggestNextSet({ ...input, todaySets });
  const { kind, codes, uncertainty, action } = plan;
  const request = { kind, codes, uncertainty, action };
  const why = plan.reasons.join(' ');
  const s = plan.suggested;
  const title = { REPEAT: 'Mantén la carga', REDUCE_LOAD: 'Revisa la carga', TARGET_REACHED: 'Objetivo completado', NO_RECOMMENDATION: 'Sin propuesta de peso' }[plan.action];
  if (!s?.weightValue || !s.weightUnit || (plan.action === 'REDUCE_LOAD' && !(s.weightKg != null && s.weightKg < (todaySets.filter(t => t.completed || t.setType === 'failed_attempt').at(-1)?.weightKg ?? 0))) ||
    !canSuggestLoad(next.loadType, input)) return { request, title, why };
  const load = { weightValue: s.weightValue, weightUnit: s.weightUnit };
  return { request, title: loadLabel(load.weightValue, load.weightUnit, next.weightEntryMode) +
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
  if (set.loadType === 'machine_weight' && !entry.machineId)
    return { ...context, suggestion: { trend: null, title: 'Identifica la máquina', why: 'En Mi gimnasio, vincula una máquina a este ejercicio y configura sus pesos. Selecciónala antes de registrar la primera serie.' } };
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
  return { ...context, input, suggestion: { ...sessionAdvice(planNextSession(input), set, input), trend: trainingTrend(input) } };
}
