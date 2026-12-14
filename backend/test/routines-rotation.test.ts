import { describe, it, expect } from 'vitest';
import { setup } from './helpers.js';
import { exerciseId } from '../src/seed/catalog.js';

type Slot = { routineExerciseId: string; originalExerciseId: string | null; exerciseId: string | null; sets: number | null; kind: string; combinedWith?: { exerciseId: string; sets: number } | null };
type Plan = { weeks: Array<{ week: number; days: Array<{ routineDayId: string; slots: Slot[] }> }>; stats: { slots: number; targetVariablePerWeek: number } };

describe('rutina personal', () => {
  it('importa la plantilla respetando días, orden y Farmer walk excluido', async () => {
    const { call } = await setup();
    const r = await call('POST', '/routines/templates/personal');
    expect(r.status).toBe(201);
    const { days } = r.body.data;
    expect(days.map((d: { weekday: number }) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(days[0].exercises).toHaveLength(6);
    expect(days[2].exercises).toHaveLength(9);
    expect(days[4].intensity).toBe('light');
    const thu = days[3].exercises;
    const fw = thu.find((e: { exerciseId: string }) => e.exerciseId === exerciseId('farmer-walk'));
    expect(fw.isActive).toBe(false);
    expect(fw.originalText).toContain('Farmer walk');
    expect(thu.some((e: { exerciseId: string; isActive: boolean }) => e.exerciseId === exerciseId('sosten-estatico-mancuernas') && e.isActive)).toBe(true);
    const tue = days[1].exercises.filter((e: { supersetGroup: string | null }) => e.supersetGroup);
    expect(tue).toHaveLength(2);
    // Idempotente
    expect((await call('POST', '/routines/templates/personal')).status).toBe(200);
    // Duplicar
    const dup = await call('POST', `/routines/${r.body.data.routine.id}/duplicate`, { name: 'Copia' });
    expect(dup.status).toBe(201);
    const full = await call('GET', `/routines/${dup.body.data.id}/full`);
    expect(full.body.data.days).toHaveLength(7);
  });
});

describe('rotación', () => {
  it('determinista, conserva series, excluye y respeta proporción', async () => {
    const { call } = await setup();
    const routine = (await call('POST', '/routines/templates/personal')).body.data;
    const routineId = routine.routine.id;
    // Marcar combinable el curl martillo para probar el reparto de series
    await call('POST', '/exercise-preferences', { exerciseId: exerciseId('curl-martillo-mancuernas'), classification: 'combinable' });
    const gen = async (variant = 0) => (await call('POST', '/rotations/generate', { routineId, cycleStart: '2026-12-14', variant })).body.data;
    const a = await gen();
    const b = await gen();
    expect(a.plan).toEqual(b.plan);
    const plan = a.plan as Plan;
    expect(plan.weeks).toHaveLength(4);
    const fw = exerciseId('farmer-walk');
    for (const w of plan.weeks) {
      const slots = w.days.flatMap((d) => d.slots);
      expect(slots.some((s) => s.exerciseId === fw)).toBe(false);
      for (const s of slots) {
        const original = routine.days.flatMap((d: { exercises: Array<{ id: string; setsMin: number }> }) => d.exercises).find((e: { id: string }) => e.id === s.routineExerciseId);
        const total = (s.sets ?? 0) + (s.combinedWith?.sets ?? 0);
        if (s.kind !== 'excluded') expect(total).toBe(original.setsMin);
      }
      const variable = slots.filter((s) => s.kind === 'rotated' || s.kind === 'combined').length;
      expect(variable).toBeLessThanOrEqual(plan.stats.targetVariablePerWeek);
      // Ejercicios principales (primero de cada sección) se mantienen
      const firstMonday = w.days[0]!.slots[0]!;
      expect(firstMonday.kind).toBe('stable');
    }
    const c = await gen(1);
    expect(c.plan).not.toEqual(a.plan);
    // Aplicar y recuperar el ciclo estable
    const applied = await call('POST', `/rotations/${c.id}/apply`);
    expect(applied.body.data.status).toBe('applied');
    const cur = await call('GET', `/rotations/current?routineId=${routineId}`);
    expect(cur.body.data.id).toBe(c.id);
  });

  it('no recomienda automáticamente ante molestias', async () => {
    const { call } = await setup();
    const r = await call('POST', '/rotations/substitute', { exerciseId: exerciseId('press-banca-barra'), reason: 'discomfort' });
    expect(r.body.data.autoRecommended).toBe(false);
    expect(r.body.data.warning).toBeTruthy();
    const busy = await call('POST', '/rotations/substitute', { exerciseId: exerciseId('press-banca-barra'), reason: 'equipment_busy' });
    expect(busy.body.data.autoRecommended).toBe(true);
    expect(busy.body.data.candidates.map((c: { exerciseId: string }) => c.exerciseId)).toContain(exerciseId('press-banca-mancuernas'));
  });
});

describe('flujo de entrenamiento', () => {
  it('onboarding sin datos obligatorios, sesión, pausa, final y récords', async () => {
    const { call } = await setup();
    const prof = await call('PUT', '/profile', { heightCm: 178, goal: 'definicion', targetDate: '2027-01-01' });
    expect(prof.status).toBe(200);
    expect(prof.body.data.heightCm).toBe(178);
    expect(prof.body.data.birthDate).toBeNull();
    const prefs = await call('GET', '/preferences');
    expect(prefs.body.data.timezone).toBe('America/Bogota');
    const routine = (await call('POST', '/routines/templates/personal')).body.data;
    const monday = routine.days[0];
    const w = (await call('POST', '/workouts/start', { routineDayId: monday.id, startedAt: '2026-12-14T12:00:00Z' })).body.data;
    expect(w.exercises).toHaveLength(6);
    expect((await call('GET', '/workouts/active')).body.data.id).toBe(w.id);
    const bench = w.exercises[0];
    await call('POST', '/workout-sets', { workoutExerciseId: bench.id, position: 0, setType: 'warmup', weightValue: 20, weightUnit: 'kg', reps: 10 });
    const s1 = await call('POST', '/workout-sets', { workoutExerciseId: bench.id, position: 1, weightValue: 70, weightUnit: 'kg', reps: 6, rir: 2 });
    expect(s1.body.data).toMatchObject({ weightKg: 70, effectiveLoadKg: 70, loadType: 'barbell' });
    await call('POST', '/workout-sets', { workoutExerciseId: bench.id, position: 2, setType: 'failed_attempt', weightValue: 80, weightUnit: 'kg', reps: 0 });
    const pause = await call('POST', `/workouts/${w.id}/pause`);
    expect(pause.body.data.status).toBe('paused');
    expect((await call('POST', `/workouts/${w.id}/resume`)).body.data.status).toBe('in_progress');
    const fin = await call('POST', `/workouts/${w.id}/finish`, { endedAt: '2026-12-14T13:00:00Z', energy: 7, fatigue: 4, difficulty: 6 });
    expect(fin.body.data).toMatchObject({ completedSets: 1, warmupSets: 1, failedAttempts: 1, validVolumeKg: 420, totalReps: 6 });
    expect(fin.body.data.newRecords.some((r: { recordType: string; value: number }) => r.recordType === 'max_weight' && r.value === 70)).toBe(true);
    expect(fin.body.data.routineCompliance).toBe(Math.round((1 / 21) * 100) / 100); // lunes: 4+3+3+4+4+3 series mínimas; regla compartida: 2 decimales
    // Editar sesión anterior y recalcular
    await call('PATCH', `/workout-sets/${s1.body.data.id}`, { reps: 8 });
    const rec = await call('POST', `/workouts/${w.id}/recalculate`);
    expect(rec.body.data.validVolumeKg).toBe(560);
    const stats = await call('GET', `/stats/exercises/${bench.exerciseId}`);
    expect(stats.body.data.history).toHaveLength(1);
    const ov = await call('GET', '/stats/overview');
    expect(ov.body.data.workouts).toBe(1);
  });

  it('control optimista por versión en PATCH', async () => {
    const { call } = await setup();
    const g = (await call('POST', '/gyms', { name: 'A' })).body.data;
    expect((await call('PATCH', `/gyms/${g.id}`, { name: 'B' }, { 'if-match': '1' })).status).toBe(200);
    const stale = await call('PATCH', `/gyms/${g.id}`, { name: 'C' }, { 'if-match': '1' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('sugerencia de peso usa la escala configurada', async () => {
    const { call } = await setup();
    const sc = (await call('POST', '/weight-scales', { name: 'Polea', unit: 'lb', values: [10, 25, 40, 55, 70, 85, 100, 115, 130] })).body.data;
    const s = await call('POST', '/weights/suggest', { targetKg: 50, weightScaleId: sc.id, direction: 'down' });
    expect(s.body.data).toMatchObject({ value: 100, unit: 'lb' });
    const b = await call('POST', '/weights/barbell', { bar: { value: 20, unit: 'kg' }, platesPerSide: [{ value: 20, unit: 'kg' }, { value: 5, unit: 'kg' }] });
    expect(b.body.data.totalKg).toBe(70);
  });
});
