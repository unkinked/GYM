import type {
  Equipment,
  Exercise,
  ExerciseClassification,
  ExercisePreference,
  ExerciseSubstitution,
  Muscle,
} from '@/types/api';
import type { LocalExerciseNote } from '@/types/app';
import { db } from '@/persistence/db';
import { normalizeText } from '@/utils/dates';
import { generateUUID, nowIso } from '@/utils/uuid';
import { upsertSynced } from './baseRepo';

export const catalogRepo = {
  async listMuscles(): Promise<Muscle[]> {
    return (await db.muscles.toArray()).filter((m) => !m.deletedAt);
  },

  async listEquipment(): Promise<Equipment[]> {
    return (await db.equipment.toArray()).filter((e) => !e.deletedAt);
  },

  async listExercises(): Promise<Exercise[]> {
    const all = await db.exercises.toArray();
    return all.filter((e) => !e.deletedAt).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  async getExercise(id: string): Promise<Exercise | undefined> {
    return db.exercises.get(id);
  },

  async searchExercises(params: {
    query?: string;
    /** Ejercicios de cualquiera de estos músculos; vacío = todos. */
    muscleIds?: string[];
    equipmentId?: string | null;
    onlyFavorites?: boolean;
    onlyCustom?: boolean;
    onlyExcluded?: boolean;
  }): Promise<Exercise[]> {
    const [exercises, prefs] = await Promise.all([
      this.listExercises(),
      this.listPreferences(),
    ]);
    const prefMap = new Map(prefs.map((p) => [p.exerciseId, p.classification]));
    const q = params.query ? normalizeText(params.query) : '';

    return exercises.filter((ex) => {
      const cls = prefMap.get(ex.id) ?? 'rotating';
      if (params.onlyExcluded && cls !== 'excluded') return false;
      if (params.onlyFavorites && cls !== 'favorite') return false;
      if (params.onlyCustom && !ex.isCustom) return false;
      if (params.muscleIds?.length && !(ex.primaryMuscleId && params.muscleIds.includes(ex.primaryMuscleId))) return false;
      if (params.equipmentId && ex.equipmentId !== params.equipmentId) return false;
      if (q) {
        const inName = normalizeText(ex.name).includes(q);
        const inAlias = ex.aliases.some((a) => normalizeText(a).includes(q));
        if (!inName && !inAlias) return false;
      }
      return true;
    });
  },

  async createCustomExercise(input: {
    name: string;
    primaryMuscleId: string | null;
    equipmentId: string | null;
    loadType: Exercise['loadType'];
    weightEntryMode: Exercise['weightEntryMode'];
    laterality?: Exercise['laterality'];
    trackingMode?: Exercise['trackingMode'];
    notes?: string;
  }): Promise<Exercise> {
    return upsertSynced<Exercise>(db.exercises, 'exercises', 'exercises', {
      name: input.name.trim(),
      aliases: [],
      illustrationUrl: null,
      primaryMuscleId: input.primaryMuscleId,
      equipmentId: input.equipmentId,
      loadType: input.loadType,
      laterality: input.laterality ?? 'bilateral',
      weightEntryMode: input.weightEntryMode,
      trackingMode: input.trackingMode ?? 'weight_reps',
      movementPattern: null,
      instructions: {
        preparation: input.notes ? [input.notes] : ['Ajusta la posición inicial con control.'],
        execution: ['Realiza el recorrido completo manteniendo técnica limpia.'],
        breathing: ['Inhala en la fase excéntrica, exhala en el esfuerzo.'],
        commonMistakes: ['Evita usar impulso excesivo.'],
        safety: ['Detén el ejercicio ante dolor articular agudo.'],
      },
      contentStatus: 'user',
      source: 'user',
      externalId: null,
      isCustom: true,
    });
  },

  async listPreferences(): Promise<ExercisePreference[]> {
    return (await db.exercisePreferences.toArray()).filter((p) => !p.deletedAt);
  },

  async getClassification(exerciseId: string): Promise<ExerciseClassification> {
    const found = await db.exercisePreferences.where('exerciseId').equals(exerciseId).first();
    return found && !found.deletedAt ? found.classification : 'rotating';
  },

  async setClassification(
    exerciseId: string,
    classification: ExerciseClassification,
    reason?: string | null,
  ): Promise<ExercisePreference> {
    const existing = await db.exercisePreferences.where('exerciseId').equals(exerciseId).first();
    return upsertSynced<ExercisePreference>(
      db.exercisePreferences,
      'exercisePreferences',
      'exercise-preferences',
      {
        id: existing?.id ?? generateUUID(),
        exerciseId,
        classification,
        reason: reason ?? existing?.reason ?? null,
      },
    );
  },

  async listSubstitutions(exerciseId: string): Promise<ExerciseSubstitution[]> {
    const all = await db.exerciseSubstitutions.where('exerciseId').equals(exerciseId).toArray();
    return all.filter((s) => !s.deletedAt);
  },

  async getNote(exerciseId: string): Promise<LocalExerciseNote | null> {
    const found = await db.localExerciseNotes.where('exerciseId').equals(exerciseId).first();
    return found ?? null;
  },

  async saveNote(exerciseId: string, personalNote: string, machineSetup: string): Promise<LocalExerciseNote> {
    const existing = await this.getNote(exerciseId);
    const note: LocalExerciseNote = {
      id: existing?.id ?? generateUUID(),
      exerciseId,
      personalNote,
      machineSetup,
      updatedAt: nowIso(),
    };
    await db.localExerciseNotes.put(note);
    return note;
  },

  async getRecentExerciseIds(limit = 12): Promise<string[]> {
    const recentWe = await db.workoutExercises.reverse().limit(60).toArray();
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const we of recentWe) {
      if (!we.deletedAt && !seen.has(we.exerciseId)) {
        seen.add(we.exerciseId);
        ids.push(we.exerciseId);
        if (ids.length >= limit) break;
      }
    }
    return ids;
  },
};
