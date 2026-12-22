import type {
  BodyMeasurement,
  Exercise,
  ImportIssue,
  Workout,
  WorkoutExercise,
  WorkoutSet,
} from '@/types/api';
import { summarizeWorkout } from '@shared/logic/summary';
import { db } from '@/persistence/db';
import { computeSha256Hex } from '@/services/mediaService';
import { storageService } from '@/services/storageService';
import type { HevyMeasurement, HevySession, HevySet, LocalHevyAnalysis } from '@/utils/csv';
import { calculateEffectiveLoadKg, toKg } from '@/utils/weights';
import { softDeleteSynced, upsertSynced } from './baseRepo';
import { catalogRepo } from './catalogRepo';
import { profileRepo } from './profileRepo';
import { workoutRepo } from './workoutRepo';

export interface HevyImportResult {
  workouts: string[];
  measurements: string[];
  skippedWorkouts: number;
  skippedMeasurements: number;
}

const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / 60000);
const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** UUID estable a partir de un texto: reimportar el mismo entrenamiento genera el mismo identificador. */
async function stableUuid(key: string): Promise<string> {
  const h = await computeSha256Hex(new TextEncoder().encode(key).slice().buffer);
  if (!h) return crypto.randomUUID();
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * ¿El entrenamiento guardado corresponde a esta sesión del CSV? Misma hora de inicio y mismo título,
 * o misma hora si ya vino de Hevy (allí se puede cambiar el título). Vale para importaciones
 * anteriores con identificador aleatorio y para las hechas en el PC.
 */
const isSameWorkout = (w: Workout, s: HevySession) =>
  minuteOf(w.startedAt) === minuteOf(s.startedAt) &&
  (sameTitle(w.title, s.title) || w.source === 'hevy_import');

export const hevyImportRepo = {
  /** Separa lo nuevo de lo que ya está guardado y de lo que se eliminó antes en la app. */
  async classify(sessions: HevySession[]): Promise<{
    fresh: HevySession[];
    existing: HevySession[];
    deleted: HevySession[];
  }> {
    const saved = (await db.workouts.toArray()).filter((w) => w.status !== 'discarded');
    const claimed = new Set<string>();
    // Primero las que coinciden también en el título, para no asociar dos sesiones de la misma hora al revés
    const liveMatch = new Map<HevySession, Workout>();
    for (const exact of [true, false]) {
      for (const s of sessions) {
        if (liveMatch.has(s)) continue;
        const live = saved.find(
          (w) => !w.deletedAt && !claimed.has(w.id) && isSameWorkout(w, s) && (!exact || sameTitle(w.title, s.title)),
        );
        if (live) {
          claimed.add(live.id);
          liveMatch.set(s, live);
        }
      }
    }
    const result = { fresh: [] as HevySession[], existing: [] as HevySession[], deleted: [] as HevySession[] };
    for (const s of sessions) {
      const deleted = saved.some((w) => w.deletedAt && isSameWorkout(w, s));
      result[liveMatch.has(s) ? 'existing' : deleted ? 'deleted' : 'fresh'].push(s);
    }
    return result;
  },

  /**
   * Importa en el dispositivo. Las series heredan el tipo de carga y la forma de anotar el peso
   * del ejercicio elegido, para que cuenten como "anterior" al entrenar.
   */
  async commit(
    analysis: LocalHevyAnalysis,
    options: {
      /** Ejercicio de Hevy → ejercicio de la app; null o ausente = crear uno nuevo. */
      mapping: Record<string, string | null>;
      resolutions: Record<string, ImportIssue['resolution']>;
      includeDeleted?: boolean;
    },
  ): Promise<HevyImportResult> {
    const { fresh, existing, deleted } = await this.classify(analysis.sessions);
    const sessions = options.includeDeleted ? [...fresh, ...deleted] : fresh;
    const result: HevyImportResult = {
      workouts: [],
      measurements: [],
      skippedWorkouts: existing.length + (options.includeDeleted ? 0 : deleted.length),
      skippedMeasurements: 0,
    };

    // Mediciones primero: el peso corporal permite calcular cargas asistidas
    await this.importMeasurements(analysis.measurements, result);
    const bodyweightKg = await profileRepo.getLatestWeightKg();

    const exercises = new Map((await catalogRepo.listExercises()).map((e) => [e.id, e]));
    const resolved = new Map<string, Exercise>();
    const exerciseFor = async (hevyName: string): Promise<Exercise> => {
      const known = resolved.get(hevyName) ?? exercises.get(options.mapping[hevyName] ?? '');
      const exercise =
        known ??
        (await catalogRepo.createCustomExercise({
          name: hevyName,
          primaryMuscleId: null,
          equipmentId: null,
          loadType: 'external',
          weightEntryMode: 'total',
        }));
      resolved.set(hevyName, exercise);
      return exercise;
    };

    const owner = (await storageService.getAuthTokens())?.userId ?? '';
    for (const session of sessions) {
      const sets = session.sets.filter(
        (s) =>
          options.resolutions[`unit-${s.row}`] !== 'reject' &&
          options.resolutions[`outlier-${s.row}`] !== 'reject',
      );
      if (!sets.length) continue;

      // Un entrenamiento borrado conserva su identificador: el siguiente intento usa otro
      let workoutId = '';
      for (let attempt = 0; !workoutId; attempt++) {
        const id = await stableUuid(
          `hevy-workout:${owner}:${session.title}|${minuteOf(session.startedAt)}|${attempt}`,
        );
        if (!(await db.workouts.get(id))) workoutId = id;
      }

      const blocks = new Map<string, HevySet[]>();
      for (const s of sets) {
        const key = `${s.exerciseName}|${s.supersetId ?? ''}`;
        blocks.set(key, [...(blocks.get(key) ?? []), s]);
      }

      const saved: Array<{ exerciseId: string; set: WorkoutSet }> = [];
      let position = 0;
      for (const [blockKey, blockSets] of blocks) {
        const exercise = await exerciseFor(blockSets[0].exerciseName);
        const entry = await upsertSynced<WorkoutExercise>(
          db.workoutExercises,
          'workoutExercises',
          'workout-exercises',
          {
            id: await stableUuid(`hevy-we:${workoutId}:${blockKey}`),
            workoutId,
            exerciseId: exercise.id,
            routineExerciseId: null,
            position: position++,
            supersetGroup: blockSets[0].supersetId,
            machineId: null,
            notes: blockSets[0].exerciseNotes,
          },
        );
        for (let i = 0; i < blockSets.length; i++) {
          const set = await upsertSynced<WorkoutSet>(db.workoutSets, 'workoutSets', 'workout-sets', {
            id: await stableUuid(`hevy-set:${workoutId}:${blockKey}:${i}`),
            workoutExerciseId: entry.id,
            position: i,
            ...setFields(blockSets[i], exercise, bodyweightKg, options.resolutions),
          });
          saved.push({ exerciseId: exercise.id, set });
        }
      }

      // El entrenamiento se guarda al final: si algo se corta, repetir la importación lo completa
      await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
        id: workoutId,
        routineDayId: null,
        title: session.title,
        status: 'finished',
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        pausedSeconds: 0,
        pausedAt: null,
        energy: null,
        fatigue: null,
        difficulty: null,
        notes: session.description,
        source: 'hevy_import',
        importId: analysis.preview.id,
        summary: summarizeWorkout({
          startedAt: session.startedAt,
          endedAt: session.endedAt,
          pausedSeconds: 0,
          sets: saved.map(({ exerciseId, set }) => ({ ...set, exerciseId })),
          plannedSets: null,
          previous: null,
          feelings: { energy: null, fatigue: null, difficulty: null },
          notes: session.description,
        }),
      });
      result.workouts.push(workoutId);
    }
    return result;
  },

  async importMeasurements(measurements: HevyMeasurement[], result: HevyImportResult): Promise<void> {
    const saved = new Set((await profileRepo.listMeasurements()).map((m) => minuteOf(m.measuredAt)));
    for (const m of measurements) {
      if (saved.has(minuteOf(m.measuredAt))) {
        result.skippedMeasurements += 1;
        continue;
      }
      saved.add(minuteOf(m.measuredAt));
      const created: BodyMeasurement = await profileRepo.addMeasurement({
        ...m.values,
        measuredAt: m.measuredAt,
        source: 'hevy_import',
        notes: 'Importado desde Hevy CSV',
      });
      result.measurements.push(created.id);
    }
  },

  /** Deshace una importación local; cada borrado queda en la cola de sincronización. */
  async undo(imported: Pick<HevyImportResult, 'workouts' | 'measurements'>): Promise<void> {
    const touched = new Set<string>();
    for (const workoutId of imported.workouts) {
      const entries = await db.workoutExercises.where('workoutId').equals(workoutId).toArray();
      for (const entry of entries.filter((e) => !e.deletedAt)) {
        touched.add(entry.exerciseId);
        const sets = await db.workoutSets.where('workoutExerciseId').equals(entry.id).toArray();
        for (const s of sets.filter((x) => !x.deletedAt)) {
          await softDeleteSynced(db.workoutSets, 'workoutSets', 'workout-sets', s.id);
        }
        await softDeleteSynced(db.workoutExercises, 'workoutExercises', 'workout-exercises', entry.id);
      }
      await softDeleteSynced(db.workouts, 'workouts', 'workouts', workoutId);
    }
    for (const id of imported.measurements) await profileRepo.deleteMeasurement(id);
    await workoutRepo.rebuildRecords([...touched]);
  },
};

function setFields(
  s: HevySet,
  exercise: Exercise,
  bodyweightKg: number | null,
  resolutions: Record<string, ImportIssue['resolution']>,
) {
  const unitAnswer = resolutions[`unit-${s.row}`];
  const outlierAnswer = resolutions[`outlier-${s.row}`];
  const unit = unitAnswer === 'as_lb' ? ('lb' as const) : ('kg' as const);
  const weightKg = s.weight !== null ? toKg(s.weight, unit) : null;
  const usesBodyweight = ['bodyweight', 'bodyweight_plus', 'assisted'].includes(exercise.loadType);
  const load = {
    loadType: exercise.loadType,
    weightEntryMode: exercise.weightEntryMode,
    bodyweightKg: usesBodyweight ? bodyweightKg : null,
    assistKg: exercise.loadType === 'assisted' ? weightKg : null,
    addedKg: exercise.loadType === 'bodyweight_plus' ? weightKg : null,
  };
  return {
    ...load,
    setType: s.setType,
    weightValue: s.weight,
    weightUnit: unit,
    weightKg,
    machineLevel: null,
    effectiveLoadKg: calculateEffectiveLoadKg({
      ...load,
      weightValue: s.weight,
      weightUnit: unit,
      laterality: exercise.laterality,
    }),
    reps: s.reps,
    durationSeconds: s.durationSeconds,
    distanceMeters: s.distanceKm !== null ? s.distanceKm * 1000 : null,
    rir: null,
    rpe: s.rpe,
    completed: true,
    // Lo que quedó sin revisar se conserva, pero no cuenta para récords ni volumen
    verificationStatus:
      outlierAnswer === 'pending'
        ? ('suspect' as const)
        : unitAnswer === 'pending'
          ? ('unverified' as const)
          : ('verified' as const),
    source: 'hevy_import' as const,
    notes: null,
  };
}
