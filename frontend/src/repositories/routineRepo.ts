import type { DayIntensity, Routine, RoutineDay, RoutineExercise } from '@/types/api';
import { db } from '@/persistence/db';
import { installPersonalRoutineTemplate } from '@/persistence/seedData';
import { generateUUID, nowIso } from '@/utils/uuid';
import { softDeleteSynced, upsertSynced } from './baseRepo';

export interface RoutineFull {
  routine: Routine;
  days: Array<RoutineDay & { exercises: RoutineExercise[] }>;
}

/** Momento en que se eligió la rutina como "en uso" (en settings, que se sincroniza). */
const inUseSince = (r: Routine): string => String(r.settings?.inUseSince ?? '');

export const routineRepo = {
  /** La primera es la rutina en uso: la última elegida o, si nunca se eligió, la más antigua. */
  async listRoutines(): Promise<Routine[]> {
    const all = await db.routines.toArray();
    return all
      .filter((r) => !r.deletedAt && !r.archivedAt)
      .sort(
        (a, b) =>
          inUseSince(b).localeCompare(inUseSince(a)) || a.createdAt.localeCompare(b.createdAt),
      );
  },

  /** Home, Entrenar, mapa muscular y rotación usan la rutina elegida aquí. */
  async setRoutineInUse(id: string): Promise<Routine | null> {
    const existing = await db.routines.get(id);
    if (!existing || existing.deletedAt) return null;
    return upsertSynced<Routine>(db.routines, 'routines', 'routines', {
      ...existing,
      settings: { ...existing.settings, inUseSince: nowIso() },
    });
  },

  async getRoutineFull(routineId: string): Promise<RoutineFull | null> {
    const routine = await db.routines.get(routineId);
    if (!routine || routine.deletedAt) return null;

    const days = (await db.routineDays.where('routineId').equals(routineId).toArray())
      .filter((d) => !d.deletedAt)
      .sort((a, b) => a.position - b.position);

    const daysWithEx = await Promise.all(
      days.map(async (day) => {
        const exs = (await db.routineExercises.where('routineDayId').equals(day.id).toArray())
          .filter((e) => !e.deletedAt)
          .sort((a, b) => a.position - b.position);
        return { ...day, exercises: exs };
      }),
    );

    return { routine, days: daysWithEx };
  },

  async getDayForWeekday(weekday: number): Promise<{
    routine: Routine;
    day: RoutineDay;
    exercises: RoutineExercise[];
  } | null> {
    const routines = await this.listRoutines();
    if (!routines.length) return null;
    const primary = routines[0];
    const full = await this.getRoutineFull(primary.id);
    if (!full) return null;
    const day = full.days.find((d) => d.weekday === weekday) ?? full.days[0];
    if (!day) return null;
    return { routine: full.routine, day, exercises: day.exercises };
  },

  async installPersonalTemplate(): Promise<Routine> {
    return installPersonalRoutineTemplate();
  },

  async createRoutine(input: { name: string; description?: string | null }): Promise<RoutineFull> {
    const routine = await upsertSynced<Routine>(db.routines, 'routines', 'routines', {
      name: input.name.trim() || 'Nueva rutina',
      description: input.description ?? null,
      isTemplate: false,
      source: 'user',
      templateKey: null,
      settings: {},
      archivedAt: null,
    });

    const day = await upsertSynced<RoutineDay>(db.routineDays, 'routineDays', 'routine-days', {
      routineId: routine.id,
      weekday: 1,
      name: 'Día 1',
      position: 0,
      intensity: 'normal',
      notes: null,
    });

    return { routine, days: [{ ...day, exercises: [] }] };
  },

  async updateRoutine(id: string, partial: { name?: string; description?: string | null }): Promise<Routine | null> {
    const existing = await db.routines.get(id);
    if (!existing) return null;
    return upsertSynced<Routine>(db.routines, 'routines', 'routines', {
      ...existing,
      ...partial,
    });
  },

  async duplicateRoutine(routineId: string, newName?: string): Promise<RoutineFull | null> {
    const orig = await this.getRoutineFull(routineId);
    if (!orig) return null;

    // La copia no hereda la marca de rutina en uso
    const { inUseSince: _inUse, ...settings } = orig.routine.settings ?? {};
    const copy = await upsertSynced<Routine>(db.routines, 'routines', 'routines', {
      name: newName ?? `${orig.routine.name} (Copia)`,
      description: orig.routine.description,
      isTemplate: false,
      source: 'user',
      templateKey: null,
      settings,
      archivedAt: null,
    });

    const copiedDays: Array<RoutineDay & { exercises: RoutineExercise[] }> = [];
    for (const day of orig.days) {
      const newDay = await upsertSynced<RoutineDay>(db.routineDays, 'routineDays', 'routine-days', {
        routineId: copy.id,
        weekday: day.weekday,
        name: day.name,
        position: day.position,
        intensity: day.intensity,
        notes: day.notes,
      });
      const copiedExs: RoutineExercise[] = [];
      for (const ex of day.exercises) {
        const newEx = await upsertSynced<RoutineExercise>(
          db.routineExercises,
          'routineExercises',
          'routine-exercises',
          {
            routineDayId: newDay.id,
            exerciseId: ex.exerciseId,
            position: ex.position,
            section: ex.section,
            supersetGroup: ex.supersetGroup,
            setsMin: ex.setsMin,
            setsMax: ex.setsMax,
            repsMin: ex.repsMin,
            repsMax: ex.repsMax,
            durationMinSeconds: ex.durationMinSeconds,
            durationMaxSeconds: ex.durationMaxSeconds,
            restSeconds: ex.restSeconds,
            rirTarget: ex.rirTarget,
            toFailure: ex.toFailure,
            alternatives: [...ex.alternatives],
            isActive: ex.isActive,
            inactiveReason: ex.inactiveReason,
            originalText: ex.originalText,
            notes: ex.notes,
          },
        );
        copiedExs.push(newEx);
      }
      copiedDays.push({ ...newDay, exercises: copiedExs });
    }

    return { routine: copy, days: copiedDays };
  },

  async deleteRoutine(routineId: string): Promise<void> {
    await softDeleteSynced(db.routines, 'routines', 'routines', routineId);
  },

  async saveDay(
    routineId: string,
    day: {
      id?: string;
      name: string;
      weekday: number | null;
      intensity: DayIntensity;
      position: number;
      notes?: string | null;
    },
  ): Promise<RoutineDay> {
    return upsertSynced<RoutineDay>(db.routineDays, 'routineDays', 'routine-days', {
      id: day.id ?? generateUUID(),
      routineId,
      name: day.name.trim() || 'Día de entrenamiento',
      weekday: day.weekday,
      intensity: day.intensity,
      position: day.position,
      notes: day.notes ?? null,
    });
  },

  async deleteDay(dayId: string): Promise<void> {
    await softDeleteSynced(db.routineDays, 'routineDays', 'routine-days', dayId);
  },

  async addExerciseToDay(
    routineDayId: string,
    exerciseId: string,
    position: number,
    defaults?: Partial<RoutineExercise>,
  ): Promise<RoutineExercise> {
    return upsertSynced<RoutineExercise>(
      db.routineExercises,
      'routineExercises',
      'routine-exercises',
      {
        routineDayId,
        exerciseId,
        position,
        section: defaults?.section ?? null,
        supersetGroup: defaults?.supersetGroup ?? null,
        setsMin: defaults?.setsMin ?? 3,
        setsMax: defaults?.setsMax ?? 4,
        repsMin: defaults?.repsMin ?? 8,
        repsMax: defaults?.repsMax ?? 12,
        durationMinSeconds: defaults?.durationMinSeconds ?? null,
        durationMaxSeconds: defaults?.durationMaxSeconds ?? null,
        restSeconds: defaults?.restSeconds ?? 90,
        rirTarget: defaults?.rirTarget ?? 2,
        toFailure: defaults?.toFailure ?? false,
        alternatives: defaults?.alternatives ?? [],
        isActive: defaults?.isActive ?? true,
        inactiveReason: defaults?.inactiveReason ?? null,
        originalText: defaults?.originalText ?? null,
        notes: defaults?.notes ?? null,
      },
    );
  },

  async updateRoutineExercise(
    id: string,
    patch: Partial<Omit<RoutineExercise, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>>,
  ): Promise<RoutineExercise | null> {
    const existing = await db.routineExercises.get(id);
    if (!existing) return null;
    return upsertSynced<RoutineExercise>(
      db.routineExercises,
      'routineExercises',
      'routine-exercises',
      { ...existing, ...patch },
    );
  },

  async removeRoutineExercise(id: string): Promise<void> {
    await softDeleteSynced(db.routineExercises, 'routineExercises', 'routine-exercises', id);
  },

  async reorderDayExercises(orderedIds: string[]): Promise<void> {
    for (let i = 0; i < orderedIds.length; i++) {
      const existing = await db.routineExercises.get(orderedIds[i]);
      if (existing && existing.position !== i) {
        await upsertSynced<RoutineExercise>(
          db.routineExercises,
          'routineExercises',
          'routine-exercises',
          { ...existing, position: i },
        );
      }
    }
  },
};
