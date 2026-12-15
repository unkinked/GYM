// @vitest-environment node
globalThis.window = Object.assign(new EventTarget(), {
  setTimeout,
  clearTimeout,
  localStorage,
}) as any;

import { describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { apiClient } from '@/services/apiClient';
import { parseQrPairingPayload } from '@/services/qrPairing';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { setup } from '../../../backend/test/helpers';
import { createPairingCode } from '../../../backend/src/modules/auth';

describe('RC3 — Escenario obligatorio offline → PC encendido → vinculación QR → sincronización bidireccional', () => {
  it('registra un entrenamiento completo con el PC apagado, reabre la app, vincula vía QR y sincroniza sin duplicados ni pérdida de series', async () => {
    // 1. Preparar datos locales con el PC apagado (sin vincular / sin conexión)
    await ensureSeededDatabase();
    const routine = await installPersonalRoutineTemplate();
    const monday = (await routineRepo.getRoutineFull(routine.id))!.days.find((d) => d.weekday === 1)!;

    // 2. Comenzar entrenamiento offline y registrar series mixtas (kg y lb)
    const started = await workoutRepo.startWorkout({
      title: monday.name,
      routineDayId: monday.id,
      routineExercises: monday.exercises.slice(0, 2),
    });

    const firstSet = started.exercises[0].sets[0];
    const secondSet = started.exercises[0].sets[1];
    await workoutRepo.updateSet(firstSet.id, {
      weightValue: 26,
      weightUnit: 'kg',
      reps: 10,
      rir: 2,
      completed: true,
    });
    await workoutRepo.updateSet(secondSet.id, {
      weightValue: 100,
      weightUnit: 'lb',
      reps: 8,
      rir: 1,
      completed: true,
    });

    // 3. Finalizar entrenamiento completamente offline (sin servidor)
    const finished = await workoutRepo.finishWorkout(started.workout.id, {
      energy: 8,
      fatigue: 6,
      difficulty: 7,
      notes: 'Entrenado con el PC apagado',
      warmupSeconds: 300,
      cooldownSeconds: 120,
    });
    expect(finished).not.toBeNull();
    expect(finished!.summary.rulesVersion).toBe(2);
    expect(finished!.summary.completedSets).toBe(2);

    // 4. Comprobar que el entrenamiento y la cola persisten en Dexie tras "cerrar y abrir" la app
    const persistedWorkout = await db.workouts.get(started.workout.id);
    expect(persistedWorkout?.status).toBe('finished');
    expect(await db.syncOutbox.count()).toBeGreaterThan(0);

    // 5. Encender servidor PC aislado (SQLite temporal, sin tocar la base personal del usuario)
    const s = await setup();
    try {
      const url = await s.app.listen({ host: '127.0.0.1', port: 0 });
      const { code } = createPairingCode(s.db);

      // 6. Simular escaneo QR y validación de identidad (/health)
      const qrJson = JSON.stringify({
        url,
        pairingCode: code,
        serverName: 'PC personal de pruebas',
      });
      const parsed = parseQrPairingPayload(qrJson, { isNativeAndroid: false });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);

      const health = await apiClient.probeHealth(parsed.payload.serverUrl);
      expect(health.status).toBe('ok');

      await storageService.saveSettings({ serverUrl: parsed.payload.serverUrl });
      await apiClient.pair({
        pairingCode: parsed.payload.pairingCode,
        deviceId: await storageService.getDeviceId(),
        deviceName: 'Android RC3 Test',
      });

      // 6b. Código reutilizado debe ser rechazado (401 UNAUTHORIZED)
      await expect(
        apiClient.pair({
          pairingCode: parsed.payload.pairingCode,
          deviceId: 'other-device-reuse-test',
          deviceName: 'Dispositivo no autorizado',
        }),
      ).rejects.toThrow();

      // 7. Sincronizar bidireccionalmente
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      await syncEngine.init();
      const firstSync = await syncEngine.syncNow();
      expect(firstSync.ok).toBe(true);
      expect(firstSync.pushed).toBeGreaterThan(0);

      // 8. Repetir sincronización (idempotencia: cero duplicados)
      const secondSync = await syncEngine.syncNow();
      expect(secondSync.ok).toBe(true);
      expect(secondSync.pushed).toBe(0);

      // 9. Verificar en SQLite real del PC: aparece UNA sola vez y no se perdió ninguna serie ni unidad
      const serverWorkouts = s.db
        .prepare('SELECT id, title, status FROM workouts WHERE id = ?')
        .all(started.workout.id) as Array<{ id: string; title: string; status: string }>;
      expect(serverWorkouts).toHaveLength(1);
      expect(serverWorkouts[0].status).toBe('finished');

      const serverSets = s.db
        .prepare('SELECT id, weight_value, weight_unit, reps FROM workout_sets WHERE id IN (?, ?) ORDER BY position ASC')
        .all(firstSet.id, secondSet.id) as Array<{
        id: string;
        weight_value: number;
        weight_unit: string;
        reps: number;
      }>;
      expect(serverSets).toHaveLength(2);
      expect(serverSets[0]).toMatchObject({ weight_value: 26, weight_unit: 'kg', reps: 10 });
      expect(serverSets[1]).toMatchObject({ weight_value: 100, weight_unit: 'lb', reps: 8 });
      expect(await db.syncOutbox.count()).toBe(0);
      expect(await db.syncConflicts.count()).toBe(0);
    } finally {
      await s.app.close();
      s.db.close();
    }
  });
});
