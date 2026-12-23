// @vitest-environment node
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, localStorage }) as any;

import { afterEach, describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate, SEED_IDS } from '@/persistence/seedData';
import { upsertSynced } from '@/repositories/baseRepo';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { feedbackRepo, sensationRepo } from '@/repositories/sensationRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { apiClient } from '@/services/apiClient';
import { storageService } from '@/services/storageService';
import { syncEngine } from '@/services/syncEngine';
import { setup } from '../../../backend/test/helpers';
import { createPairingCode, setAccess } from '../../../backend/src/modules/auth';
import { addPerson, listFeedback, listPeople } from '../../../backend/src/modules/people';

type Pc = Awaited<ReturnType<typeof setup>>;
const NO_FEELINGS = { energy: null, fatigue: null, difficulty: null, notes: null };
let pcs: Pc[] = [];

async function cleanPhone() {
  await db.delete();
  await db.open();
  localStorage.clear();
  await ensureSeededDatabase();
}
async function startPc(): Promise<Pc> {
  const pc = await setup();
  pcs.push(pc);
  const url = await pc.app.listen({ host: '127.0.0.1', port: 0 });
  await storageService.saveSettings({ serverUrl: `${url}/api/v1` });
  return pc;
}
async function pair(pc: Pc) {
  const { code } = createPairingCode(pc.db);
  await apiClient.pair({ pairingCode: code, deviceId: await storageService.getDeviceId(), deviceName: 'Teléfono de prueba' });
}
async function sync() {
  for (;;) {
    const res = await syncEngine.syncNow();
    if (!/ya en curso/.test(res.message)) return res;
    await new Promise((r) => setTimeout(r, 50));
  }
}
async function linked() {
  await cleanPhone();
  const pc = await startPc();
  await pair(pc);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  await syncEngine.init();
  expect((await sync()).message).toMatch(/^Sincronizado \(/);
  return pc;
}
async function train(kg: number, exerciseId: string) {
  const w = await workoutRepo.startWorkout({ title: 'Prueba' });
  const we = await workoutRepo.addExerciseToWorkout(w.workout.id, exerciseId, 0);
  await workoutRepo.updateSet(we.sets[0].id, { weightValue: kg, weightUnit: 'kg', reps: 10, rir: 2, completed: true });
  await workoutRepo.finishWorkout(w.workout.id, NO_FEELINGS);
  return w.workout.id;
}
const barbell = async () => (await catalogRepo.listExercises()).find((e) => e.loadType === 'barbell')!.id;

afterEach(async () => {
  for (const pc of pcs) {
    await pc.app.close().catch(() => {});
    try { pc.db.close(); } catch { /* ya cerrada */ }
  }
  pcs = [];
});

describe('Sincronización: un error del usuario no bloquea ni pierde datos', () => {
  it('un RIR imposible se rechaza con un motivo claro, no frena lo demás y se arregla al corregirlo', async () => {
    const pc = await linked();
    const w = await workoutRepo.startWorkout({ title: 'T' });
    const we = await workoutRepo.addExerciseToWorkout(w.workout.id, await barbell(), 0);
    const id = we.sets[0].id;
    await workoutRepo.updateSet(id, { weightValue: 60, weightUnit: 'kg', reps: 10, rir: 20 });
    await profileRepo.addMeasurement({ weightKg: 70 });
    expect((await sync()).ok).toBe(false);
    const [bad] = (await db.syncOutbox.toArray()).filter((o) => o.lastError);
    expect(bad).toMatchObject({ entity: 'workout-sets', entityId: id });
    expect(bad.lastError).toMatch(/RIR/);
    expect(pc.db.prepare('SELECT COUNT(*) AS n FROM body_measurements WHERE weight_kg = 70').get()).toMatchObject({ n: 1 });

    await workoutRepo.updateSet(id, { rir: 2, completed: true });
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    expect(await db.syncOutbox.count()).toBe(0);
    expect(pc.db.prepare('SELECT reps, rir, completed FROM workout_sets WHERE id = ?').get(id)).toMatchObject({ reps: 10, rir: 2, completed: 1 });
  }, 40_000);

  it('dos récords seguidos y borrar un entrenamiento se sincronizan sin conflictos', async () => {
    const pc = await linked();
    const ex = await barbell();
    await train(60, ex);
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    const second = await train(62.5, ex);
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    await workoutRepo.deleteFinishedWorkout(second);
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    expect(await db.syncConflicts.count()).toBe(0);
    const onPc = pc.db.prepare("SELECT value FROM personal_records WHERE exercise_id = ? AND record_type = 'max_weight' AND deleted_at IS NULL").all(ex);
    expect(onPc).toEqual([{ value: 60 }]);
  }, 40_000);

  it('la máquina de fábrica viaja al PC con su entrenamiento', async () => {
    const pc = await linked();
    const machine = (await db.machines.toArray()).find((m) => m.exerciseId)!;
    const w = await workoutRepo.startWorkout({ title: 'M' });
    const we = await workoutRepo.addExerciseToWorkout(w.workout.id, machine.exerciseId!, 0);
    await workoutRepo.updateCoachEntry(we.id, { machineId: machine.id });
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    expect(pc.db.prepare('SELECT machine_id FROM workout_exercises WHERE id = ?').get(we.id)).toMatchObject({ machine_id: machine.id });
  }, 40_000);

  it('reinstalar y vincular recupera el perfil del PC en vez de pisarlo', async () => {
    const pc = await linked();
    await profileRepo.saveProfile({ name: 'Real', goal: 'fuerza', targetWeightKg: 85, onboardingCompleted: true } as never);
    await train(60, await barbell());
    expect((await sync()).message).toMatch(/^Sincronizado \(/);

    const { serverUrl } = await storageService.getSettings();
    await cleanPhone();
    await storageService.saveSettings({ serverUrl });
    await profileRepo.saveProfile({ name: 'Nuevo', onboardingCompleted: true } as never);
    await pair(pc);
    await sync();
    expect(pc.db.prepare('SELECT name, goal, target_weight_kg FROM profiles').get()).toMatchObject({ name: 'Real', goal: 'fuerza', target_weight_kg: 85 });
    expect(await workoutRepo.listFinishedWorkouts()).toHaveLength(1);
  }, 40_000);

  it('si el PC restaura una copia antigua, el teléfono le devuelve lo que falta', async () => {
    const pc = await linked();
    const ex = await barbell();
    const tokens = await storageService.getAuthTokens();
    // Copia del PC antes del entrenamiento
    const before = Number(pc.db.prepare('SELECT MAX(seq) AS s FROM change_log').get()!.s);
    const id = await train(60, ex);
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    pc.db.exec('PRAGMA foreign_keys = OFF');
    for (const t of ['workout_sets', 'workout_exercises', 'personal_records', 'workouts']) pc.db.exec(`DELETE FROM ${t}`);
    pc.db.prepare('DELETE FROM change_log WHERE seq > ?').run(before);
    pc.db.exec('PRAGMA foreign_keys = ON');
    expect(tokens).not.toBeNull();

    await sync();
    expect((await sync()).ok).toBe(true);
    expect(pc.db.prepare('SELECT COUNT(*) AS n FROM workouts WHERE id = ? AND deleted_at IS NULL').get(id)).toMatchObject({ n: 1 });
    expect(await workoutRepo.listFinishedWorkouts()).toHaveLength(1);
  }, 40_000);

  it('un conflicto no se da por resuelto con el PC apagado', async () => {
    const pc = await linked();
    const m = await profileRepo.addMeasurement({ weightKg: 70 });
    await sync();
    const version = Number(pc.db.prepare('SELECT version FROM body_measurements WHERE id = ?').get(m.id)!.version);
    expect((await pc.call('PATCH', `/body-measurements/${m.id}`, { weightKg: 71, version })).status).toBe(200);
    await upsertSynced(db.bodyMeasurements, 'bodyMeasurements', 'body-measurements', { ...(await db.bodyMeasurements.get(m.id))!, weightKg: 72 });
    await sync();
    const [conflict] = await db.syncConflicts.toArray();
    expect(conflict).toMatchObject({ entityId: m.id, clientData: { weightKg: 72 }, serverData: { weightKg: 71 } });

    const { serverUrl } = await storageService.getSettings();
    await storageService.saveSettings({ serverUrl: 'http://127.0.0.1:9/api/v1' });
    await expect(syncEngine.resolveConflict(conflict, 'keep_server')).rejects.toThrow();
    expect(await db.syncConflicts.count()).toBe(1);

    await storageService.saveSettings({ serverUrl });
    await syncEngine.resolveConflict(conflict, 'use_client');
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    expect(pc.db.prepare('SELECT weight_kg FROM body_measurements WHERE id = ?').get(m.id)).toMatchObject({ weight_kg: 72 });
  }, 40_000);
});

describe('Otra persona en el mismo servidor', () => {
  it('su teléfono usa las mismas plantillas, no toca los datos del dueño y los recupera al reinstalar', async () => {
    const pc = await linked();
    const plan = await installPersonalRoutineTemplate();
    await profileRepo.saveProfile({ name: 'Dueño', heightCm: 178 } as never);
    await workoutRepo.startWorkout({ title: 'Del dueño' }).then((w) => workoutRepo.finishWorkout(w.workout.id, NO_FEELINGS));
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    const owner = String(pc.db.prepare('SELECT id FROM users').get()!.id);
    const count = (user: string) => ['workouts', 'workout_sets', 'routines', 'routine_exercises', 'gyms', 'machines', 'profiles', 'preferences']
      .map((t) => Number(pc.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ? AND deleted_at IS NULL`).get(user)!.n));
    const before = count(owner);

    setAccess(pc.db, addPerson(pc.db, 'Compañero').id, 'companero', 'clave-de-prueba');
    const url = (await storageService.getSettings()).serverUrl;
    const newPhone = async () => {
      await cleanPhone();
      await storageService.saveSettings({ serverUrl: url });
      await apiClient.signIn({ username: 'companero', password: 'clave-de-prueba', deviceId: await storageService.getDeviceId(), deviceName: 'Otro', platform: 'android' });
      expect((await sync()).message).toMatch(/^Sincronizado \(/);
    };
    await newPhone();
    expect(await db.workouts.count()).toBe(0);
    await profileRepo.saveProfile({ name: 'Compañero', heightCm: 165 } as never);
    await installPersonalRoutineTemplate();
    const day = (await routineRepo.getRoutineFull(plan.id))!.days.find((d) => d.weekday === 1)!;
    const w = await workoutRepo.startWorkout({ title: 'Del compañero', routineDayId: day.id, routineExercises: day.exercises, applyRotation: false });
    const e = w.exercises[0];
    await workoutRepo.updateSet(e.sets[0].id, { weightValue: 20, weightUnit: 'kg', reps: 10, completed: true });
    await sensationRepo.save({ workoutId: w.workout.id, workoutExerciseId: e.id, workoutSetId: e.sets[0].id, exerciseId: e.exerciseId, setNumber: 1, quickAnswer: null, zones: [{ region: 'triceps', side: 'both', sensation: 'effort', intensity: 4 }], machineId: null, weightValue: 20, weightUnit: 'kg', reps: 10, weightEntryMode: 'per_hand', rir: null, notes: null });
    await workoutRepo.finishWorkout(w.workout.id, NO_FEELINGS);
    await feedbackRepo.send('idea', 'Modo claro', null);
    expect((await sync()).message).toMatch(/^Sincronizado \(/);
    expect(await db.syncOutbox.count()).toBe(0);
    expect(count(owner)).toEqual(before);

    await newPhone();
    expect((await profileRepo.getProfile())).toMatchObject({ name: 'Compañero', heightCm: 165 });
    expect((await workoutRepo.listFinishedWorkouts()).map((x) => x.title)).toEqual(['Del compañero']);
    expect(await sensationRepo.listForWorkout(w.workout.id)).toHaveLength(1);
    expect((await db.routines.get(SEED_IDS.routinePersonal))?.deletedAt).toBeNull();
    expect((await db.workouts.get(w.workout.id))?.routineDayId).toBe(day.id);
    expect(await db.gyms.get(SEED_IDS.gym)).toBeDefined();
    expect(listPeople(pc.db).map((p) => p.workouts)).toEqual([1, 1]);
    expect(listFeedback(pc.db)).toMatchObject([{ person: 'Compañero', body: 'Modo claro' }]);
  }, 60_000);
});
