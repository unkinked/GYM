import { randomUUID as id } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rejectionReasons } from '../src/domain/sync.js';
import { exerciseId } from '../src/seed/catalog.js';
import { setup } from './helpers.js';

const NOW = '2026-12-22T10:00:00.000Z';
const op = (entity: string, entityId: string, data: Record<string, unknown>, baseVersion: number | null = null, kind = 'upsert') => ({ opId: id(), entity, entityId, op: kind, baseVersion, data });

/** Un teléfono que usaba otro PC: su entrenamiento apunta a un día de rutina que éste no tiene. */
async function phoneFromAnotherPc() {
  const pc = await setup();
  const push = async (...operations: unknown[]) => (await pc.call('POST', '/sync/push', { deviceId: pc.deviceId, operations })).body.data;
  const pulled = async (entityId: string) => (await pc.call('GET', '/sync/pull?limit=2000')).body.data.changes.find((c: { entityId: string }) => c.entityId === entityId)?.record;
  const dbValue = (column: string, table: string, rowId: string) => pc.db.prepare(`SELECT ${column} AS v FROM ${table} WHERE id = ?`).get(rowId)!.v;
  const waiting = () => Number(pc.db.prepare('SELECT COUNT(*) AS n FROM sync_missing_refs').get()!.n);
  return { pc, push, pulled, dbValue, waiting };
}

describe('Sincronizar con un PC nuevo que no tiene las rutinas del anterior', () => {
  it('guarda el entrenamiento con sus series y devuelve intacta la referencia a la rutina', async () => {
    const { push, pulled, dbValue, waiting } = await phoneFromAnotherPc();
    const [workout, exercise, set, day, machine] = [id(), id(), id(), id(), id()];
    const r = await push(
      op('workouts', workout, { title: 'Pecho', status: 'finished', startedAt: NOW, endedAt: NOW, routineDayId: day }, 3),
      op('workout-exercises', exercise, { workoutId: workout, exerciseId: exerciseId('press-banca-barra'), position: 0, machineId: machine }),
      op('workout-sets', set, { workoutExerciseId: exercise, position: 0, weightValue: 40, weightUnit: 'kg', reps: 10, completed: true }),
    );
    expect(r.summary).toMatchObject({ applied: 3, rejected: 0, conflict: 0 });
    expect(r.results[0].serverRecord.routineDayId).toBe(day);
    expect((await pulled(workout)).routineDayId).toBe(day);
    expect((await pulled(exercise)).machineId).toBe(machine);
    expect(dbValue('routine_day_id', 'workouts', workout)).toBeNull();
    expect(waiting()).toBe(2);
  });

  it('una edición posterior de otro campo no pierde la referencia ni crea un conflicto', async () => {
    const { push, pulled } = await phoneFromAnotherPc();
    const [workout, day] = [id(), id()];
    const base = { title: 'Pecho', status: 'finished', startedAt: NOW, routineDayId: day };
    await push(op('workouts', workout, base));
    await push(op('workouts', workout, { ...base, notes: 'bien' }, 1));
    // Sin partir de la última versión: se fusiona
    expect((await push(op('workouts', workout, { ...base, energy: 7 }, 1))).summary).toMatchObject({ applied: 1, conflict: 0 });
    expect(await pulled(workout)).toMatchObject({ routineDayId: day, energy: 7 });
  });

  it('cuando llega la rutina, el entrenamiento queda enlazado', async () => {
    const { push, pulled, dbValue, waiting } = await phoneFromAnotherPc();
    const [workout, routine, day] = [id(), id(), id()];
    await push(op('workouts', workout, { title: 'Pecho', status: 'finished', startedAt: NOW, routineDayId: day }));
    const r = await push(op('routines', routine, { name: 'Mi rutina' }), op('routine-days', day, { routineId: routine, name: 'Lunes', position: 0 }));
    expect(r.summary).toMatchObject({ applied: 2, rejected: 0 });
    expect(dbValue('routine_day_id', 'workouts', workout)).toBe(day);
    expect((await pulled(workout)).routineDayId).toBe(day);
    expect(waiting()).toBe(0);
  });

  it('quitar la rutina del entrenamiento borra la referencia recordada', async () => {
    const { push, pulled, waiting } = await phoneFromAnotherPc();
    const workout = id();
    await push(op('workouts', workout, { title: 'Pecho', status: 'finished', startedAt: NOW, routineDayId: id() }));
    await push(op('workouts', workout, { routineDayId: null }, 1));
    expect((await pulled(workout)).routineDayId).toBeNull();
    expect(waiting()).toBe(0);
  });

  it('una serie cuyo ejercicio falta se guarda aparte y aparece cuando llega el ejercicio', async () => {
    const { pc, push } = await phoneFromAnotherPc();
    const [workout, exercise, set] = [id(), id(), id()];
    const setOp = op('workout-sets', set, { workoutExerciseId: exercise, position: -1, reps: 10 });
    expect((await push(setOp)).summary).toMatchObject({ applied: 1, rejected: 0 });
    const parked = () => Number(pc.db.prepare('SELECT COUNT(*) AS n FROM sync_parked_operations').get()!.n);
    expect(parked()).toBe(1);
    await push(op('workouts', workout, { title: 'x', status: 'finished', startedAt: NOW }), op('workout-exercises', exercise, { workoutId: workout, exerciseId: exerciseId('press-banca-barra'), position: 0 }));
    expect(parked()).toBe(0);
    expect(pc.db.prepare('SELECT reps FROM workout_sets WHERE id = ?').get(set)).toMatchObject({ reps: 10 });
  });

  it('si junto al ejercicio llega la versión final de la serie, manda ésa y no hay conflicto', async () => {
    const { pc, push } = await phoneFromAnotherPc();
    const [workout, exercise, set] = [id(), id(), id()];
    await push(op('workout-sets', set, { workoutExerciseId: exercise, position: -1, reps: 5 }));
    const r = await push(op('workouts', workout, { title: 'x', status: 'finished', startedAt: NOW }), op('workout-exercises', exercise, { workoutId: workout, exerciseId: exerciseId('press-banca-barra'), position: 0 }), op('workout-sets', set, { workoutExerciseId: exercise, position: 0, reps: 12 }));
    expect(r.summary).toMatchObject({ applied: 3, conflict: 0 });
    expect(pc.db.prepare('SELECT position, reps FROM workout_sets WHERE id = ?').get(set)).toMatchObject({ position: 0, reps: 12 });
    expect(pc.db.prepare('SELECT COUNT(*) AS n FROM sync_parked_operations').get()).toMatchObject({ n: 0 });
  });

  it('los datos no válidos se siguen rechazando, con el motivo en el registro del servidor', async () => {
    const { push } = await phoneFromAnotherPc();
    const r = await push(op('workouts', id(), { title: 'x', startedAt: NOW, energy: 99 }));
    expect(rejectionReasons(r.results)).toEqual({ 'workouts: Datos inválidos (energy)': 1 });
  });

  it('la API normal sigue sin aceptar una rutina inexistente', async () => {
    const { pc } = await phoneFromAnotherPc();
    expect((await pc.call('POST', '/workouts', { title: 'x', startedAt: NOW, routineDayId: id() })).status).toBe(400);
  });
});
