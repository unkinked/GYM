import {
  bestRecords,
  summarizeWorkout,
  type SummarySet,
} from '@shared/logic/summary';
import { generateApproachSets } from '@shared/logic/approach';
import { type CoachSessionInput, type ProgressionSession } from '@shared/logic/progression';
import {
  DEFAULT_APPROACH_PREFERENCES,
  DEFAULT_PROGRESSION_PREFERENCES,
  type ExerciseRating,
  type ExerciseRatingValue,
  type PersonalRecord,
  type ProgressionDecision,
  type ProgressionSuggestion,
  type RoutineExercise,
  type WeightUnit,
  type Workout,
  type WorkoutExercise,
  type WorkoutSet,
  type WorkoutSummary,
} from '@/types/api';
import { db } from '@/persistence/db';
import { calculateEffectiveLoadKg, estimate1RM, toKg } from '@/utils/weights';
import { nowIso } from '@/utils/uuid';
import { serial, pendingWrites } from '@/utils/serial';
import { softDeleteSynced, upsertSynced } from './baseRepo';
import { profileRepo } from './profileRepo';
import { rotationRepo } from './rotationRepo';

export interface WorkoutFull {
  workout: Workout;
  exercises: Array<WorkoutExercise & { sets: WorkoutSet[] }>;
}

interface StartWorkoutParams {
  title: string;
  routineDayId?: string | null;
  routineExercises?: RoutineExercise[];
  preferredUnit?: WeightUnit;
  startedAt?: string;
  applyRotation?: boolean;
}

const toSummarySets = (wf: WorkoutFull): SummarySet[] =>
  wf.exercises.flatMap((we) =>
    we.sets.map((s) => ({
      id: s.id,
      exerciseId: we.exerciseId,
      setType: s.setType,
      warmupKind: s.warmupKind ?? null,
      reps: s.reps,
      weightKg: s.weightKg,
      effectiveLoadKg: s.effectiveLoadKg,
      completed: s.completed,
      verificationStatus: s.verificationStatus,
      durationSeconds: s.durationSeconds,
      loadType: s.loadType,
      restSeconds: s.restSeconds ?? null,
    })),
  );

/**
 * Una polea elegida desde su escala se guardaba como «machine_weight» y lo importado de Hevy como «external»:
 * son la misma carga y deben servir de historial.
 */
const sameLoad = (a: string, b: string) => {
  const family = (t: string) => (t === 'cable' || t === 'machine_weight' ? 'stack' : t);
  const weighted = (t: string) => ['stack', 'barbell', 'dumbbell', 'smith'].includes(family(t));
  return family(a) === family(b) || (a === 'external' && weighted(b)) || (b === 'external' && weighted(a));
};

async function exerciseOf(workoutExerciseId: string) {
  const we = await db.workoutExercises.get(workoutExerciseId);
  return we ? db.exercises.get(we.exerciseId) : undefined;
}

let starting: Promise<WorkoutFull> | null = null;

export const workoutRepo = {
  async listWorkouts(): Promise<Workout[]> {
    const all = await db.workouts.orderBy('startedAt').reverse().toArray();
    return all.filter((w) => !w.deletedAt && w.status !== 'discarded');
  },

  async listFinishedWorkouts(): Promise<Workout[]> {
    const all = await this.listWorkouts();
    return all.filter((w) => w.status === 'finished');
  },

  async getActiveWorkout(): Promise<WorkoutFull | null> {
    const all = await db.workouts.toArray();
    const active = all.find(
      (w) => !w.deletedAt && (w.status === 'in_progress' || w.status === 'paused'),
    );
    if (!active) return null;
    return this.getWorkoutFull(active.id);
  },

  async getWorkoutFull(workoutId: string): Promise<WorkoutFull | null> {
    const workout = await db.workouts.get(workoutId);
    if (!workout || workout.deletedAt) return null;

    const weList = (await db.workoutExercises.where('workoutId').equals(workoutId).toArray())
      .filter((e) => !e.deletedAt)
      .sort((a, b) => a.position - b.position);

    const exercises: Array<WorkoutExercise & { sets: WorkoutSet[] }> = await Promise.all(
      weList.map(async (we) => {
        const sets = (await db.workoutSets.where('workoutExerciseId').equals(we.id).toArray())
          .filter((s) => !s.deletedAt)
          .sort((a, b) => a.position - b.position);
        return { ...we, sets };
      }),
    );

    // Enriquecer transitoriamente (no se guarda ni se envía en sync) con los metadatos del plan de rotación aplicado
    if (workout.routineDayId) {
      const prefs = await profileRepo.getPreferences();
      const rot = await rotationRepo.getRotationForDay(
        workout.routineDayId,
        workout.startedAt,
        prefs.timezone,
      );
      if (rot) {
        const slotOf = new Map(rot.slots.map((s) => [s.routineExerciseId, s]));
        for (const e of exercises) {
          const s = e.routineExerciseId ? slotOf.get(e.routineExerciseId) : undefined;
          if (!s || s.kind === 'stable' || s.kind === 'excluded' || !s.originalExerciseId) continue;
          const planned =
            e.exerciseId === s.exerciseId
              ? s.sets
              : s.combinedWith && e.exerciseId === s.combinedWith.exerciseId
                ? s.combinedWith.sets
                : null;
          if (planned === null) continue; // el usuario volvió al original o cambió a mano
          e.rotation = {
            planId: rot.planId,
            week: rot.week,
            kind: s.kind,
            originalExerciseId: s.originalExerciseId,
            plannedSets: planned,
            reason: s.reason,
          };
        }
      }
    }

    return { workout, exercises };
  },

  /**
   * Busca las series completadas de la sesión más reciente finalizada para un ejercicio.
   */
  async getPreviousExerciseSets(exerciseId: string, excludeWorkoutId?: string, machineId: string | null = null): Promise<WorkoutSet[]> {
    const [finished, current, days, exercise] = await Promise.all([
      this.listFinishedWorkouts(), excludeWorkoutId ? db.workouts.get(excludeWorkoutId) : undefined,
      db.routineDays.toArray(), db.exercises.get(exerciseId),
    ]);
    if (!machineId && exercise?.loadType === 'machine_weight') return [];
    const light = (w: Workout) => {
      const day = days.find(d => d.id === w.routineDayId);
      return day ? day.intensity === 'light' : /liger[oa]/i.test(w.title);
    };
    const eligible = new Map(finished.filter(w => w.id !== excludeWorkoutId &&
      (!current || light(w) === light(current))).map(w => [w.id, Date.parse(w.startedAt)]));
    const wes = (await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray())
      .filter(we => !we.deletedAt && we.machineId === machineId && eligible.has(we.workoutId))
      .sort((a,b) => eligible.get(b.workoutId)! - eligible.get(a.workoutId)!);

    for (const we of wes) {
      const sets = (await db.workoutSets.where('workoutExerciseId').equals(we.id).toArray())
        .filter(s => !s.deletedAt && s.completed && s.verificationStatus === 'verified' &&
          ['normal','failure'].includes(s.setType) && (!exercise ||
            (sameLoad(s.loadType, exercise.loadType) && s.weightEntryMode === exercise.weightEntryMode)))
        .sort((a, b) => a.position - b.position);
      if (sets.length > 0) return sets;
    }
    return [];
  },

  /** Máquina usada la última vez en este ejercicio, si sigue existiendo. */
  async getLastMachineId(exerciseId: string): Promise<string | null> {
    const entries = (await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray())
      .filter((we) => !we.deletedAt && we.machineId);
    if (!entries.length) return null;
    const finished = new Map((await this.listFinishedWorkouts()).map((w) => [w.id, w.startedAt]));
    const last = entries
      .filter((we) => finished.has(we.workoutId))
      .sort((a, b) => finished.get(b.workoutId)!.localeCompare(finished.get(a.workoutId)!))[0];
    const machine = last?.machineId ? await db.machines.get(last.machineId) : undefined;
    return machine && !machine.deletedAt ? machine.id : null;
  },

  /** Sólo puede haber un entrenamiento abierto: si ya hay uno (o se tocó dos veces), se devuelve ese. */
  async startWorkout(params: StartWorkoutParams): Promise<WorkoutFull> {
    starting ??= (async () => (await this.getActiveWorkout()) ?? this.createWorkout(params))().finally(() => {
      starting = null;
    });
    return starting;
  },

  async createWorkout(params: StartWorkoutParams): Promise<WorkoutFull> {
    const ts = params.startedAt ?? nowIso();
    const prefs = await profileRepo.getPreferences();
    const unit = params.preferredUnit ?? prefs.weightUnit;
    const bodyweightKg = await profileRepo.getLatestWeightKg();

    const workout = await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      routineDayId: params.routineDayId ?? null,
      title: params.title,
      status: 'in_progress',
      startedAt: ts,
      endedAt: null,
      pausedSeconds: 0,
      pausedAt: null,
      energy: null,
      fatigue: null,
      difficulty: null,
      notes: null,
      source: 'user',
      importId: null,
      summary: null,
    });

    let sourceRoutineExs = params.routineExercises;
    if (!sourceRoutineExs && params.routineDayId) {
      sourceRoutineExs = (
        await db.routineExercises.where('routineDayId').equals(params.routineDayId).toArray()
      )
        .filter((re) => !re.deletedAt)
        .sort((a, b) => a.position - b.position);
    }

    const activeRoutineExs = (sourceRoutineExs ?? [])
      .filter((re) => re.isActive && re.exerciseId)
      .sort((a, b) => a.position - b.position);

    // Aplicar plan de rotación vigente (status === 'applied') en la fecha local del usuario
    const rot =
      params.routineDayId && params.applyRotation !== false
        ? await rotationRepo.getRotationForDay(params.routineDayId, ts, prefs.timezone)
        : null;
    const slotOf = new Map((rot?.slots ?? []).map((s) => [s.routineExerciseId, s]));

    const exercises: Array<WorkoutExercise & { sets: WorkoutSet[] }> = [];
    let pos = 0;

    for (const re of activeRoutineExs) {
      const slot = slotOf.get(re.id);
      if (slot?.kind === 'excluded') continue;

      const entries: Array<{
        exerciseId: string;
        setsCount: number;
        rotation?: WorkoutExercise['rotation'];
      }> = [];

      const primaryExId = slot?.exerciseId ?? re.exerciseId;
      if (primaryExId) {
        const primarySets = Math.max(1, slot?.sets ?? re.setsMin ?? 3);
        const primaryRot =
          rot &&
          slot &&
          (slot.kind === 'rotated' || slot.kind === 'combined') &&
          slot.originalExerciseId
            ? {
                planId: rot.planId,
                week: rot.week,
                kind: slot.kind,
                originalExerciseId: slot.originalExerciseId,
                plannedSets: slot.sets ?? primarySets,
                reason: slot.reason,
              }
            : undefined;
        entries.push({ exerciseId: primaryExId, setsCount: primarySets, rotation: primaryRot });
      }

      if (slot?.kind === 'combined' && slot.combinedWith?.exerciseId) {
        const secondSets = Math.max(1, slot.combinedWith.sets);
        entries.push({
          exerciseId: slot.combinedWith.exerciseId,
          setsCount: secondSets,
          rotation:
            rot && slot.originalExerciseId
              ? {
                  planId: rot.planId,
                  week: rot.week,
                  kind: 'combined',
                  originalExerciseId: slot.originalExerciseId,
                  plannedSets: secondSets,
                  reason: slot.reason,
                }
              : undefined,
        });
      }

      for (const entry of entries) {
        const exercise = await db.exercises.get(entry.exerciseId);
        if (!exercise) continue;
        const machineId = await this.getLastMachineId(exercise.id);

        const we = await upsertSynced<WorkoutExercise>(
          db.workoutExercises,
          'workoutExercises',
          'workout-exercises',
          {
            workoutId: workout.id,
            exerciseId: exercise.id,
            routineExerciseId: re.id,
            position: pos++,
            supersetGroup: re.supersetGroup,
            machineId,
            notes: re.notes,
          },
        );

        // Historial y pesos sugeridos siempre por ejercicio REAL (exercise.id), nunca heredados del original
        const prevSets = await this.getPreviousExerciseSets(exercise.id, workout.id, machineId);
        const sets: WorkoutSet[] = [];

        for (let s = 0; s < entry.setsCount; s++) {
          const prev = prevSets[s] ?? prevSets[prevSets.length - 1];
          const wVal = prev?.weightValue ?? null;
          const wUnit = prev?.weightUnit ?? unit;
          const wKg = wVal !== null ? toKg(wVal, wUnit) : null;
          const effKg = calculateEffectiveLoadKg({
            loadType: exercise.loadType,
            weightValue: wVal,
            weightUnit: wUnit,
            weightEntryMode: exercise.weightEntryMode,
            laterality: exercise.laterality,
            bodyweightKg,
          });

          const ws = await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
            workoutExerciseId: we.id,
            position: s,
            setType: 'normal',
            weightValue: wVal,
            weightUnit: wUnit,
            weightKg: wKg,
            weightEntryMode: exercise.weightEntryMode,
            loadType: exercise.loadType,
            machineLevel: prev?.machineLevel ?? null,
            bodyweightKg,
            assistKg: prev?.assistKg ?? null,
            addedKg: prev?.addedKg ?? null,
            effectiveLoadKg: effKg,
            reps: prev?.reps ?? re.repsMin ?? null,
            durationSeconds: re.durationMinSeconds ?? prev?.durationSeconds ?? null,
            distanceMeters: prev?.distanceMeters ?? null,
            rir: null,
            rpe: null,
            completed: false,
            verificationStatus: 'verified',
            source: 'user',
            notes: null,
          });
          sets.push(ws);
        }

        exercises.push({
          ...we,
          ...(entry.rotation ? { rotation: entry.rotation } : {}),
          sets,
        });
      }
    }

    return { workout, exercises };
  },

  async addExerciseToWorkout(
    workoutId: string,
    exerciseId: string,
    position: number,
  ): Promise<WorkoutExercise & { sets: WorkoutSet[] }> {
    const exercise = await db.exercises.get(exerciseId);
    const prefs = await profileRepo.getPreferences();
    const bodyweightKg = await profileRepo.getLatestWeightKg();
    const machineId = await this.getLastMachineId(exerciseId);
    const prevSets = await this.getPreviousExerciseSets(exerciseId, workoutId, machineId);

    const we = await upsertSynced<WorkoutExercise>(
      db.workoutExercises,
      'workoutExercises',
      'workout-exercises',
      {
        workoutId,
        exerciseId,
        routineExerciseId: null,
        position,
        supersetGroup: null,
        machineId,
        notes: null,
      },
    );

    const count = Math.max(3, prevSets.length || 3);
    const sets: WorkoutSet[] = [];
    for (let s = 0; s < count; s++) {
      const prev = prevSets[s];
      const wVal = prev?.weightValue ?? null;
      const wUnit = prev?.weightUnit ?? prefs.weightUnit;
      const loadType = exercise?.loadType ?? 'external';
      const entryMode = exercise?.weightEntryMode ?? 'total';
      const ws = await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
        workoutExerciseId: we.id,
        position: s,
        setType: 'normal',
        weightValue: wVal,
        weightUnit: wUnit,
        weightKg: wVal !== null ? toKg(wVal, wUnit) : null,
        weightEntryMode: entryMode,
        loadType,
        machineLevel: prev?.machineLevel ?? null,
        bodyweightKg,
        assistKg: prev?.assistKg ?? null,
        addedKg: prev?.addedKg ?? null,
        effectiveLoadKg: calculateEffectiveLoadKg({
          loadType,
          weightValue: wVal,
          weightUnit: wUnit,
          weightEntryMode: entryMode,
          laterality: exercise?.laterality,
          bodyweightKg,
        }),
        reps: prev?.reps ?? 10,
        durationSeconds: prev?.durationSeconds ?? null,
        distanceMeters: null,
        rir: null,
        rpe: null,
        completed: false,
        verificationStatus: 'verified',
        source: 'user',
        notes: null,
      });
      sets.push(ws);
    }

    return { ...we, sets };
  },

  async replaceWorkoutExercise(
    workoutExerciseId: string,
    newExerciseId: string,
    note?: string,
  ): Promise<WorkoutExercise | null> {
    const existing = await db.workoutExercises.get(workoutExerciseId);
    if (!existing) return null;
    const { rotation: _discardRot, ...cleanExisting } = existing as WorkoutExercise;
    const updated = await upsertSynced<WorkoutExercise>(
      db.workoutExercises,
      'workoutExercises',
      'workout-exercises',
      {
        ...cleanExisting,
        machineId: null,
        exerciseId: newExerciseId,
        notes: note ?? existing.notes,
      },
    );

    // Si aún no hay series completadas, actualizar pesos/unidad sugeridos con el historial propio del nuevo ejercicio
    const newEx = await db.exercises.get(newExerciseId);
    if (newEx) {
      const existingSets = (
        await db.workoutSets.where('workoutExerciseId').equals(workoutExerciseId).toArray()
      )
        .filter((s) => !s.deletedAt)
        .sort((a, b) => a.position - b.position);
      const anyCompleted = existingSets.some((s) => s.completed);
      if (!anyCompleted && existingSets.length > 0) {
        const [prefs, bodyweightKg, prevSets] = await Promise.all([
          profileRepo.getPreferences(),
          profileRepo.getLatestWeightKg(),
          this.getPreviousExerciseSets(newExerciseId, existing.workoutId),
        ]);
        for (let i = 0; i < existingSets.length; i++) {
          const cur = existingSets[i];
          const prev = prevSets[i] ?? prevSets[prevSets.length - 1];
          const wVal = prev?.weightValue ?? null;
          const wUnit = prev?.weightUnit ?? prefs.weightUnit;
          await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
            ...cur,
            weightValue: wVal,
            weightUnit: wUnit,
            weightKg: wVal !== null ? toKg(wVal, wUnit) : null,
            weightEntryMode: newEx.weightEntryMode,
            loadType: newEx.loadType,
            machineLevel: prev?.machineLevel ?? null,
            bodyweightKg,
            assistKg: prev?.assistKg ?? null,
            addedKg: prev?.addedKg ?? null,
            effectiveLoadKg: calculateEffectiveLoadKg({
              loadType: newEx.loadType,
              weightValue: wVal,
              weightUnit: wUnit,
              weightEntryMode: newEx.weightEntryMode,
              laterality: newEx.laterality,
              bodyweightKg,
            }),
            reps: prev?.reps ?? cur.reps,
          });
        }
      }
    }

    return updated;
  },

  async updateCoachEntry(id: string, patch: Pick<Partial<WorkoutExercise>, 'machineId' | 'discomfort'>) {
    await serial(id, async () => {
      const entry = await db.workoutExercises.get(id);
      if (!entry || entry.deletedAt) return;
      await upsertSynced<WorkoutExercise>(db.workoutExercises, 'workoutExercises', 'workout-exercises', { ...entry, ...patch });
    });
  },

  async updateWorkoutExerciseNotes(workoutExerciseId: string, notes: string): Promise<void> {
    await serial(workoutExerciseId, async () => {
      const existing = await db.workoutExercises.get(workoutExerciseId);
      if (!existing || existing.deletedAt) return;
      await upsertSynced<WorkoutExercise>(
        db.workoutExercises,
        'workoutExercises',
        'workout-exercises',
        { ...existing, notes },
      );
    });
  },

  async removeWorkoutExercise(workoutExerciseId: string): Promise<void> {
    await softDeleteSynced(
      db.workoutExercises,
      'workoutExercises',
      'workout-exercises',
      workoutExerciseId,
    );
  },

  /** Deshace la eliminación de un ejercicio de la sesión. */
  async restoreWorkoutExercise(workoutExerciseId: string): Promise<void> {
    const existing = await db.workoutExercises.get(workoutExerciseId);
    if (!existing?.deletedAt) return;
    await upsertSynced<WorkoutExercise>(db.workoutExercises, 'workoutExercises', 'workout-exercises', { ...existing, deletedAt: null });
  },

  async addSet(workoutExerciseId: string, copyFrom?: WorkoutSet): Promise<WorkoutSet> {
    const existingSets = (await db.workoutSets.where('workoutExerciseId').equals(workoutExerciseId).toArray())
      .filter((s) => !s.deletedAt);
    const prefs = await profileRepo.getPreferences();
    const exercise = await exerciseOf(workoutExerciseId);

    return upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
      workoutExerciseId,
      // Tras borrar series quedan huecos: contar cuántas hay la metería en medio
      position: Math.max(-1, ...existingSets.map((s) => s.position)) + 1,
      setType: copyFrom?.setType ?? 'normal',
      weightValue: copyFrom?.weightValue ?? null,
      weightUnit: copyFrom?.weightUnit ?? prefs.weightUnit,
      weightKg: copyFrom?.weightKg ?? null,
      weightEntryMode: copyFrom?.weightEntryMode ?? exercise?.weightEntryMode ?? 'total',
      loadType: copyFrom?.loadType ?? exercise?.loadType ?? 'external',
      machineLevel: copyFrom?.machineLevel ?? null,
      bodyweightKg: copyFrom?.bodyweightKg ?? null,
      assistKg: copyFrom?.assistKg ?? null,
      addedKg: copyFrom?.addedKg ?? null,
      effectiveLoadKg: copyFrom?.effectiveLoadKg ?? null,
      reps: copyFrom?.reps ?? null,
      durationSeconds: copyFrom?.durationSeconds ?? null,
      distanceMeters: copyFrom?.distanceMeters ?? null,
      rir: null,
      rpe: null,
      completed: false,
      verificationStatus: 'verified',
      source: 'user',
      notes: null,
    });
  },

  async updateSet(
    setId: string,
    patch: Partial<Omit<WorkoutSet, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>>,
  ): Promise<WorkoutSet | null> {
    return serial(setId, () => this.writeSet(setId, patch));
  },

  async writeSet(
    setId: string,
    patch: Partial<Omit<WorkoutSet, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>>,
  ): Promise<WorkoutSet | null> {
    const existing = await db.workoutSets.get(setId);
    if (!existing) return null;
    // Un guardado tardío no debe revivir una serie borrada
    if (existing.deletedAt && !('deletedAt' in patch)) return null;

    const nextUnit = patch.weightUnit ?? existing.weightUnit ?? 'kg';
    const nextValue = patch.weightValue !== undefined ? patch.weightValue : existing.weightValue;
    const nextLoadType = patch.loadType ?? existing.loadType;
    const nextEntryMode = patch.weightEntryMode ?? existing.weightEntryMode;
    const nextBw = patch.bodyweightKg !== undefined ? patch.bodyweightKg : existing.bodyweightKg;
    const nextAssist = patch.assistKg !== undefined ? patch.assistKg : existing.assistKg;
    const nextAdded = patch.addedKg !== undefined ? patch.addedKg : existing.addedKg;

    const nextWeightKg =
      patch.weightKg !== undefined
        ? patch.weightKg
        : nextValue !== null
          ? toKg(nextValue, nextUnit)
          : null;

    const nextEffective =
      patch.effectiveLoadKg !== undefined
        ? patch.effectiveLoadKg
        : calculateEffectiveLoadKg({
            loadType: nextLoadType,
            weightValue: nextValue,
            weightUnit: nextUnit,
            weightEntryMode: nextEntryMode,
            laterality: (await exerciseOf(existing.workoutExerciseId))?.laterality,
            bodyweightKg: nextBw,
            assistKg: nextAssist,
            addedKg: nextAdded,
          });

    return upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
      ...existing,
      ...patch,
      weightValue: nextValue,
      weightUnit: nextUnit,
      weightKg: nextWeightKg,
      effectiveLoadKg: nextEffective,
    });
  },

  async deleteSet(setId: string): Promise<void> {
    await serial(setId, () => softDeleteSynced(db.workoutSets, 'workoutSets', 'workout-sets', setId));
  },

  async pauseWorkout(workoutId: string): Promise<Workout | null> {
    const w = await db.workouts.get(workoutId);
    if (!w || w.status !== 'in_progress') return w ?? null;
    return upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      ...w,
      status: 'paused',
      pausedAt: nowIso(),
    });
  },

  async resumeWorkout(workoutId: string): Promise<Workout | null> {
    const w = await db.workouts.get(workoutId);
    if (!w || w.status !== 'paused') return w ?? null;
    const extraPaused = w.pausedAt
      ? Math.max(0, Math.floor((Date.now() - new Date(w.pausedAt).getTime()) / 1000))
      : 0;
    return upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      ...w,
      status: 'in_progress',
      pausedSeconds: w.pausedSeconds + extraPaused,
      pausedAt: null,
    });
  },

  async discardWorkout(workoutId: string): Promise<void> {
    const w = await db.workouts.get(workoutId);
    if (!w) return;
    await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      ...w,
      status: 'discarded',
      endedAt: nowIso(),
    });
  },

  /** Series programadas y sesión equivalente anterior con las que se compara el resumen (regla §8 del contrato). */
  async summaryContext(full: WorkoutFull): Promise<{ plannedSets: number | null; prevFull: WorkoutFull | null }> {
    const { workout } = full;
    let plannedSets: number | null = null;
    if (workout.routineDayId) {
      const routineExs = (await db.routineExercises.where('routineDayId').equals(workout.routineDayId).toArray())
        .filter((re) => !re.deletedAt && re.isActive);
      plannedSets = routineExs.reduce((acc, re) => acc + (re.setsMin ?? 0), 0) || null;
    }
    const prev = (await this.listFinishedWorkouts()).find(
      (w) =>
        w.id !== workout.id && w.startedAt < workout.startedAt &&
        ((workout.routineDayId && w.routineDayId === workout.routineDayId) ||
          w.title.toLowerCase() === workout.title.toLowerCase()),
    );
    return { plannedSets, prevFull: prev ? await this.getWorkoutFull(prev.id) : null };
  },

  /** Recalcula resumen y récords de un entrenamiento terminado cuyas series se corrigieron. */
  async recalculateFinishedWorkout(workoutId: string): Promise<Workout | null> {
    const full = await this.getWorkoutFull(workoutId);
    if (!full || full.workout.status !== 'finished' || !full.workout.endedAt) return null;
    const w = full.workout;
    const { plannedSets, prevFull } = await this.summaryContext(full);
    const sets = toSummarySets(full);
    const updated = await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      ...w,
      summary: summarizeWorkout({
        startedAt: w.startedAt,
        endedAt: w.endedAt!,
        pausedSeconds: w.pausedSeconds,
        sets,
        plannedSets,
        previous: prevFull ? { workoutId: prevFull.workout.id, sets: toSummarySets(prevFull) } : null,
        feelings: { energy: w.energy, fatigue: w.fatigue, difficulty: w.difficulty },
        warmupSeconds: w.warmupSeconds ?? null,
        cooldownSeconds: w.cooldownSeconds ?? null,
        newRecords: (w.summary?.newRecords ?? []).filter((r) =>
          bestRecords(sets).some((b) => b.exerciseId === r.exerciseId && b.recordType === r.recordType && b.value >= r.value)),
        notes: w.notes,
        discomfort: w.discomfort ?? false,
      }),
    });
    await this.rebuildRecords([...new Set(full.exercises.map((e) => e.exerciseId))]);
    return updated;
  },

  /** Borra un entrenamiento terminado y los récords que dependían de él. */
  async deleteFinishedWorkout(workoutId: string): Promise<void> {
    const full = await this.getWorkoutFull(workoutId);
    if (!full) return;
    await softDeleteSynced(db.workouts, 'workouts', 'workouts', workoutId);
    await this.rebuildRecords([...new Set(full.exercises.map((e) => e.exerciseId))]);
  },

  /** Vuelve a deducir los récords de estos ejercicios a partir del historial que queda. */
  async rebuildRecords(exerciseIds: string[]): Promise<void> {
    const finished = new Map((await this.listFinishedWorkouts()).map((w) => [w.id, w]));
    for (const exerciseId of exerciseIds) {
      const entries = (await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray())
        .filter((e) => !e.deletedAt && finished.has(e.workoutId));
      const sets: SummarySet[] = [];
      const workoutOfSet = new Map<string, Workout>();
      for (const entry of entries) {
        const workout = finished.get(entry.workoutId)!;
        const own = (await db.workoutSets.where('workoutExerciseId').equals(entry.id).toArray()).filter((s) => !s.deletedAt);
        own.forEach((s) => workoutOfSet.set(s.id, workout));
        sets.push(...toSummarySets({ workout, exercises: [{ ...entry, sets: own }] }));
      }
      const best = new Map(bestRecords(sets).map((c) => [c.recordType as string, c]));
      const kept = new Set<string>();
      for (const r of (await db.personalRecords.where('exerciseId').equals(exerciseId).toArray()).filter((x) => !x.deletedAt)) {
        const cand = best.get(r.recordType);
        if (!cand || kept.has(r.recordType)) {
          await softDeleteSynced(db.personalRecords, 'personalRecords', 'personal-records', r.id);
          continue;
        }
        kept.add(r.recordType);
        if (Math.abs(cand.value - r.value) < 0.01) continue;
        const w = workoutOfSet.get(cand.setId)!;
        await upsertSynced<PersonalRecord>(db.personalRecords, 'personalRecords', 'personal-records', {
          ...r, value: cand.value, workoutSetId: cand.setId, achievedAt: w.endedAt ?? w.startedAt,
        });
      }
    }
  },

  /**
   * Finaliza entrenamiento usando las reglas canónicas de @shared/logic/summary.ts (rulesVersion: 2).
   * Calcula series efectivas, récords verificados (1RM Epley 1–12 reps) y comparación contra sesión equivalente.
   * Nunca inventa resultados ni muestra récords falsos.
   */
  async finishWorkout(
    workoutId: string,
    feelings: {
      energy: number | null;
      fatigue: number | null;
      difficulty: number | null;
      notes: string | null;
      warmupSeconds?: number | null;
      cooldownSeconds?: number | null;
      discomfort?: boolean;
      discomfortNotes?: string | null;
    },
  ): Promise<{ workout: Workout; summary: WorkoutSummary } | null> {
    await pendingWrites();
    const full = await this.getWorkoutFull(workoutId);
    if (!full) return null;
    if (full.workout.status === 'finished' && full.workout.summary) {
      return { workout: full.workout, summary: full.workout.summary };
    }

    const endedAt = nowIso();
    const extraPaused = full.workout.pausedAt
      ? Math.max(0, Math.floor((Date.now() - new Date(full.workout.pausedAt).getTime()) / 1000))
      : 0;
    const totalPaused = full.workout.pausedSeconds + extraPaused;

    const summarySets = toSummarySets(full);

    // Evaluar récords personales reales con la misma función canónica del backend
    const existingRecords = (await db.personalRecords.toArray()).filter((r) => !r.deletedAt);
    const candidates = bestRecords(summarySets);
    const newRecords: WorkoutSummary['newRecords'] = [];

    for (const cand of candidates) {
      const best = existingRecords
        .filter((r) => r.exerciseId === cand.exerciseId && r.recordType === cand.recordType)
        .sort((a, b) => b.value - a.value)[0];
      const prevBest = best?.value ?? null;

      if (prevBest !== null && cand.value > prevBest + 0.01) {
        newRecords.push({
          exerciseId: cand.exerciseId,
          recordType: cand.recordType,
          value: cand.value,
          previous: Number(prevBest.toFixed(2)),
        });
      }

      if (prevBest === null || cand.value > prevBest + 0.01) {
        const createdPr = await upsertSynced<PersonalRecord>(
          db.personalRecords,
          'personalRecords',
          'personal-records',
          {
            // Hay un solo récord por ejercicio y tipo: superarlo actualiza el que ya existe
            id: best?.id,
            exerciseId: cand.exerciseId,
            recordType: cand.recordType,
            value: cand.value,
            workoutSetId: cand.setId,
            achievedAt: endedAt,
          },
        );
        existingRecords.push(createdPr);
      }
    }

    const { plannedSets, prevFull } = await this.summaryContext(full);

    const warmupSeconds = feelings.warmupSeconds ?? full.workout.warmupSeconds ?? null;
    const cooldownSeconds = feelings.cooldownSeconds ?? full.workout.cooldownSeconds ?? null;
    const discomfort = feelings.discomfort ?? full.workout.discomfort ?? false;

    const summary = summarizeWorkout({
      startedAt: full.workout.startedAt,
      endedAt,
      pausedSeconds: totalPaused,
      sets: summarySets,
      plannedSets,
      previous: prevFull ? { workoutId: prevFull.workout.id, sets: toSummarySets(prevFull) } : null,
      feelings: {
        energy: feelings.energy,
        fatigue: feelings.fatigue,
        difficulty: feelings.difficulty,
      },
      warmupSeconds,
      cooldownSeconds,
      newRecords,
      notes: feelings.notes,
      discomfort,
    });

    const updated = await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      ...full.workout,
      status: 'finished',
      endedAt,
      pausedSeconds: totalPaused,
      pausedAt: null,
      energy: feelings.energy,
      fatigue: feelings.fatigue,
      difficulty: feelings.difficulty,
      notes: feelings.notes,
      warmupSeconds,
      cooldownSeconds,
      discomfort,
      discomfortNotes: feelings.discomfortNotes ?? full.workout.discomfortNotes ?? null,
      summary,
    });

    return { workout: updated, summary };
  },

  /**
   * Genera e inserta series de aproximación usando @shared/logic/approach.ts (setType:'warmup', warmupKind:'approach').
   */
  async addApproachSets(
    workoutExerciseId: string,
    exerciseId: string,
    workingWeightValue: number,
    workingWeightUnit: WeightUnit,
    loadType: WorkoutSet['loadType'],
    weightEntryMode: WorkoutSet['weightEntryMode'],
    muscleAlreadyWarm = false,
  ): Promise<WorkoutSet[]> {
    const prefs = await profileRepo.getPreferences();
    const result = generateApproachSets({
      exerciseId,
      workingValue: workingWeightValue,
      unit: workingWeightUnit,
      loadType,
      prefs: prefs.warmup?.approach ?? DEFAULT_APPROACH_PREFERENCES,
      muscleAlreadyWarm,
    });

    if (result.sets.length === 0) return [];
    const existing = (await db.workoutSets.where('workoutExerciseId').equals(workoutExerciseId).toArray())
      .filter((s) => !s.deletedAt)
      .sort((a, b) => a.position - b.position);

    const created: WorkoutSet[] = [];
    for (let i = 0; i < result.sets.length; i++) {
      const ap = result.sets[i];
      const ws = await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
        workoutExerciseId,
        position: -(result.sets.length - i),
        setType: 'warmup',
        warmupKind: 'approach',
        weightValue: ap.weightValue,
        weightUnit: ap.weightUnit,
        weightKg: ap.weightKg,
        weightEntryMode,
        loadType,
        machineLevel: null,
        bodyweightKg: null,
        assistKg: null,
        addedKg: null,
        effectiveLoadKg: ap.weightKg,
        reps: ap.reps,
        durationSeconds: null,
        distanceMeters: null,
        rir: null,
        rpe: null,
        completed: false,
        verificationStatus: 'verified',
        source: 'calculated',
        notes: `Aproximación ${ap.percentOfWorking}%`,
      });
      created.push(ws);
    }

    // Normalizar posiciones consecutivas (aproximaciones primero, luego series efectivas)
    const reordered = [...created, ...existing];
    for (let pos = 0; pos < reordered.length; pos++) {
      const row = reordered[pos];
      if (row.position !== pos) {
        await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
          ...row,
          position: pos,
        });
      }
    }
    return created;
  },

  /**
   * Calcula sugerencia de progresión explicable local (@shared/logic/progression.ts).
   * Nunca se aplica automáticamente (requiresAcceptance: true).
   */
  async getCoachInput(
    exerciseId: string,
    opts: {
      routineExerciseId?: string | null;
      machineId?: string | null;
      loadType: string;
      setsTarget: number | null;
      repsMin: number | null;
      repsMax: number | null;
      rirTarget: number | null;
      intensityClass?: 'normal' | 'light';
      entryMode?: WorkoutSet['weightEntryMode'];
      through?: string;
    },
  ): Promise<CoachSessionInput> {
    const [prefs, finished, phases, allWe, days, machine] = await Promise.all([
      profileRepo.getPreferences(),
      this.listFinishedWorkouts(),
      profileRepo.listPhases(),
      db.workoutExercises.where('exerciseId').equals(exerciseId).toArray(),
      db.routineDays.toArray(),
      opts.machineId ? db.machines.get(opts.machineId) : undefined,
    ]);
    const allSets = await db.workoutSets.where('workoutExerciseId').anyOf(allWe.map(e => e.id)).toArray();
    const scale = machine?.weightScaleId && !machine.deletedAt ? await db.weightScales.get(machine.weightScaleId) : null;
    const wMap = new Map(finished.map((w) => [w.id, w]));
    const setsByWe = new Map<string, WorkoutSet[]>();
    for (const s of allSets) {
      if (s.deletedAt) continue;
      const list = setsByWe.get(s.workoutExerciseId) ?? [];
      list.push(s);
      setsByWe.set(s.workoutExerciseId, list);
    }

    const history: ProgressionSession[] = [];
    for (const we of allWe) {
      if (we.deletedAt) continue;
      const w = wMap.get(we.workoutId);
      if (!w) continue;
      if (opts.through && Date.parse(w.startedAt) > Date.parse(opts.through)) continue;
      const sets = (setsByWe.get(we.id) ?? []).filter(s =>
        !opts.entryMode || (s.weightEntryMode === opts.entryMode && sameLoad(s.loadType, opts.loadType)));
      const day = days.find(d => d.id === w.routineDayId);
      history.push({
        workoutId: w.id,
        startedAt: w.startedAt,
        machineId: we.machineId,
        intensityClass: (day ? day.intensity === 'light' : /liger[oa]/i.test(w.title)) ? 'light' : 'normal',
        discomfort: Boolean(w.discomfort || we.discomfort),
        fatigue: w.fatigue,
        sets: sets.sort((a,b) => a.position - b.position).map((s) => ({
          id: s.id,
          setType: s.setType,
          warmupKind: s.warmupKind ?? null,
          weightValue: s.weightValue,
          weightUnit: s.weightUnit,
          weightKg: s.weightKg,
          reps: s.reps,
          rir: s.rir,
          rpe: s.rpe,
          completed: s.completed,
          verificationStatus: s.verificationStatus,
        })),
      });
    }

    const today = nowIso().slice(0, 10);
    const activePhase = phases.find((p) => p.startDate <= today && (!p.endDate || p.endDate >= today));

    return {
      exerciseId,
      routineExerciseId: opts.routineExerciseId ?? null,
      machineId: opts.machineId ?? null,
      intensityClass: opts.intensityClass ?? 'normal',
      loadType: opts.loadType,
      target: {
        sets: opts.setsTarget,
        repsMin: opts.repsMin,
        repsMax: opts.repsMax,
        rirTarget: opts.rirTarget,
      },
      history,
      scale: scale && !scale.deletedAt && scale.unit !== 'level' && scale.values.length
        ? { unit: scale.unit, values: scale.values.filter(v => Number.isFinite(v) && v > 0) } : null,
      phaseType: activePhase?.type ?? null,
      currentFatigue: null,
      prefs: prefs.progression ?? DEFAULT_PROGRESSION_PREFERENCES,
    };
  },

  async saveProgressionDecision(input: {
    exerciseId: string;
    routineExerciseId: string | null;
    machineId: string | null;
    outcome: ProgressionSuggestion['outcome'];
    decision: ProgressionDecision['decision'];
    suggestedWeightValue: number | null;
    suggestedWeightUnit: WeightUnit | null;
    suggestedRepsTarget: number | null;
    appliedWorkoutId: string | null;
  }): Promise<ProgressionDecision> {
    return upsertSynced<ProgressionDecision>(
      db.progressionDecisions,
      'progressionDecisions',
      'progression-decisions',
      {
        ...input,
        decidedAt: nowIso(),
        notes: null,
      },
    );
  },

  async rateExercise(
    exerciseId: string,
    rating: ExerciseRatingValue,
    workoutId: string | null = null,
  ): Promise<ExerciseRating> {
    return upsertSynced<ExerciseRating>(db.exerciseRatings, 'exerciseRatings', 'exercise-ratings', {
      exerciseId,
      rating,
      workoutId,
      ratedAt: nowIso(),
      notes: null,
    });
  },

  async listRecentRecords(limit = 10): Promise<PersonalRecord[]> {
    const all = await db.personalRecords.orderBy('achievedAt').reverse().toArray();
    return all.filter((r) => !r.deletedAt).slice(0, limit);
  },

  async getExerciseHistory(exerciseId: string): Promise<
    Array<{
      workoutId: string;
      workoutTitle: string;
      date: string;
      maxWeightKg: number;
      est1rmKg: number;
      volumeKg: number;
      totalReps: number;
      sets: WorkoutSet[];
    }>
  > {
    const workouts = await this.listFinishedWorkouts();
    const workoutMap = new Map(workouts.map((w) => [w.id, w]));
    const wes = (await db.workoutExercises.where('exerciseId').equals(exerciseId).toArray()).filter(
      (we) => !we.deletedAt && workoutMap.has(we.workoutId),
    );

    const rows = await Promise.all(
      wes.map(async (we) => {
        const w = workoutMap.get(we.workoutId)!;
        const sets = (await db.workoutSets.where('workoutExerciseId').equals(we.id).toArray())
          .filter((s) => !s.deletedAt && s.completed)
          .sort((a, b) => a.position - b.position);

        let maxWeightKg = 0;
        let est1rmKg = 0;
        let volumeKg = 0;
        let totalReps = 0;

        for (const s of sets) {
          const reps = s.reps ?? 0;
          totalReps += reps;
          if (s.effectiveLoadKg && s.effectiveLoadKg > 0 && s.verificationStatus === 'verified') {
            if (s.effectiveLoadKg > maxWeightKg) maxWeightKg = s.effectiveLoadKg;
            const e1 = estimate1RM(s.effectiveLoadKg, reps);
            if (e1 > est1rmKg) est1rmKg = e1;
            if (s.setType !== 'warmup') volumeKg += s.effectiveLoadKg * reps;
          }
        }

        return {
          workoutId: w.id,
          workoutTitle: w.title,
          date: w.startedAt,
          maxWeightKg: Number(maxWeightKg.toFixed(2)),
          est1rmKg: Number(est1rmKg.toFixed(2)),
          volumeKg: Number(volumeKg.toFixed(2)),
          totalReps,
          sets,
        };
      }),
    );

    return rows.sort((a, b) => a.date.localeCompare(b.date));
  },
};
