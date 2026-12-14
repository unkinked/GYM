import { describe, it, expect } from 'vitest';
import { randomUUID as uuid } from 'node:crypto';
import { setup } from './helpers.js';
import { exerciseId } from '../src/seed/catalog.js';

type Step = { id: string; phase: string; movementSlug: string | null; durationSeconds: number | null; optional: boolean; countsTowardRecords?: boolean };
type Day = { id: string; weekday: number; exercises: Array<{ id: string; exerciseId: string; setsMin: number; repsMin: number; repsMax: number }> };

async function withRoutine() {
  const t = await setup();
  const routine = (await t.call('POST', '/routines/templates/personal')).body.data as { routine: { id: string }; days: Day[] };
  return { ...t, routine };
}

/** Registra una sesión terminada de press de banca (lunes) con las series indicadas. */
async function benchSession(call: Awaited<ReturnType<typeof setup>>['call'], monday: Day, startedAt: string, sets: Array<{ kg: number; reps: number; rir?: number; type?: string }>, extra: Record<string, unknown> = {}) {
  const w = (await call('POST', '/workouts/start', { routineDayId: monday.id, startedAt })).body.data;
  const bench = w.exercises[0];
  let i = 0;
  for (const s of sets) await call('POST', '/workout-sets', { workoutExerciseId: bench.id, position: i++, setType: s.type ?? 'normal', weightValue: s.kg, weightUnit: 'kg', reps: s.reps, rir: s.rir ?? 2 });
  const end = new Date(Date.parse(startedAt) + 3600_000).toISOString();
  const fin = await call('POST', `/workouts/${w.id}/finish`, { endedAt: end, ...extra });
  expect(fin.status).toBe(200);
  return { workout: w, bench, summary: fin.body.data };
}

describe('calentamiento y vuelta a la calma', () => {
  it('genera por día con enfoque, modos y sin estiramiento estático prolongado', async () => {
    const { call, routine } = await withRoutine();
    const monday = routine.days[0]!;
    const plans: Record<string, { estimatedSeconds: number; steps: Step[]; focus: string[]; joints: string[]; dayType: string }> = {};
    for (const mode of ['quick', 'normal', 'complete']) {
      const r = await call('POST', '/warmups/generate', { routineDayId: monday.id, mode });
      expect(r.status).toBe(200);
      plans[mode] = r.body.data;
    }
    // Lunes (pecho y hombro): enfoque de empuje y articulaciones de hombro/escápula
    expect(plans.quick!.focus[0]).toBe('push');
    expect(plans.quick!.joints).toEqual(expect.arrayContaining(['hombro', 'escapula']));
    expect(plans.quick!.estimatedSeconds).toBeLessThan(plans.normal!.estimatedSeconds);
    expect(plans.normal!.estimatedSeconds).toBeLessThan(plans.complete!.estimatedSeconds);
    for (const p of Object.values(plans)) {
      // Ningún paso del calentamiento es un estiramiento estático (antes del trabajo de fuerza)
      expect(p.steps.some((s) => s.phase === 'static_stretch')).toBe(false);
      expect(p.steps.every((s) => s.countsTowardRecords !== true)).toBe(true);
    }
    // Duración estimada cerca del objetivo del modo (±40 %)
    expect(plans.normal!.estimatedSeconds).toBeGreaterThan(480 * 0.6);
    expect(plans.normal!.estimatedSeconds).toBeLessThan(480 * 1.4);
    // Domingo: descanso sin obligaciones
    const sunday = routine.days[6]!;
    const rest = (await call('POST', '/warmups/generate', { routineDayId: sunday.id })).body.data;
    expect(rest.dayType).toBe('rest');
    expect(rest.steps).toHaveLength(0);
    // Personalizado fuera de rango ⇒ 400
    expect((await call('POST', '/warmups/generate', { routineDayId: monday.id, mode: 'custom', customSeconds: 30 })).status).toBe(400);
    // Vuelta a la calma: estáticos (si se incluyen) ≤ 60 s y opcionales
    const cd = (await call('GET', `/warmups/day/${monday.id}?kind=cooldown`)).body.data;
    expect(cd.steps.length).toBeGreaterThan(0);
    for (const s of cd.steps as Step[]) if (s.phase === 'static_stretch') { expect(s.durationSeconds!).toBeLessThanOrEqual(60); expect(s.optional).toBe(true); }
    // Catálogo global de movimientos, sólo lectura para clientes
    const mv = await call('GET', '/mobility-movements?limit=200');
    expect(mv.body.data.length).toBeGreaterThanOrEqual(30);
    const global = mv.body.data[0]; // el usuario de prueba no ha creado movimientos: todos son del catálogo global
    expect((await call('PATCH', `/mobility-movements/${global.id}`, { name: 'x' })).status).toBe(403);
    expect((await call('DELETE', `/mobility-movements/${global.id}`)).status).toBe(403);
  });

  it('sesión: pasos, reemplazo, repetir, pausa, reanudar, final parcial y tiempo separado', async () => {
    const { call, routine } = await withRoutine();
    const monday = routine.days[0]!;
    const plan = (await call('POST', '/warmups/generate', { routineDayId: monday.id, mode: 'quick', save: true })).body.data;
    expect(plan.id).toBeTruthy();
    const w = (await call('POST', '/workouts/start', { routineDayId: monday.id, startedAt: '2026-12-14T12:00:00Z' })).body.data;
    const sid = uuid();
    const s = await call('POST', '/warmup-sessions/start', { id: sid, planId: plan.id, workoutId: w.id });
    expect(s.status).toBe(201);
    // Reintento del cliente con el mismo id: idempotente
    expect((await call('POST', '/warmup-sessions/start', { id: sid, planId: plan.id, workoutId: w.id })).body.data.id).toBe(sid);
    const steps = s.body.data.steps as Step[];
    const mobility = steps.find((x) => x.phase !== 'approach' && x.movementSlug)!;
    expect((await call('POST', `/warmup-sessions/${sid}/steps/${steps[0]!.id}`, { action: 'done' })).status).toBe(200);
    const rep = await call('POST', `/warmup-sessions/${sid}/steps/${mobility.id}`, { action: 'replace', replacementSlug: 'arm-swings' });
    expect(rep.status).toBe(200);
    expect((await call('POST', `/warmup-sessions/${sid}/steps/${mobility.id}`, { action: 'replace', replacementSlug: 'no-existe' })).status).toBe(404);
    const again = await call('POST', `/warmup-sessions/${sid}/steps/${steps[0]!.id}`, { action: 'repeat' });
    expect(again.body.data.stepStates[0]).toMatchObject({ status: 'pending', repeats: 1 });
    await call('POST', `/warmup-sessions/${sid}/steps/${steps[0]!.id}`, { action: 'skip' });
    expect((await call('POST', `/warmup-sessions/${sid}/pause`)).body.data.status).toBe('paused');
    // Recuperación tras cerrar la app
    expect((await call('GET', '/warmup-sessions/active')).body.data.id).toBe(sid);
    expect((await call('POST', `/warmup-sessions/${sid}/pause`)).status).toBe(409);
    expect((await call('POST', `/warmup-sessions/${sid}/resume`)).body.data.status).toBe('in_progress');
    const fin = await call('POST', `/warmup-sessions/${sid}/finish`);
    expect(fin.body.data.status).toBe('partial');
    expect(fin.body.data.activeSeconds).toBeGreaterThanOrEqual(0);
    // Finalizar dos veces no cambia nada
    expect((await call('POST', `/warmup-sessions/${sid}/finish`)).body.data.version).toBe(fin.body.data.version);
    expect((await call('GET', '/warmup-sessions/active')).body.data).toBeNull();
    // El tiempo de calentamiento se guarda aparte; el calentamiento no suma volumen ni récords
    const wk = (await call('GET', `/workouts/${w.id}`)).body.data;
    expect(wk.warmupSeconds).toBe(fin.body.data.activeSeconds);
    const sum = (await call('POST', `/workouts/${w.id}/finish`, { endedAt: '2026-12-14T13:00:00Z', warmupSeconds: 420, cooldownSeconds: 240 })).body.data;
    expect(sum.validVolumeKg).toBe(0);
    expect(sum.timing).toMatchObject({ warmupSeconds: 420, cooldownSeconds: 240 });
    expect((await call('GET', `/workouts/${w.id}/summary`)).body.data.timing.warmupSeconds).toBe(420);
  });

  it('nueva sesión abandona la anterior abierta y omitir marca todo como saltado', async () => {
    const { call, routine } = await withRoutine();
    const plan = (await call('POST', '/warmups/generate', { routineDayId: routine.days[2]!.id, save: true })).body.data;
    const a = (await call('POST', '/warmup-sessions/start', { planId: plan.id })).body.data;
    const b = (await call('POST', '/warmup-sessions/start', { planId: plan.id })).body.data;
    expect((await call('GET', `/warmup-sessions/${a.id}`)).body.data.status).toBe('abandoned');
    const sk = (await call('POST', `/warmup-sessions/${b.id}/skip`)).body.data;
    expect(sk.status).toBe('skipped');
    expect(sk.stepStates.every((x: { status: string }) => x.status === 'skipped')).toBe(true);
  });

  it('preferencias de calentamiento: fusión parcial y validación', async () => {
    const { call } = await setup();
    const p = (await call('PATCH', '/preferences', { warmup: { defaultMode: 'complete', approach: { maxSets: 2 } } })).body.data;
    expect(p.warmup.defaultMode).toBe('complete');
    expect(p.warmup.approach.maxSets).toBe(2);
    expect(p.warmup.approach.minWorkingKg).toBe(20);
    expect((await call('PATCH', '/preferences', { warmup: { defaultMode: 'eterno' } })).status).toBe(400);
  });
});

describe('series de aproximación', () => {
  it('nunca superan la carga de trabajo y usan cargas disponibles', async () => {
    const { call } = await setup();
    const sc = (await call('POST', '/weight-scales', { name: 'Pecho máquina', unit: 'lb', values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150] })).body.data;
    const ex = exerciseId('press-hombro-maquina');
    const m = (await call('POST', '/machines', { name: 'Press pecho', exerciseId: ex, weightScaleId: sc.id, kind: 'weight_stack' })).body.data;
    const r = (await call('POST', '/approach-sets', { exerciseId: ex, workingWeightValue: 120, workingWeightUnit: 'lb', machineId: m.id })).body.data;
    expect(r.sets.length).toBeGreaterThan(0);
    expect(r.sets.length).toBeLessThanOrEqual(3);
    for (const s of r.sets) {
      expect(s.weightValue).toBeLessThan(120);
      expect(sc.values).toContain(s.weightValue);
      expect(s.available).toBe(true);
    }
    const kgs = r.sets.map((s: { weightKg: number }) => s.weightKg);
    expect([...kgs].sort((a, b) => a - b)).toEqual(kgs);
    // Músculo ya caliente ⇒ menos series; peso corporal ⇒ ninguna
    const warm = (await call('POST', '/approach-sets', { exerciseId: ex, workingWeightValue: 120, workingWeightUnit: 'lb', machineId: m.id, muscleAlreadyWarm: true })).body.data;
    expect(warm.sets.length).toBeLessThan(r.sets.length);
    const bw = (await call('POST', '/approach-sets', { exerciseId: exerciseId('fondos-triceps'), workingWeightValue: 10, workingWeightUnit: 'kg' })).body.data;
    expect(bw.sets).toHaveLength(0);
  });

  it('con barra y discos: barra + pares de discos, por debajo de la carga', async () => {
    const { call } = await setup();
    await call('POST', '/bars', { name: 'Olímpica', weightValue: 20, weightUnit: 'kg', kind: 'olympic' });
    for (const v of [1.25, 2.5, 5, 10, 20]) await call('POST', '/plates', { weightValue: v, weightUnit: 'kg', pairs: 2 });
    const r = (await call('POST', '/approach-sets', { exerciseId: exerciseId('press-banca-barra'), workingWeightValue: 80, workingWeightUnit: 'kg' })).body.data;
    expect(r.sets.length).toBeGreaterThan(0);
    for (const s of r.sets) {
      expect(s.weightKg).toBeLessThan(80);
      expect(s.weightKg).toBeGreaterThanOrEqual(20);
      expect(((s.weightKg - 20) / 2.5) % 1).toBe(0);
    }
  });
});

describe('progresión explicable', () => {
  it('sube peso sólo con datos equivalentes y nunca con molestias', async () => {
    const { call, routine } = await withRoutine();
    const monday = routine.days[0]!;
    const benchRe = monday.exercises[0]!;
    await call('POST', '/bars', { name: 'Olímpica', weightValue: 20, weightUnit: 'kg', kind: 'olympic' });
    await call('POST', '/plates', { weightValue: 1.25, weightUnit: 'kg', pairs: 2 });
    const q = `/progression/exercises/${benchRe.exerciseId}?routineExerciseId=${benchRe.id}`;
    expect((await call('GET', q)).body.data.outcome).toBe('INSUFFICIENT_DATA');
    const top = Array.from({ length: benchRe.setsMin }, () => ({ kg: 60, reps: benchRe.repsMax, rir: 2 }));
    await benchSession(call, monday, '2026-12-07T12:00:00Z', top);
    const s1 = (await call('GET', q)).body.data;
    expect(s1.requiresAcceptance).toBe(true);
    expect(s1.reasons.length).toBeGreaterThan(0);
    expect(['INCREASE_WEIGHT', 'MAINTAIN_WEIGHT']).toContain(s1.outcome);
    if (s1.outcome === 'INCREASE_WEIGHT') expect(s1.suggested.weightKg).toBe(62.5);
    // Fallo no cuenta como récord ni como progreso
    await benchSession(call, monday, '2026-12-10T12:00:00Z', [...top, { kg: 70, reps: 0, type: 'failed_attempt' }]);
    const recs = (await call('GET', `/personal-records?exerciseId=${benchRe.exerciseId}`)).body.data;
    expect(recs.find((r: { recordType: string }) => r.recordType === 'max_weight').value).toBe(60);
    // Molestia registrada ⇒ sin recomendación
    await benchSession(call, monday, '2026-12-12T12:00:00Z', top, { discomfort: true, discomfortNotes: 'hombro' });
    expect((await call('GET', q)).body.data.outcome).toBe('NO_RECOMMENDATION');
    // Otra máquina no se compara con la barra
    const other = (await call('POST', '/machines', { name: 'Otra' })).body.data;
    expect((await call('GET', `${q}&machineId=${other.id}`)).body.data.outcome).toBe('INSUFFICIENT_DATA');
    // Sugerencias del día
    const day = await call('GET', `/progression/suggestions?routineDayId=${monday.id}`);
    expect(day.body.data).toHaveLength(monday.exercises.length);
  });

  it('en definición prioriza mantener y ofrece subir como opción', async () => {
    const { call, routine } = await withRoutine();
    const monday = routine.days[0]!;
    const benchRe = monday.exercises[0]!;
    await call('POST', '/bars', { name: 'Olímpica', weightValue: 20, weightUnit: 'kg', kind: 'olympic' });
    await call('POST', '/plates', { weightValue: 1.25, weightUnit: 'kg', pairs: 2 });
    await call('POST', '/training-phases', { type: 'definicion', name: 'Definición', startDate: '2026-11-01' });
    await call('PATCH', '/preferences', { progression: { mode: 'standard' } });
    const top = Array.from({ length: benchRe.setsMin }, () => ({ kg: 60, reps: benchRe.repsMax, rir: 2 }));
    await benchSession(call, monday, '2026-12-07T12:00:00Z', top);
    await benchSession(call, monday, '2026-12-10T12:00:00Z', top);
    const s = (await call('GET', `/progression/exercises/${benchRe.exerciseId}?routineExerciseId=${benchRe.id}`)).body.data;
    expect(s.outcome).toBe('MAINTAIN_WEIGHT');
    expect(s.option?.outcome).toBe('INCREASE_WEIGHT');
  });
});

describe('rotación 2.0', () => {
  it('varietyPercent, bloquear y regenerar una semana sin tocar las demás ni la rutina', async () => {
    const { call, routine } = await withRoutine();
    const routineId = routine.routine.id;
    const before = (await call('GET', `/routines/${routineId}/full`)).body.data;
    const gen = (await call('POST', '/rotations/generate', { routineId, cycleStart: '2026-12-14', varietyPercent: 40 })).body.data;
    expect(gen.config.varietyPercent).toBe(40);
    expect(gen.lockedWeeks).toEqual([]);
    const locked = (await call('POST', `/rotations/${gen.id}/weeks/2/lock`, { locked: true })).body.data;
    expect(locked.lockedWeeks).toEqual([2]);
    expect((await call('POST', `/rotations/${gen.id}/weeks/2/regenerate`)).status).toBe(409);
    const re = (await call('POST', `/rotations/${gen.id}/weeks/3/regenerate`)).body.data;
    expect(re.plan.weeks[0]).toEqual(gen.plan.weeks[0]);
    expect(re.plan.weeks[1]).toEqual(gen.plan.weeks[1]);
    expect(re.plan.regenerated['3']).toBe(1);
    expect((await call('POST', `/rotations/${gen.id}/weeks/9/regenerate`)).status).toBe(400);
    // Farmer walk sigue excluido y la rutina original no cambia
    const fw = exerciseId('farmer-walk');
    const slots = re.plan.weeks.flatMap((w: { days: Array<{ slots: Array<{ exerciseId: string | null; originalExerciseId: string; kind: string }> }> }) => w.days.flatMap((d) => d.slots));
    expect(slots.some((x: { exerciseId: string | null }) => x.exerciseId === fw)).toBe(false);
    expect(slots.filter((x: { originalExerciseId: string }) => x.originalExerciseId === fw).every((x: { kind: string }) => x.kind === 'excluded')).toBe(true);
    expect((await call('GET', `/routines/${routineId}/full`)).body.data).toEqual(before);
  });

  it('valoraciones: "no me gusta" queda al final y el uso se informa', async () => {
    const { call, routine } = await withRoutine();
    const routineId = routine.routine.id;
    const gen = (await call('POST', '/rotations/generate', { routineId, cycleStart: '2026-12-14', varietyPercent: 100 })).body.data;
    const rotated = gen.plan.weeks.flatMap((w: { days: Array<{ slots: Array<{ kind: string; exerciseId: string; reasonCode?: string }> }> }) => w.days.flatMap((d) => d.slots)).filter((s: { kind: string }) => s.kind === 'rotated');
    expect(rotated.length).toBeGreaterThan(0);
    const victim = rotated[0].exerciseId;
    await call('POST', '/exercise-ratings', { exerciseId: victim, rating: 'dislike', ratedAt: '2026-12-14T10:00:00Z' });
    const gen2 = (await call('POST', '/rotations/generate', { routineId, cycleStart: '2026-12-14', varietyPercent: 100, variant: 0 })).body.data;
    const count = (p: unknown) => JSON.stringify(p).split(victim).length - 1;
    expect(count(gen2.plan)).toBeLessThanOrEqual(count(gen.plan));
    const usage = (await call('GET', '/rotations/usage')).body.data;
    expect(usage.find((u: { exerciseId: string }) => u.exerciseId === victim)).toMatchObject({ rating: 'dislike', timesUsed: 0 });
  });
});

describe('mi gimnasio, estadísticas y exportación', () => {
  it('historial por máquina, captura de escala sin OCR y validación de imagen', async () => {
    const { call, app, tokens } = await withRoutine();
    const m = (await call('POST', '/machines', { name: 'Polea alta', kind: 'cable' })).body.data;
    const st = (await call('POST', '/machine-settings', { machineId: m.id, seatPosition: '4', other: { rodillo: '2' } })).body.data;
    expect(st.other).toEqual({ rodillo: '2' });
    expect((await call('GET', `/machines/${m.id}/history`)).body.data).toEqual([]);
    const cap = (await call('POST', '/scale-captures', { machineId: m.id, proposedUnit: 'lb', proposedValues: [10, 20] })).body.data;
    expect(cap.ocrStatus).toBe('not_available');
    const put = (body: Buffer) => app.inject({ method: 'PUT', url: `/api/v1/scale-captures/${cap.id}/file`, payload: body, headers: { authorization: `Bearer ${tokens.accessToken}`, 'content-type': 'image/png' } });
    expect((await put(Buffer.from('<script>alert(1)</script>'))).statusCode).toBe(400);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const ok = await put(png);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toMatchObject({ hasFile: true, ocrStatus: 'not_available' });
  });

  it('seguimiento corporal sin datos inventados y comparaciones', async () => {
    const { call, routine } = await withRoutine();
    const one = (await call('GET', '/stats/body')).body.data;
    expect(one.measurementsCount).toBe(0);
    expect(one.latest).toBeNull();
    for (const [d, kg] of [['2026-12-01', 80], ['2026-12-03', 79.6], ['2026-12-05', 79.4], ['2026-12-08', 79.2], ['2026-12-10', 79]] as const) {
      await call('POST', '/body-measurements', { measuredAt: `${d}T07:00:00Z`, weightKg: kg, waistCm: 85 });
    }
    const b = (await call('GET', '/stats/body')).body.data;
    expect(b.weight[0].avg7).toBeNull(); // sólo 1 registro en la ventana
    expect(b.weight[2].avg7).toBe(79.67);
    expect(b.weeklyChange.at(-1).changeKg).toBe(-0.57);
    expect(b.waist).toHaveLength(5);
    const monday = routine.days[0]!;
    await benchSession(call, monday, '2026-12-07T12:00:00Z', [{ kg: 60, reps: 8 }]);
    await benchSession(call, monday, '2026-12-14T12:00:00Z', [{ kg: 62.5, reps: 8 }]);
    const cmp = (await call('GET', '/stats/compare?period=last_equivalent')).body.data;
    expect(cmp.current.validVolumeKg).toBe(500);
    expect(cmp.previous.validVolumeKg).toBe(480);
    expect(cmp.strength[0].machineId).toBeNull();
    expect(cmp.notes.join(' ')).toContain('masa muscular');
    expect((await call('GET', '/stats/compare?period=phase_start')).status).toBe(400);
    expect((await call('GET', '/stats/compare?period=custom&from=2026-12-01&to=2026-12-14')).status).toBe(200);
    const ms = (await call('GET', '/stats/muscle-sets?weeks=4')).body.data;
    expect(ms.reduce((a: number, x: { effectiveSets: number }) => a + x.effectiveSets, 0)).toBe(2);
    expect((await call('GET', '/stats/frequency?weeks=4')).body.data.length).toBeGreaterThan(0);
    const rel = (await call('GET', `/stats/relative-strength/${monday.exercises[0]!.exerciseId}`)).body.data;
    expect(rel.points[0].relative).not.toBeNull();
  });

  it('exportación JSON/CSV sólo con datos propios y CSV sin fórmulas', async () => {
    const { call, app, tokens } = await setup();
    await call('POST', '/body-measurements', { measuredAt: '2026-12-01T07:00:00Z', weightKg: 80, notes: '=HYPERLINK("http://x")' });
    const j = (await call('GET', '/export/json')).body;
    expect(j.format).toBe('true-gym-export');
    expect(j.data['body-measurements']).toHaveLength(1);
    expect(j.data.exercises).toHaveLength(0); // el catálogo global no se exporta como propio
    const csv = await app.inject({ method: 'GET', url: '/api/v1/export/csv?type=measurements', headers: { authorization: `Bearer ${tokens.accessToken}` } });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect((await call('GET', '/export/csv?type=otra')).status).toBe(400);
  });
});

describe('sincronización Release 1', () => {
  it('ordena por dependencias, resume rechazos y es idempotente ante reintentos', async () => {
    const { call, deviceId } = await setup();
    const ex = exerciseId('press-banca-barra');
    const w = uuid(), we = uuid(), s1 = uuid(), bad = uuid();
    // Lote enviado en orden inverso (hijos antes que padres) tras una reconexión
    const ops = [
      { opId: uuid(), entity: 'workout-sets', entityId: s1, op: 'upsert', data: { workoutExerciseId: we, position: 0, setType: 'warmup', warmupKind: 'approach', weightValue: 40, weightUnit: 'kg', reps: 4 } },
      { opId: uuid(), entity: 'workout-exercises', entityId: we, op: 'upsert', data: { workoutId: w, exerciseId: ex, position: 0 } },
      { opId: uuid(), entity: 'workouts', entityId: w, op: 'upsert', data: { title: 'Lunes', startedAt: '2026-12-14T12:00:00Z', status: 'in_progress' } },
      { opId: uuid(), entity: 'body-measurements', entityId: bad, op: 'upsert', data: { measuredAt: 'ayer', weightKg: -3 } },
    ];
    const r = (await call('POST', '/sync/push', { deviceId, operations: ops })).body.data;
    expect(r.results.map((x: { entityId: string }) => x.entityId)).toEqual([s1, we, w, bad]);
    expect(r.results.slice(0, 3).every((x: { status: string }) => x.status === 'applied')).toBe(true);
    expect(r.results[3].status).toBe('rejected');
    expect(r.summary).toEqual({ applied: 3, duplicate: 0, conflict: 0, rejected: 1, allApplied: false });
    // Reintento completo (la respuesta se perdió): todo duplicado, sin efectos dobles
    const again = (await call('POST', '/sync/push', { deviceId, operations: ops })).body.data;
    expect(again.summary.applied).toBe(0);
    // Las aplicadas vuelven como duplicadas; la rechazada se vuelve a validar y sigue rechazada (no se oculta)
    expect(again.summary).toEqual({ applied: 0, duplicate: 3, conflict: 0, rejected: 1, allApplied: false });
    expect((await call('GET', `/workout-sets?workoutExerciseId=${we}`)).body.data).toHaveLength(1);
    expect((await call('GET', `/workout-sets/${s1}`)).body.data.warmupKind).toBe('approach');
    // Recursos nuevos por sync
    const sess = uuid();
    const r2 = (await call('POST', '/sync/push', { deviceId, operations: [
      { opId: uuid(), entity: 'exercise-ratings', entityId: uuid(), op: 'upsert', data: { exerciseId: ex, rating: 'like', ratedAt: '2026-12-14T13:00:00Z' } },
      { opId: uuid(), entity: 'warmup-sessions', entityId: sess, op: 'upsert', data: { kind: 'warmup', workoutId: w, status: 'completed', startedAt: '2026-12-14T11:50:00Z', endedAt: '2026-12-14T11:58:00Z', activeSeconds: 480, steps: [], stepStates: [] } },
    ] })).body.data;
    expect(r2.summary.allApplied).toBe(true);
  });

  it('ajuste de máquina nuevo y ejercicio que lo referencia, enviados en orden inverso', async () => {
    const { call, deviceId } = await setup();
    const m = uuid(), ms = uuid(), w = uuid(), we = uuid();
    const r = (await call('POST', '/sync/push', { deviceId, operations: [
      { opId: uuid(), entity: 'workout-exercises', entityId: we, op: 'upsert', data: { workoutId: w, exerciseId: exerciseId('remo-maquina'), position: 0, machineId: m, machineSettingId: ms } },
      { opId: uuid(), entity: 'workouts', entityId: w, op: 'upsert', data: { title: 'Jueves', startedAt: '2026-12-17T12:00:00Z', status: 'in_progress' } },
      { opId: uuid(), entity: 'machine-settings', entityId: ms, op: 'upsert', data: { machineId: m, seatPosition: '3' } },
      { opId: uuid(), entity: 'machines', entityId: m, op: 'upsert', data: { name: 'Remo sentado' } },
    ] })).body.data;
    expect(r.summary).toEqual({ applied: 4, duplicate: 0, conflict: 0, rejected: 0, allApplied: true });
  });
});
