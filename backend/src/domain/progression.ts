/**
 * Sugerencias de progresión (Release 1). Reúne historial, escala disponible, etapa y fatiga, y delega
 * la decisión en las reglas puras compartidas (shared/logic/progression.ts). Nunca modifica cargas.
 */
import { get } from '../db/database.js';
import type { Ctx } from '../db/repository.js';
import { notFound } from '../lib/errors.js';
import { suggestProgression, type ProgressionInput } from '../../../shared/logic/progression.js';
import type { ProgressionSuggestion } from '../../../shared/types.js';
import { activePhase, availableLoads, dayInfo, declaredFatigue, exerciseHistory, lastMachineFor, progressionPrefs, progressionScale } from './r1-common.js';

export interface SuggestQuery {
  exerciseId: string;
  machineId?: string | null;
  intensity?: 'normal' | 'light';
  routineExerciseId?: string | null;
}

export function suggestionFor(ctx: Ctx, q: SuggestQuery): ProgressionSuggestion & { exerciseName: string } {
  const { input, exerciseName } = progressionInputFor(ctx, q);
  return { ...suggestProgression(input), exerciseName };
}

/** Reúne el contexto real (historial, escala, etapa, fatiga declarada, preferencias) de un ejercicio. */
export function progressionInputFor(ctx: Ctx, q: SuggestQuery): { input: ProgressionInput; exerciseName: string; primaryMuscleSlug: string | null } {
  const ex = get(ctx.db, 'SELECT name, load_type FROM exercises WHERE id = ? AND (user_id = ? OR user_id IS NULL)', q.exerciseId, ctx.userId);
  if (!ex) throw notFound('Ejercicio');
  let target = { sets: null as number | null, repsMin: null as number | null, repsMax: null as number | null, rirTarget: null as number | null };
  let intensity = q.intensity ?? 'normal';
  if (q.routineExerciseId) {
    const re = get(ctx.db, 'SELECT re.sets_min, re.reps_min, re.reps_max, re.rir_target, rd.intensity FROM routine_exercises re JOIN routine_days rd ON rd.id = re.routine_day_id WHERE re.id = ? AND re.user_id = ?', q.routineExerciseId, ctx.userId);
    if (!re) throw notFound('Ejercicio de rutina');
    target = { sets: re.sets_min == null ? null : Number(re.sets_min), repsMin: re.reps_min == null ? null : Number(re.reps_min), repsMax: re.reps_max == null ? null : Number(re.reps_max), rirTarget: re.rir_target == null ? null : Number(re.rir_target) };
    if (!q.intensity) intensity = re.intensity === 'light' ? 'light' : 'normal';
  }
  const machineId = q.machineId !== undefined ? q.machineId : lastMachineFor(ctx, q.exerciseId);
  const loads = availableLoads(ctx, q.exerciseId, machineId ?? null);
  const input: ProgressionInput = {
    exerciseId: q.exerciseId, routineExerciseId: q.routineExerciseId ?? null, machineId: machineId ?? null, intensityClass: intensity,
    loadType: String(ex.load_type), target, history: exerciseHistory(ctx, q.exerciseId, 24), scale: progressionScale(loads),
    phaseType: activePhase(ctx)?.type ?? null, currentFatigue: declaredFatigue(ctx), prefs: progressionPrefs(ctx),
  };
  const m = get(ctx.db, 'SELECT m.slug FROM exercises e JOIN muscles m ON m.id = e.primary_muscle_id WHERE e.id = ?', q.exerciseId);
  return { input, exerciseName: String(ex.name), primaryMuscleSlug: m ? String(m.slug) : null };
}

export function suggestionsForDay(ctx: Ctx, routineDayId: string) {
  const day = dayInfo(ctx, routineDayId);
  if (day.dayType === 'rest') return [];
  return day.exercises.map((e) => suggestionFor(ctx, { exerciseId: e.exerciseId, routineExerciseId: e.routineExerciseId, intensity: day.dayType === 'light' ? 'light' : 'normal' }));
}
