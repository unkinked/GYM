/** Semanas y días en la zona del usuario, peso corporal histórico y rutina editada con rotación (INFORME_QA 22 y sección 4). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setup } from './helpers.js';

afterEach(() => vi.useRealTimers());
type Call = Awaited<ReturnType<typeof setup>>['call'];

async function exercise(call: Call, data: Record<string, unknown> = {}) {
  return String((await call('POST', '/exercises', { name: 'Prueba', loadType: 'external', ...data })).body.data.id);
}
async function session(call: Call, exerciseId: string, startedAt: string, set: Record<string, unknown> = { weightValue: 50, weightUnit: 'kg', reps: 10 }) {
  const w = (await call('POST', '/workouts', { title: 'Sesión', status: 'finished', startedAt, endedAt: new Date(Date.parse(startedAt) + 3600_000).toISOString() })).body.data;
  const we = (await call('POST', '/workout-exercises', { workoutId: w.id, exerciseId, position: 0 })).body.data;
  return (await call('POST', '/workout-sets', { workoutExerciseId: we.id, position: 0, completed: true, ...set })).body.data;
}

describe('fecha local del usuario', () => {
  // Domingo 13-12-2026 a las 21:00 en Bogotá = lunes 14 a las 02:00 UTC
  const SUNDAY_NIGHT = '2026-12-14T02:00:00.000Z';

  it('volumen semanal y resumen por fechas cuentan el domingo por la noche en su semana', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-16T15:00:00Z') });
    const { call } = await setup();
    await session(call, await exercise(call), SUNDAY_NIGHT);
    expect((await call('GET', '/stats/weekly-volume')).body.data.map((x: { week: string }) => x.week)).toEqual(['2026-12-07']);
    const n = async (q: string) => (await call('GET', `/stats/overview?${q}`)).body.data.workouts;
    expect(await n('from=2026-12-07&to=2026-12-13')).toBe(1);
    expect(await n('from=2026-12-14&to=2026-12-20')).toBe(0);
    expect((await call('GET', '/stats/overview?from=ayer')).status).toBe(400);
  });

  it('respeta la zona horaria de las preferencias', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-16T15:00:00Z') });
    const { call } = await setup();
    await call('PUT', '/preferences', { timezone: 'Europe/Madrid' });
    await session(call, await exercise(call), SUNDAY_NIGHT); // lunes 03:00 en Madrid
    expect((await call('GET', '/stats/weekly-volume')).body.data.map((x: { week: string }) => x.week)).toEqual(['2026-12-14']);
    expect((await call('GET', '/stats/overview?from=2026-12-14&to=2026-12-14')).body.data.workouts).toBe(1);
  });
});

it('las series históricas usan el peso corporal de esa fecha, no el actual', async () => {
  const { call } = await setup();
  await call('POST', '/body-measurements', { measuredAt: '2026-06-01T12:00:00.000Z', weightKg: 90 });
  await call('POST', '/body-measurements', { measuredAt: '2026-12-01T12:00:00.000Z', weightKg: 80 });
  const ex = await exercise(call, { loadType: 'bodyweight' });
  const load = async (at: string) => (await session(call, ex, at, { reps: 10 })).effectiveLoadKg;
  expect(await load('2026-07-01T15:00:00.000Z')).toBe(90);
  expect(await load('2026-06-01T11:00:00.000Z')).toBe(90); // medido más tarde ese mismo día
  expect(await load('2026-12-10T15:00:00.000Z')).toBe(80);
  expect(await load('2026-05-01T15:00:00.000Z')).toBe(90); // sin medición previa: la más cercana
});

it('si se cambia el ejercicio de la rutina con una rotación aplicada, la sesión usa el nuevo', async () => {
  const { call } = await setup();
  const r = (await call('POST', '/routines/templates/personal')).body.data;
  const gen = (await call('POST', '/rotations/generate', { routineId: r.routine.id, cycleStart: '2026-12-14', varietyPercent: 100 })).body.data;
  await call('POST', `/rotations/${gen.id}/apply`);
  type Slot = { routineExerciseId: string; exerciseId: string; kind: string };
  const day = gen.plan.weeks[0].days.find((d: { slots: Slot[] }) => d.slots.some((s) => s.kind === 'rotated'));
  const [edited, ...others] = day.slots.filter((s: Slot) => s.kind === 'rotated') as Slot[];
  const nuevo = await exercise(call);
  expect((await call('PATCH', `/routine-exercises/${edited!.routineExerciseId}`, { exerciseId: nuevo })).status).toBe(200);

  const w = (await call('POST', '/workouts/start', { routineDayId: day.routineDayId, startedAt: '2026-12-14T20:00:00.000Z' })).body.data;
  const used = (id: string) => w.exercises.find((e: { routineExerciseId: string }) => e.routineExerciseId === id);
  expect(used(edited!.routineExerciseId).exerciseId).toBe(nuevo);
  expect(used(edited!.routineExerciseId).rotation).toBeUndefined();
  for (const s of others) expect(used(s.routineExerciseId).exerciseId).toBe(s.exerciseId); // el resto del plan sigue vigente
});
