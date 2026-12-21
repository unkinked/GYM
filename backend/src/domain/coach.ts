/**
 * RC6 · TRUE Coach (servidor). Reúne el contexto real del usuario y delega en las funciones puras
 * compartidas (shared/logic/progression.ts: planNextSession, suggestNextSet). Nunca modifica cargas,
 * rutinas ni preferencias: sólo devuelve sugerencias con `requiresAcceptance: true`.
 */
import { all, get } from '../db/database.js';
import type { Ctx } from '../db/repository.js';
import { notFound } from '../lib/errors.js';
import {
  planNextSession, suggestNextSet, type CoachSessionPlan, type NextSetSuggestion, type ProgressionSet, type RecentMuscleLoad,
} from '../../../shared/logic/progression.js';
import type { WeightUnit } from '../../../shared/types.js';
import { availableLoads, dayInfo, declaredFatigue, lastMachineFor, progressionPrefs, progressionScale } from './r1-common.js';
import { progressionInputFor, type SuggestQuery } from './progression.js';

export function nextSessionFor(ctx: Ctx, q: SuggestQuery & { recentLoad?: RecentMuscleLoad[] | null; maxJumpPercent?: number }): CoachSessionPlan & { exerciseName: string } {
  const { input, exerciseName, primaryMuscleSlug } = progressionInputFor(ctx, q);
  return { ...planNextSession({ ...input, recentLoad: q.recentLoad ?? null, primaryMuscleSlug, maxJumpPercent: q.maxJumpPercent }), exerciseName };
}

export function nextSessionForDay(ctx: Ctx, routineDayId: string, recentLoad: RecentMuscleLoad[] | null, maxJumpPercent?: number) {
  const day = dayInfo(ctx, routineDayId);
  if (day.dayType === 'rest') return [];
  return day.exercises.map((e) => nextSessionFor(ctx, {
    exerciseId: e.exerciseId, routineExerciseId: e.routineExerciseId, intensity: day.dayType === 'light' ? 'light' : 'normal', recentLoad, maxJumpPercent,
  }));
}

export interface NextSetQuery {
  exerciseId?: string;
  /** Ejercicio del entrenamiento en curso (ya sincronizado): se leen sus series del servidor. */
  workoutExerciseId?: string;
  routineExerciseId?: string | null;
  machineId?: string | null;
  intensity?: 'normal' | 'light';
  /** Series de hoy enviadas por la app (prioridad sobre las del servidor: la app puede ir por delante). */
  todaySets?: ProgressionSet[];
  plannedLoad?: { weightValue: number; weightUnit: WeightUnit } | null;
  discomfortNow?: boolean;
  maxJumpPercent?: number;
}

function setsOf(ctx: Ctx, workoutExerciseId: string): ProgressionSet[] {
  return all(ctx.db, 'SELECT id, set_type, warmup_kind, weight_value, weight_unit, weight_kg, reps, rir, rpe, completed, verification_status FROM workout_sets WHERE workout_exercise_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY position', workoutExerciseId, ctx.userId)
    .map((s) => ({
      id: String(s.id), setType: s.set_type as never, warmupKind: (s.warmup_kind as never) ?? null,
      weightValue: s.weight_value == null ? null : Number(s.weight_value), weightUnit: (s.weight_unit as WeightUnit) ?? null,
      weightKg: s.weight_kg == null ? null : Number(s.weight_kg), reps: s.reps == null ? null : Number(s.reps),
      rir: s.rir == null ? null : Number(s.rir), rpe: s.rpe == null ? null : Number(s.rpe),
      completed: Number(s.completed) === 1, verificationStatus: s.verification_status as never,
    }));
}

export function nextSetFor(ctx: Ctx, q: NextSetQuery): NextSetSuggestion & { exerciseName: string } {
  let exerciseId = q.exerciseId;
  let machineId = q.machineId;
  let routineExerciseId = q.routineExerciseId ?? null;
  let intensity = q.intensity;
  let discomfort = q.discomfortNow ?? false;
  let serverSets: ProgressionSet[] = [];
  if (q.workoutExerciseId) {
    const we = get(ctx.db, `SELECT we.exercise_id, we.machine_id, we.routine_exercise_id, we.discomfort, rd.intensity
        FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id LEFT JOIN routine_days rd ON rd.id = w.routine_day_id
       WHERE we.id = ? AND we.user_id = ? AND we.deleted_at IS NULL`, q.workoutExerciseId, ctx.userId);
    if (!we) throw notFound('Ejercicio del entrenamiento');
    exerciseId ??= String(we.exercise_id);
    if (machineId === undefined) machineId = (we.machine_id as string) ?? null;
    routineExerciseId ??= (we.routine_exercise_id as string) ?? null;
    intensity ??= we.intensity === 'light' ? 'light' : 'normal';
    discomfort ||= Number(we.discomfort) === 1;
    serverSets = setsOf(ctx, q.workoutExerciseId);
  }
  if (!exerciseId) throw notFound('Ejercicio');
  const { input, exerciseName } = progressionInputFor(ctx, { exerciseId, routineExerciseId, machineId: machineId === undefined ? lastMachineFor(ctx, exerciseId) : machineId, intensity });
  const s = suggestNextSet({
    exerciseId, machineId: input.machineId, intensityClass: input.intensityClass, loadType: input.loadType, target: input.target,
    todaySets: q.todaySets ?? serverSets, plannedLoad: q.plannedLoad ?? null,
    scale: progressionScale(availableLoads(ctx, exerciseId, input.machineId)), discomfortNow: discomfort,
    currentFatigue: declaredFatigue(ctx), prefs: progressionPrefs(ctx), maxJumpPercent: q.maxJumpPercent,
  });
  return { ...s, exerciseName };
}
