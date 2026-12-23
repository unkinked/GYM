import { randomUUID as id } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { exerciseId } from '../src/seed/catalog.js';
import { setup } from './helpers.js';

const NOW = '2026-12-22T10:00:00.000Z';
const op = (entity: string, entityId: string, data: Record<string, unknown>, baseVersion: number | null = null) => ({ opId: id(), entity, entityId, op: 'upsert', baseVersion, data });

async function withExercise() {
  const pc = await setup();
  const push = async (...operations: unknown[]) => (await pc.call('POST', '/sync/push', { deviceId: pc.deviceId, operations })).body.data;
  const [w, we] = [id(), id()];
  await push(op('workouts', w, { title: 'x', status: 'finished', startedAt: NOW }), op('workout-exercises', we, { workoutId: w, exerciseId: exerciseId('press-banca-barra'), position: 0 }));
  const row = (set: string) => pc.db.prepare('SELECT position, reps, version FROM workout_sets WHERE id = ?').get(set);
  return { pc, push, we, row };
}

describe('Cambios que quedaban atascados en el teléfono', () => {
  it('un paso intermedio no válido se da por superada sin tocar el valor final, también al reintentar', async () => {
    const { push, we, row } = await withExercise();
    const set = id();
    const first = op('workout-sets', set, { workoutExerciseId: we, position: 0, reps: 21.3 });
    const alone = await push(first);
    expect(alone.summary.rejected).toBe(1);
    await push(op('workout-sets', set, { workoutExerciseId: we, position: 0, reps: 13 }, 1));
    const again = await push(first);
    expect(again.summary).toMatchObject({ applied: 1, rejected: 0, conflict: 0 });
    expect(again.results[0].serverRecord).toMatchObject({ position: 0, reps: 13 });
    expect(row(set)).toMatchObject({ position: 0, reps: 13, version: 1 });
  });

  it('acepta las posiciones negativas con que la app inserta las aproximaciones', async () => {
    const { push, we, row } = await withExercise();
    const [moved, left] = [id(), id()];
    const r = await push(
      op('workout-sets', moved, { workoutExerciseId: we, position: -2, reps: 8 }),
      op('workout-sets', left, { workoutExerciseId: we, position: -1, reps: 5 }),
      op('workout-sets', moved, { workoutExerciseId: we, position: 0, reps: 8 }, 1),
    );
    expect(r.summary).toMatchObject({ applied: 3, rejected: 0, conflict: 0 });
    expect(row(moved)).toMatchObject({ position: 0, version: 2 });
    expect(row(left)).toMatchObject({ position: -1 });
  });

  it('si el dato no válido es el último, se sigue rechazando para que el usuario lo corrija', async () => {
    const { push, we, row } = await withExercise();
    const set = id();
    await push(op('workout-sets', set, { workoutExerciseId: we, position: 0, reps: 10 }));
    const last = op('workout-sets', set, { workoutExerciseId: we, position: 0, reps: 10.5 }, 1);
    expect((await push(last)).summary.rejected).toBe(1);
    expect((await push(last)).summary.rejected).toBe(1);
    expect(row(set)).toMatchObject({ reps: 10 });
  });

  it('un tipo que el servidor no conoce se guarda completo y no bloquea la cola', async () => {
    const { pc, push } = await withExercise();
    const report = op('sensation-reports', id(), { zone: 'hombro', level: 3 });
    expect((await push(report)).summary).toMatchObject({ applied: 1, rejected: 0 });
    expect((await push(report)).summary).toMatchObject({ duplicate: 1, rejected: 0 });
    const rows = pc.db.prepare('SELECT entity, data FROM sync_parked_operations').all();
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0]!.data))).toEqual({ zone: 'hombro', level: 3 });
  });
});
