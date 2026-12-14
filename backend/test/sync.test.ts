import { describe, it, expect } from 'vitest';
import { randomUUID as uuid } from 'node:crypto';
import { setup } from './helpers.js';

describe('sincronización', () => {
  it('push idempotente, pull incremental, eliminación lógica', async () => {
    const { call, deviceId } = await setup();
    const gymId = uuid();
    const op = { opId: uuid(), entity: 'gyms', entityId: gymId, op: 'upsert', baseVersion: null, data: { name: 'Gimnasio barrio' } };
    const r1 = await call('POST', '/sync/push', { deviceId, operations: [op] });
    expect(r1.status).toBe(200);
    expect(r1.body.data.results[0]).toMatchObject({ status: 'applied', version: 1 });
    // Reintento tras corte de red: mismo opId ⇒ duplicate, sin efectos
    const r2 = await call('POST', '/sync/push', { deviceId, operations: [op] });
    expect(r2.body.data.results[0].status).toBe('duplicate');
    expect((await call('GET', '/gyms')).body.data).toHaveLength(1);

    const pull1 = await call('GET', '/sync/pull?cursor=0&limit=2000');
    expect(pull1.body.data.changes.some((c: { entityId: string }) => c.entityId === gymId)).toBe(true);
    const cursor = pull1.body.data.cursor;
    const pull2 = await call('GET', `/sync/pull?cursor=${cursor}`);
    expect(pull2.body.data.changes).toHaveLength(0);

    const del = await call('POST', '/sync/push', { deviceId, operations: [{ opId: uuid(), entity: 'gyms', entityId: gymId, op: 'delete', baseVersion: 1 }] });
    expect(del.body.data.results[0]).toMatchObject({ status: 'applied', version: 2 });
    const pull3 = await call('GET', `/sync/pull?cursor=${cursor}`);
    expect(pull3.body.data.changes[0]).toMatchObject({ entityId: gymId, op: 'delete' });
    expect(pull3.body.data.changes[0].record.deletedAt).not.toBeNull();
    const st = await call('GET', '/sync/status');
    expect(st.body.data.openConflicts).toBe(0);
  });

  it('detecta conflicto, fusiona cambios disjuntos y permite resolver', async () => {
    const { call, deviceId } = await setup();
    const id = uuid();
    await call('POST', '/sync/push', { deviceId, operations: [{ opId: uuid(), entity: 'body-measurements', entityId: id, op: 'upsert', baseVersion: null, data: { measuredAt: '2026-12-01T12:00:00Z', weightKg: 79 } }] });
    // Otro dispositivo (vía REST) cambia la cintura → versión 2
    await call('PATCH', `/body-measurements/${id}`, { waistCm: 84 });
    // Cliente con baseVersion 1 cambia notas (campo distinto) ⇒ fusión automática
    const merged = await call('POST', '/sync/push', { deviceId, operations: [{ opId: uuid(), entity: 'body-measurements', entityId: id, op: 'upsert', baseVersion: 1, data: { notes: 'en ayunas' } }] });
    expect(merged.body.data.results[0]).toMatchObject({ status: 'applied', merged: true, version: 3 });
    expect(merged.body.data.results[0].serverRecord).toMatchObject({ waistCm: 84, notes: 'en ayunas', weightKg: 79 });
    // Cliente con baseVersion 1 cambia la cintura (mismo campo) ⇒ conflicto
    const conflict = await call('POST', '/sync/push', { deviceId, operations: [{ opId: uuid(), entity: 'body-measurements', entityId: id, op: 'upsert', baseVersion: 1, data: { waistCm: 83 } }] });
    const res = conflict.body.data.results[0];
    expect(res.status).toBe('conflict');
    expect(res.serverRecord.waistCm).toBe(84);
    const list = await call('GET', '/sync/conflicts');
    expect(list.body.data).toHaveLength(1);
    const resolved = await call('POST', `/sync/conflicts/${res.conflictId}/resolve`, { resolution: 'use_client' });
    expect(resolved.body.data.record.waistCm).toBe(83);
    expect((await call('GET', '/sync/conflicts')).body.data).toHaveLength(0);
  });

  it('rechaza datos inválidos sin memorizar el opId y permite reintentar', async () => {
    const { call, deviceId } = await setup();
    const opId = uuid();
    const id = uuid();
    const bad = await call('POST', '/sync/push', { deviceId, operations: [{ opId, entity: 'gyms', entityId: id, op: 'upsert', data: {} }] });
    expect(bad.body.data.results[0].status).toBe('rejected');
    const good = await call('POST', '/sync/push', { deviceId, operations: [{ opId, entity: 'gyms', entityId: id, op: 'upsert', data: { name: 'Casa' } }] });
    expect(good.body.data.results[0].status).toBe('applied');
  });

  it('registra un entrenamiento completo creado offline (UUIDs del cliente)', async () => {
    const { call, deviceId } = await setup();
    const ex = (await call('GET', '/exercises/search?q=press%20inclinado%20con%20mancuernas')).body.data[0];
    const w = uuid(), we = uuid(), s1 = uuid(), s2 = uuid();
    const ops = [
      { opId: uuid(), entity: 'workouts', entityId: w, op: 'upsert', data: { title: 'Viernes', startedAt: '2026-12-11T22:40:00Z', endedAt: '2026-12-11T23:12:00Z', status: 'finished' } },
      { opId: uuid(), entity: 'workout-exercises', entityId: we, op: 'upsert', data: { workoutId: w, exerciseId: ex.id, position: 0 } },
      { opId: uuid(), entity: 'workout-sets', entityId: s1, op: 'upsert', data: { workoutExerciseId: we, position: 0, weightValue: 26, weightUnit: 'kg', reps: 10 } },
      { opId: uuid(), entity: 'workout-sets', entityId: s2, op: 'upsert', data: { workoutExerciseId: we, position: 1, setType: 'failed_attempt', weightValue: 30, weightUnit: 'kg', reps: 0 } },
    ];
    const r = await call('POST', '/sync/push', { deviceId, operations: ops });
    expect(r.body.data.results.map((x: { status: string }) => x.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
    const set1 = r.body.data.results[2].serverRecord;
    expect(set1).toMatchObject({ weightKg: 26, effectiveLoadKg: 52, weightEntryMode: 'per_hand', loadType: 'dumbbell' });
    const sum = await call('POST', `/workouts/${w}/recalculate`);
    expect(sum.body.data).toMatchObject({ validVolumeKg: 520, completedSets: 1, failedAttempts: 1, totalReps: 10, durationSeconds: 1920 });
  });
});
