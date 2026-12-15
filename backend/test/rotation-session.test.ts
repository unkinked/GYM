/**
 * La rotación semanal cambia de verdad la sesión (referencia del comportamiento que debe copiar la app):
 * mismo hueco, mismas series, excluidos fuera, fecha local del usuario, y el progreso por ejercicio real.
 */
import { randomUUID as uuid } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cycleWeek, localDate } from '../src/domain/rotation-apply.js';
import { setup } from './helpers.js';

type Slot = { routineExerciseId: string; originalExerciseId: string; exerciseId: string | null; sets: number | null; kind: string; combinedWith?: { exerciseId: string; sets: number } | null };
type Plan = { id: string; plan: { weeks: Array<{ week: number; days: Array<{ routineDayId: string; slots: Slot[] }> }> } };
type Day = { id: string; weekday: number; exercises: Array<{ id: string; exerciseId: string; isActive?: boolean }> };

const CYCLE = '2026-12-14'; // lunes
const MONDAY_15H_BOGOTA = '2026-12-14T15:00:00-05:00';

async function withAppliedPlan(varietyPercent = 100) {
  const t = await setup();
  const routine = (await t.call('POST', '/routines/templates/personal')).body.data as { routine: { id: string }; days: Day[] };
  const routineId = routine.routine.id;
  const gen = (await t.call('POST', '/rotations/generate', { routineId, cycleStart: CYCLE, varietyPercent })).body.data as Plan;
  expect((await t.call('POST', `/rotations/${gen.id}/apply`)).status).toBe(200);
  const daySlots = (week: number, dayId: string) => gen.plan.weeks.find((w) => w.week === week)!.days.find((d) => d.routineDayId === dayId)?.slots ?? [];
  // Un día con al menos un hueco rotado o combinado en la semana 1
  const day = routine.days.find((d) => daySlots(1, d.id).some((s) => s.kind === 'rotated' || s.kind === 'combined'))!;
  expect(day, 'el plan debe rotar algo con varietyPercent alto').toBeTruthy();
  return { ...t, routineId, routine, gen, day, daySlots };
}

describe('rotación aplicada a la sesión', () => {
  it('la sesión usa los ejercicios del plan, conserva hueco y series, y omite excluidos', async () => {
    const { call, day, daySlots } = await withAppliedPlan();
    const slots = daySlots(1, day.id);
    const w = (await call('POST', '/workouts/start', { routineDayId: day.id, startedAt: MONDAY_15H_BOGOTA })).body.data;
    const got = w.exercises.map((e: { routineExerciseId: string; exerciseId: string }) => [e.routineExerciseId, e.exerciseId]);
    const expected: Array<[string, string]> = [];
    for (const s of slots) {
      if (s.kind === 'excluded') continue;
      expected.push([s.routineExerciseId, s.exerciseId!]);
      if (s.kind === 'combined' && s.combinedWith) expected.push([s.routineExerciseId, s.combinedWith.exerciseId]);
    }
    expect(got).toEqual(expected);
    // Posiciones consecutivas y marcas de rotación con las series del plan
    expect(w.exercises.map((e: { position: number }) => e.position)).toEqual(expected.map((_, i) => i));
    for (const e of w.exercises as Array<{ routineExerciseId: string; exerciseId: string; rotation?: { week: number; kind: string; originalExerciseId: string; plannedSets: number } }>) {
      const s = slots.find((x) => x.routineExerciseId === e.routineExerciseId)!;
      if (s.kind === 'stable') { expect(e.rotation).toBeUndefined(); continue; }
      expect(e.rotation).toMatchObject({ week: 1, kind: s.kind, originalExerciseId: s.originalExerciseId });
      expect(e.rotation!.plannedSets).toBe(e.exerciseId === s.exerciseId ? s.sets : s.combinedWith!.sets);
    }
    // Las series totales planificadas del día no cambian respecto a la rutina (combinados reparten, no suman)
    const totalByRe = new Map<string, number>();
    for (const e of w.exercises as Array<{ routineExerciseId: string; rotation?: { plannedSets: number } }>) if (e.rotation) totalByRe.set(e.routineExerciseId, (totalByRe.get(e.routineExerciseId) ?? 0) + e.rotation.plannedSets);
    for (const [re, total] of totalByRe) { const s = slots.find((x) => x.routineExerciseId === re)!; expect(total).toBe(s.sets! + (s.combinedWith?.sets ?? 0)); }
    // Farmer walk nunca aparece en una sesión
    expect(w.exercises.some((e: { exercise: { slug?: string } }) => e.exercise?.slug === 'farmer-walk')).toBe(false);
  });

  it('applyRotation:false o un plan sólo propuesto ⇒ la sesión es la rutina original', async () => {
    const { call, day } = await withAppliedPlan();
    const original = day.exercises.filter((e) => e.isActive !== false && e.exerciseId).map((e) => e.exerciseId);
    const w = (await call('POST', '/workouts/start', { routineDayId: day.id, startedAt: MONDAY_15H_BOGOTA, applyRotation: false })).body.data;
    expect(w.exercises.map((e: { exerciseId: string }) => e.exerciseId)).toEqual(original);
    expect(w.exercises.every((e: { rotation?: unknown }) => e.rotation === undefined)).toBe(true);

    const t = await setup();
    const r = (await t.call('POST', '/routines/templates/personal')).body.data as { routine: { id: string }; days: Day[] };
    await t.call('POST', '/rotations/generate', { routineId: r.routine.id, cycleStart: CYCLE, varietyPercent: 100 }); // propuesto, sin aplicar
    const d = r.days.find((x) => x.exercises.length > 0)!;
    const w2 = (await t.call('POST', '/workouts/start', { routineDayId: d.id, startedAt: MONDAY_15H_BOGOTA })).body.data;
    expect(w2.exercises.map((e: { exerciseId: string }) => e.exerciseId)).toEqual(d.exercises.filter((e) => e.isActive !== false && e.exerciseId).map((e) => e.exerciseId));
  });

  it('semana del ciclo según la fecha local del usuario, no UTC', async () => {
    expect(localDate('2026-12-21T02:00:00Z', 'America/Bogota')).toBe('2026-12-20'); // domingo 21:00 en Bogotá
    expect(cycleWeek(CYCLE, '2026-12-20', 4)).toBe(1);
    expect(cycleWeek(CYCLE, '2026-12-21', 4)).toBe(2);
    expect(cycleWeek(CYCLE, '2027-01-10', 4)).toBe(4);
    expect(cycleWeek(CYCLE, '2027-01-11', 4)).toBeNull();
    expect(cycleWeek(CYCLE, '2026-12-13', 4)).toBeNull();

    const { call, routineId, day } = await withAppliedPlan();
    const cur = async (date: string) => (await call('GET', `/rotations/current?routineId=${routineId}&date=${date}`)).body;
    expect((await cur('2026-12-20')).meta).toMatchObject({ currentWeek: 1, expired: false, date: '2026-12-20' });
    expect((await cur('2026-12-21')).meta).toMatchObject({ currentWeek: 2 });
    expect((await cur('2027-01-11')).meta).toMatchObject({ currentWeek: null, expired: true });
    expect((await cur('2026-12-13')).data).toBeNull();
    expect((await call('GET', `/rotations/current?routineId=${routineId}&date=13-12-2026`)).status).toBe(400);
    // Una sesión el domingo a las 21:00 de Bogotá (lunes en UTC) pertenece aún a la semana 1
    const w = (await call('POST', '/workouts/start', { routineDayId: day.id, startedAt: '2026-12-21T02:00:00Z' })).body.data;
    const marked = w.exercises.filter((e: { rotation?: { week: number } }) => e.rotation);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((e: { rotation: { week: number } }) => e.rotation.week === 1)).toBe(true);
  });

  it('sesión offline con ejercicio rotado: se sincroniza una sola vez y el progreso va al ejercicio real', async () => {
    const { call, deviceId, day, daySlots } = await withAppliedPlan();
    const s = daySlots(1, day.id).find((x) => x.kind === 'rotated')!;
    expect(s).toBeTruthy();
    const w = uuid(), we = uuid(), s1 = uuid(), s2 = uuid();
    const ops = [
      { opId: uuid(), entity: 'workouts', entityId: w, op: 'upsert', data: { routineDayId: day.id, title: 'Sesión rotada', startedAt: '2026-12-14T20:00:00Z', endedAt: '2026-12-14T21:00:00Z', status: 'finished' } },
      { opId: uuid(), entity: 'workout-exercises', entityId: we, op: 'upsert', data: { workoutId: w, exerciseId: s.exerciseId, routineExerciseId: s.routineExerciseId, position: 0 } },
      { opId: uuid(), entity: 'workout-sets', entityId: s1, op: 'upsert', data: { workoutExerciseId: we, position: 0, weightValue: 20, weightUnit: 'kg', reps: 10 } },
      { opId: uuid(), entity: 'workout-sets', entityId: s2, op: 'upsert', data: { workoutExerciseId: we, position: 1, weightValue: 45, weightUnit: 'lb', reps: 8 } },
    ];
    const r1 = await call('POST', '/sync/push', { deviceId, operations: ops });
    expect(r1.body.data.results.map((x: { status: string }) => x.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
    const r2 = await call('POST', '/sync/push', { deviceId, operations: ops }); // reintento tras reabrir la app
    expect(r2.body.data.results.every((x: { status: string }) => x.status === 'duplicate' || x.status === 'applied')).toBe(true);

    const full = (await call('GET', `/workouts/${w}/full`)).body.data;
    expect(full.exercises).toHaveLength(1);
    expect(full.exercises[0].sets).toHaveLength(2);
    expect(full.exercises[0].sets[1]).toMatchObject({ weightValue: 45, weightUnit: 'lb' }); // unidad original conservada
    expect(full.exercises[0].rotation).toMatchObject({ week: 1, kind: 'rotated', originalExerciseId: s.originalExerciseId });

    await call('POST', `/workouts/${w}/recalculate`);
    const rotatedStats = (await call('GET', `/stats/exercises/${s.exerciseId}`)).body.data;
    const originalStats = (await call('GET', `/stats/exercises/${s.originalExerciseId}`)).body.data;
    expect(rotatedStats.history).toHaveLength(1);
    expect(originalStats.history).toHaveLength(0); // el original no hereda el historial del rotado
    const count = (await call('GET', '/workouts?limit=50')).body.data.filter((x: { id: string }) => x.id === w);
    expect(count).toHaveLength(1);
  });
});
