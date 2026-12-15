// @vitest-environment node
globalThis.window = Object.assign(new EventTarget(), {
  setTimeout,
  clearTimeout,
  localStorage,
}) as any;

import { describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { rotationRepo } from '@/repositories/rotationRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { apiClient } from '@/services/apiClient';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { createPairingCode } from '../../../backend/src/modules/auth';
import { setup } from '../../../backend/test/helpers';

const CYCLE = '2026-12-14';
const MONDAY_15H_BOGOTA = '2026-12-14T15:00:00-05:00';

describe('Rotación semanal offline → reabrir app → sincronización doble con servidor SQLite aislado', () => {
  it('aplica plan offline, registra sesión con ejercicios rotados en kg y lb, reabre y sincroniza dos veces sin duplicados', async () => {
    await db.delete();
    await db.open();
    await ensureSeededDatabase();
    const routine = await installPersonalRoutineTemplate();
    const fullRoutine = (await routineRepo.getRoutineFull(routine.id))!;

    // 1. Generar y aplicar el plan completamente SIN CONEXIÓN
    const plan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 100,
      seed: 'offline-double-sync-test',
      variant: 0,
    });
    expect(plan).not.toBeNull();
    const applied = await rotationRepo.applyPlan(plan!.id);
    expect(applied?.status).toBe('applied');

    const w1 = applied!.plan.weeks.find((w) => w.week === 1)!;
    const targetDayPlan = w1.days.find((d) => d.slots.some((s) => s.kind === 'rotated'))!;
    const routineDay = fullRoutine.days.find((d) => d.id === targetDayPlan.routineDayId)!;
    const rotatedSlot = targetDayPlan.slots.find((s) => s.kind === 'rotated')!;

    // 2. Iniciar sesión SIN RED: debe contener el ejercicio rotado y el routineExerciseId original
    const started = await workoutRepo.startWorkout({
      title: routineDay.name,
      routineDayId: routineDay.id,
      routineExercises: routineDay.exercises,
      startedAt: MONDAY_15H_BOGOTA,
    });
    const rotatedWe = started.exercises.find(
      (e) => e.routineExerciseId === rotatedSlot.routineExerciseId,
    )!;
    expect(rotatedWe.exerciseId).toBe(rotatedSlot.exerciseId);
    expect(rotatedWe.exerciseId).not.toBe(rotatedSlot.originalExerciseId);

    // Registrar series en kg y lb (conservando unidades originales)
    await workoutRepo.updateSet(rotatedWe.sets[0].id, {
      weightValue: 22.5,
      weightUnit: 'kg',
      reps: 10,
      rir: 2,
      completed: true,
    });
    if (rotatedWe.sets[1]) {
      await workoutRepo.updateSet(rotatedWe.sets[1].id, {
        weightValue: 55,
        weightUnit: 'lb',
        reps: 9,
        rir: 1,
        completed: true,
      });
    }

    const finished = await workoutRepo.finishWorkout(started.workout.id, {
      energy: 8,
      fatigue: 6,
      difficulty: 7,
      notes: 'Sesión offline con rotación semana 1',
    });
    expect(finished).not.toBeNull();

    // 3. Simular cerrar y reabrir la app (relectura desde persistencia local)
    const reopened = await workoutRepo.getWorkoutFull(started.workout.id);
    expect(reopened?.workout.status).toBe('finished');
    expect(reopened?.exercises.find((e) => e.id === rotatedWe.id)?.exerciseId).toBe(
      rotatedSlot.exerciseId,
    );
    expect(await db.syncOutbox.count()).toBeGreaterThan(0);

    // 4. Encender servidor PC temporal aislado (SQLite temporal, sin tocar BD real)
    const s = await setup();
    try {
      const url = await s.app.listen({ host: '127.0.0.1', port: 0 });
      const { code } = createPairingCode(s.db);
      await storageService.saveSettings({ serverUrl: `${url}/api/v1` });
      await apiClient.pair({
        pairingCode: code,
        deviceId: await storageService.getDeviceId(),
        deviceName: 'Android Rotación Test',
      });

      // 5. Sincronizar DOS VECES consecutivas
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      await syncEngine.init();
      const sync1 = await syncEngine.syncNow();
      expect(sync1.ok).toBe(true);
      expect(await db.syncOutbox.count()).toBe(0);
      expect(await db.syncConflicts.count()).toBe(0);

      const sync2 = await syncEngine.syncNow();
      expect(sync2.ok).toBe(true);
      expect(await db.syncOutbox.count()).toBe(0);

      // 6. Verificar en el PC: 1 sola sesión, ejercicios rotados, todas sus series y unidades kg/lb intactas
      const listRes = await s.call('GET', '/workouts?limit=50');
      const matchingWorkouts = (listRes.body.data as Array<{ id: string }>).filter(
        (w) => w.id === started.workout.id,
      );
      expect(matchingWorkouts).toHaveLength(1);

      const serverFull = (await s.call('GET', `/workouts/${started.workout.id}/full`)).body.data as {
        exercises: Array<{
          id: string;
          exerciseId: string;
          routineExerciseId: string;
          sets: Array<{ weightValue: number | null; weightUnit: string | null; completed: boolean }>;
        }>;
      };
      expect(serverFull.exercises).toHaveLength(started.exercises.length);
      const serverRotWe = serverFull.exercises.find((e) => e.id === rotatedWe.id)!;
      expect(serverRotWe.exerciseId).toBe(rotatedSlot.exerciseId);
      expect(serverRotWe.routineExerciseId).toBe(rotatedSlot.routineExerciseId);
      expect(serverRotWe.sets).toHaveLength(rotatedWe.sets.length);
      expect(serverRotWe.sets[0]).toMatchObject({ weightValue: 22.5, weightUnit: 'kg', completed: true });
      if (rotatedWe.sets[1]) {
        expect(serverRotWe.sets[1]).toMatchObject({ weightValue: 55, weightUnit: 'lb', completed: true });
      }

      // 7. Recalcular y verificar que el progreso va al ejercicio REAL (rotado) y NO al original
      await s.call('POST', `/workouts/${started.workout.id}/recalculate`);
      const rotStats = (await s.call('GET', `/stats/exercises/${rotatedSlot.exerciseId}`)).body.data as {
        history: unknown[];
      };
      const origStats = (await s.call('GET', `/stats/exercises/${rotatedSlot.originalExerciseId}`)).body.data as {
        history: unknown[];
      };
      expect(rotStats.history).toHaveLength(1);
      expect(origStats.history).toHaveLength(0);
    } finally {
      await s.app.close();
      s.db.close();
    }
  });
});
