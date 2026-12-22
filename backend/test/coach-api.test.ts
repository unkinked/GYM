/** RC6 · Rutas del coach, adaptador de IA con proveedor SIMULADO (sin red) y recoveryLogs sin valores inventados. */
import { randomUUID as uuid } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { CoachProviderError, coachAiFromConfig, groqProvider, type CoachAiProvider } from '../src/modules/coach-ai.js';
import { setup } from './helpers.js';

type Day = { id: string; exercises: Array<{ id: string; exerciseId: string; setsMin: number; repsMin: number; repsMax: number }> };

/** Proveedor simulado: registra lo que se le enviaría y responde lo que el caso necesite. */
function fakeProvider(reply: (n: number) => string | Promise<string>) {
  const sent: Array<{ system: string; user: string }> = [];
  const p: CoachAiProvider = { name: 'fake', complete: async ({ system, user }) => { sent.push({ system, user }); return reply(sent.length); } };
  return { p, sent };
}
const okReply = (propuestas: unknown[] = []) => JSON.stringify({ explicacion: 'Mantienes la carga porque faltó registrar el esfuerzo real de las series.', propuestas });
const req = (extra: Record<string, unknown> = {}) => ({ kind: 'next_session', outcome: 'MAINTAIN_WEIGHT', codes: ['TOP_OF_RANGE', 'NO_RELIABLE_EFFORT'], uncertainty: 'high', allowedChanges: ['minRirForIncrease', 'bulkPriority'], ...extra });

async function withBench(opts: Parameters<typeof setup>[0] = {}) {
  const t = await setup(opts);
  const routine = (await t.call('POST', '/routines/templates/personal')).body.data as { days: Day[] };
  const monday = routine.days[0]!;
  await t.call('POST', '/bars', { name: 'Olímpica', weightValue: 20, weightUnit: 'kg', kind: 'olympic' });
  await t.call('POST', '/plates', { weightValue: 1.25, weightUnit: 'kg', pairs: 2 });
  const session = async (startedAt: string, rir: number | null, extra: Record<string, unknown> = {}) => {
    const bench = monday.exercises[0]!;
    const w = (await t.call('POST', '/workouts/start', { routineDayId: monday.id, startedAt })).body.data;
    for (let i = 0; i < bench.setsMin; i++) await t.call('POST', '/workout-sets', { workoutExerciseId: w.exercises[0].id, position: i, setType: 'normal', weightValue: 60, weightUnit: 'kg', reps: bench.repsMax, rir });
    expect((await t.call('POST', `/workouts/${w.id}/finish`, { endedAt: new Date(Date.parse(startedAt) + 3600_000).toISOString(), ...extra })).status).toBe(200);
    return w;
  };
  return { ...t, monday, bench: monday.exercises[0]!, session };
}

describe('coach · rutas de sugerencia', () => {
  it('próxima sesión: sin RIR no sube; con RIR sí; contexto de carga reciente opcional; nada se aplica solo', async () => {
    const { call, bench, monday, session } = await withBench({ coachAiProvider: null });
    await session('2026-12-07T12:00:00Z', null);
    const body = { exerciseId: bench.exerciseId, routineExerciseId: bench.id };
    const noRir = (await call('POST', '/coach/next-session', body)).body.data;
    expect(noRir).toMatchObject({ kind: 'next_session', outcome: 'MAINTAIN_WEIGHT', requiresAcceptance: true, autoApply: false });
    expect(noRir.codes).toContain('NO_RELIABLE_EFFORT');
    expect(noRir.option.outcome).toBe('INCREASE_WEIGHT');
    expect(noRir.context.declaredFatigue).toBeNull();

    await session('2026-12-10T12:00:00Z', 2);
    const recentLoad = [{ slug: 'pecho', hours: 30, sets: 12, score: 8, level: 'Alta' }];
    const withRir = (await call('POST', '/coach/next-session', { ...body, recentLoad })).body.data;
    expect(withRir.outcome).toBe('INCREASE_WEIGHT');
    expect(withRir.suggested).toMatchObject({ weightValue: 62.5, weightUnit: 'kg' });
    // Día completo
    const day = await call('POST', '/coach/next-session', { routineDayId: monday.id });
    expect(day.status).toBe(200);
    expect(day.body.data).toHaveLength(monday.exercises.length);
    // Nada cambió en la rutina ni en las preferencias
    const prefs = (await call('GET', '/preferences')).body.data;
    expect(prefs.progression.minRirForIncrease).toBe(1);
    // Validación estricta: campos desconocidos o fuera de rango ⇒ 400
    expect((await call('POST', '/coach/next-session', { ...body, notes: 'hombro' })).status).toBe(400);
    expect((await call('POST', '/coach/next-session', { ...body, recentLoad: [{ slug: 'pecho', hours: 500, sets: 1, level: 'Alta' }] })).status).toBe(400);
    expect((await call('POST', '/coach/next-session', {})).status).toBe(400);
  });

  it('próxima serie: lee las series del entrenamiento en curso o las que envía la app', async () => {
    const { call, monday, bench } = await withBench({ coachAiProvider: null });
    const w = (await call('POST', '/workouts/start', { routineDayId: monday.id, startedAt: '2026-12-14T12:00:00Z' })).body.data;
    const we = w.exercises[0].id;
    const sid = uuid();
    await call('POST', '/workout-sets', { id: sid, workoutExerciseId: we, position: 0, setType: 'normal', weightValue: 60, weightUnit: 'kg', reps: bench.repsMin + 1, rir: 2 });
    const s = (await call('POST', '/coach/next-set', { workoutExerciseId: we })).body.data;
    expect(s).toMatchObject({ kind: 'next_set', action: 'REPEAT', setNumber: 2, suggested: { weightValue: 60, weightUnit: 'kg' }, autoApply: false });
    // La app va por delante (offline): manda sus series en lb, una duplicada
    const local = { id: 'l1', setType: 'normal', weightValue: 135, weightUnit: 'lb', weightKg: 61.23, reps: 3, rir: 0, rpe: null, completed: true, verificationStatus: 'verified' };
    const off = (await call('POST', '/coach/next-set', { exerciseId: bench.exerciseId, routineExerciseId: bench.id, todaySets: [local, local] })).body.data;
    expect(off.codes).toEqual(expect.arrayContaining(['DUPLICATES_IGNORED', 'BELOW_MIN']));
    expect(off.setNumber).toBe(2);
    expect(off.action).toBe('REDUCE_LOAD');
    expect(off.suggested.weightKg).toBeLessThan(61.23);
    expect((await call('POST', '/coach/next-set', {})).status).toBe(400);
    expect((await call('POST', '/coach/next-set', { exerciseId: bench.exerciseId, todaySets: [{ ...local, notes: 'x' }] })).status).toBe(400);
  });

  it('exige autenticación', async () => {
    const { app } = await setup({ coachAiProvider: null });
    for (const [method, url] of [['POST', '/api/v1/coach/next-session'], ['POST', '/api/v1/coach/next-set'], ['GET', '/api/v1/coach/ai/status'], ['PUT', '/api/v1/coach/ai/consent'], ['POST', '/api/v1/coach/ai/explain']] as const) {
      expect((await app.inject({ method, url, payload: method === 'GET' ? undefined : {} })).statusCode).toBe(401);
    }
  });
});

describe('coach · IA opcional (proveedor simulado)', () => {
  it('desactivada por defecto: respuesta local sin llamar al proveedor', async () => {
    const f = fakeProvider(() => okReply());
    const { call } = await setup({ coachAiProvider: f.p });
    const st = (await call('GET', '/coach/ai/status')).body.data;
    expect(st).toMatchObject({ enabled: false, consent: false, available: false });
    const r = (await call('POST', '/coach/ai/explain', req())).body.data;
    expect(r).toMatchObject({ source: 'local', fallbackReason: 'disabled', proposals: [], requiresConfirmation: true });
    expect(r.explanation).toMatch(/RIR/);
    expect(f.sent).toHaveLength(0);
    // Sin clave (sin proveedor)
    const nokey = await setup({ coachAiProvider: null, config: { COACH_AI_ENABLED: 'true' } });
    expect((await nokey.call('POST', '/coach/ai/explain', req())).body.data.fallbackReason).toBe('no_key');
  });

  it('exige consentimiento; envía sólo códigos y opciones; las propuestas nunca se aplican solas', async () => {
    const f = fakeProvider(() => okReply([{ clave: 'minRirForIncrease', valor: 2, motivo: 'Exigir más margen antes de subir.' }]));
    const { call, tmp } = await setup({ coachAiProvider: f.p, config: { COACH_AI_ENABLED: 'true' } });
    expect((await call('POST', '/coach/ai/explain', req())).body.data.fallbackReason).toBe('no_consent');
    expect(f.sent).toHaveLength(0);
    const c = (await call('PUT', '/coach/ai/consent', { consent: true })).body.data;
    expect(c).toMatchObject({ consent: true, available: true });
    expect(existsSync(join(tmp, 'server', 'coach-ai.json'))).toBe(true);

    const r = (await call('POST', '/coach/ai/explain', req())).body.data;
    expect(r).toMatchObject({ source: 'ai', provider: 'fake', fallbackReason: null, requiresConfirmation: true });
    expect(r.proposals).toEqual([{ key: 'minRirForIncrease', value: 2, current: 1, reason: 'Exigir más margen antes de subir.', apply: { method: 'PATCH', path: '/api/v1/preferences', body: { progression: { minRirForIncrease: 2 } } } }]);
    expect((await call('GET', '/preferences')).body.data.progression.minRirForIncrease).toBe(1); // no aplicado

    // Privacidad: el mensaje enviado no contiene identificadores, pesos, notas ni medidas
    const user = f.sent[0]!.user;
    expect(user).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i);
    expect(user).not.toMatch(/\d+(\.\d+)?\s*(kg|lb)\b/i);
    expect(Object.keys(JSON.parse(user)).sort()).toEqual(['codigos', 'incertidumbre', 'opcionesPermitidas', 'resultado', 'tipo']);
    // La petición también es estricta: no admite datos extra
    expect((await call('POST', '/coach/ai/explain', req({ notes: 'me duele el hombro' }))).status).toBe(400);
    expect((await call('POST', '/coach/ai/explain', req({ weightKg: 60 }))).status).toBe(400);
    expect((await call('POST', '/coach/ai/explain', req({ codes: ['INVENTADO'] }))).status).toBe(400);

    // Revocar el consentimiento corta el envío
    await call('PUT', '/coach/ai/consent', { consent: false });
    expect((await call('POST', '/coach/ai/explain', req())).body.data.fallbackReason).toBe('no_consent');
    expect(JSON.parse(readFileSync(join(tmp, 'server', 'coach-ai.json'), 'utf8')).users).toBeTypeOf('object');
  });

  it('respuestas inválidas ⇒ explicación local (JSON roto, clave no permitida, fuera de rango, cifras de carga, enlaces)', async () => {
    const bad = [
      'no es json',
      JSON.stringify({ propuestas: [] }),
      JSON.stringify({ explicacion: 7 }),
      JSON.stringify({ explicacion: 'Sube a 62.5 kg la próxima vez.', propuestas: [] }),
      JSON.stringify({ explicacion: 'Mira https://ejemplo.com', propuestas: [] }),
    ];
    const f = fakeProvider((n) => bad[n - 1]!);
    const { call } = await setup({ coachAiProvider: f.p, config: { COACH_AI_ENABLED: 'true', COACH_AI_PER_MINUTE: 60 } });
    await call('PUT', '/coach/ai/consent', { consent: true });
    for (let i = 0; i < bad.length; i++) {
      const r = (await call('POST', '/coach/ai/explain', req({ uncertainty: ['low', 'medium', 'high'][i % 3], codes: ['TOP_OF_RANGE', 'NO_RELIABLE_EFFORT', 'SINGLE_SESSION'].slice(0, 1 + (i % 3)).concat(i > 2 ? ['MIXED_UNITS'] : []).concat(i > 4 ? ['LIGHT_DAY'] : []) }))).body.data;
      expect(r, `respuesta ${i}`).toMatchObject({ source: 'local', fallbackReason: 'invalid_response', proposals: [] });
    }
    expect(f.sent).toHaveLength(bad.length);
  });

  it('una propuesta no permitida se descarta sin perder la explicación', async () => {
    const bad = [
      { clave: 'enabled', valor: 0, motivo: 'x' },
      { clave: 'fatigueBlockThreshold', valor: 8, motivo: 'no está en allowedChanges' },
      { clave: 'minRirForIncrease', valor: 9, motivo: 'fuera de rango' },
      { clave: 'minRirForIncrease', valor: 2, motivo: 'Mira https://ejemplo.com' },
    ];
    const f = fakeProvider(() => okReply(bad));
    const { call } = await setup({ coachAiProvider: f.p, config: { COACH_AI_ENABLED: 'true' } });
    await call('PUT', '/coach/ai/consent', { consent: true });
    // La app pide sólo explicación (allowedChanges vacío): antes cualquier propuesta anulaba la respuesta
    for (const allowedChanges of [[], ['minRirForIncrease', 'bulkPriority']]) {
      const r = (await call('POST', '/coach/ai/explain', req({ allowedChanges }))).body.data;
      expect(r).toMatchObject({ source: 'ai', fallbackReason: null, proposals: [] });
      expect(r.explanation).toMatch(/Mantienes la carga/);
    }
  });

  it('Groq: pide el esquema estricto, reintenta en JSON simple y distingue clave, modelo y red', async () => {
    const seen: Array<{ model: string; response_format: { type: string } }> = [];
    let answer: (n: number) => Response = () => new Response('{}', { status: 500 });
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => { seen.push(JSON.parse(init.body)); return answer(seen.length); });
    try {
      const good = () => new Response(JSON.stringify({ choices: [{ message: { content: okReply() } }] }));
      const run = async (reply: typeof answer) => {
        seen.length = 0;
        answer = reply;
        const t = await setup({ coachAiProvider: groqProvider('clave-de-prueba', 'openai/gpt-oss-20b'), config: { COACH_AI_ENABLED: 'true' } });
        await t.call('PUT', '/coach/ai/consent', { consent: true });
        return (await t.call('POST', '/coach/ai/explain', req({ allowedChanges: [] }))).body.data;
      };
      expect(await run(good)).toMatchObject({ source: 'ai', provider: 'groq' });
      expect(seen.map((s) => s.response_format.type)).toEqual(['json_schema']);
      expect(await run((n) => (n === 1 ? new Response('{}', { status: 400 }) : good()))).toMatchObject({ source: 'ai' });
      expect(seen.map((s) => s.response_format.type)).toEqual(['json_schema', 'json_object']);
      expect((await run(() => new Response('{}', { status: 401 }))).fallbackReason).toBe('invalid_key');
      expect((await run(() => new Response('{}', { status: 404 }))).fallbackReason).toBe('model_unavailable');
      expect((await run(() => new Response('{}', { status: 500 }))).fallbackReason).toBe('provider_error');
      expect((await run(() => { throw new TypeError('fetch failed'); })).fallbackReason).toBe('network');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('un .env con el modelo que Groq retiró usa su sustituto', () => {
    const cfg = loadConfig({ GROQ_API_KEY: 'clave-de-prueba', COACH_AI_ENABLED: 'true', COACH_AI_MODEL: 'llama-3.1-8b-instant', SERVER_DATA_DIR: join(tmpdir(), uuid()) });
    expect(coachAiFromConfig(cfg).status('u').model).toBe('openai/gpt-oss-20b');
  });

  it('cuota agotada (429) ⇒ local y espera sin volver a llamar', async () => {
    let mode: 'quota' | 'ok' | 'hang' = 'quota';
    const f = fakeProvider(() => {
      if (mode === 'quota') throw new CoachProviderError('quota', 120);
      if (mode === 'hang') return new Promise<string>(() => {});
      return okReply();
    });
    const { call } = await setup({ coachAiProvider: f.p, config: { COACH_AI_ENABLED: 'true', COACH_AI_TIMEOUT_MS: 1000, COACH_AI_PER_MINUTE: 3 } });
    await call('PUT', '/coach/ai/consent', { consent: true });
    expect((await call('POST', '/coach/ai/explain', req())).body.data.fallbackReason).toBe('quota');
    mode = 'ok';
    expect((await call('POST', '/coach/ai/explain', req())).body.data.fallbackReason).toBe('quota'); // en espera
    expect(f.sent).toHaveLength(1);
    expect((await call('GET', '/coach/ai/status')).body.data.cooldownUntil).not.toBeNull();
  });

  it('tiempo de espera, límite por minuto y duplicados', async () => {
    let hang = true;
    const f = fakeProvider(() => (hang ? new Promise<string>(() => {}) : okReply()));
    const { call } = await setup({ coachAiProvider: f.p, config: { COACH_AI_ENABLED: 'true', COACH_AI_TIMEOUT_MS: 1000, COACH_AI_PER_MINUTE: 3 } });
    await call('PUT', '/coach/ai/consent', { consent: true });
    const t0 = Date.now();
    expect((await call('POST', '/coach/ai/explain', req())).body.data).toMatchObject({ source: 'local', fallbackReason: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(5000);
    hang = false;
    const a = (await call('POST', '/coach/ai/explain', req({ uncertainty: 'medium' }))).body.data;
    const b = (await call('POST', '/coach/ai/explain', req({ uncertainty: 'medium' }))).body.data; // duplicada
    expect(a).toMatchObject({ source: 'ai', cached: false });
    expect(b).toMatchObject({ source: 'ai', cached: true });
    expect(f.sent).toHaveLength(2);
    expect((await call('POST', '/coach/ai/explain', req({ uncertainty: 'low' }))).body.data.source).toBe('ai');
    expect((await call('POST', '/coach/ai/explain', req({ uncertainty: 'low', codes: ['WITHIN_RANGE'] }))).body.data.fallbackReason).toBe('rate_limited');
    expect(f.sent).toHaveLength(3);
  });
});

describe('recoveryLogs · valores ausentes', () => {
  it('lo no registrado queda null (no 0) y sobrevive a sincronizaciones parciales y repetidas', async () => {
    const { call, deviceId } = await setup({ coachAiProvider: null });
    const id = uuid();
    const op1 = { opId: uuid(), entity: 'recovery-logs', entityId: id, op: 'upsert', baseVersion: null, data: { date: '2026-12-20', sleepHours: 7.5 } };
    expect((await call('POST', '/sync/push', { deviceId, operations: [op1] })).body.data.results[0].status).toBe('applied');
    expect((await call('POST', '/sync/push', { deviceId, operations: [op1] })).body.data.results[0].status).toBe('duplicate');
    const op2 = { opId: uuid(), entity: 'recovery-logs', entityId: id, op: 'upsert', baseVersion: 1, data: { energy: 6 } };
    expect((await call('POST', '/sync/push', { deviceId, operations: [op2] })).body.data.results[0].status).toBe('applied');
    const pull = (await call('GET', '/sync/pull?cursor=0&limit=2000')).body.data.changes.filter((c: { entityId: string }) => c.entityId === id);
    const rec = pull.at(-1).record;
    expect(rec).toMatchObject({ date: '2026-12-20', sleepHours: 7.5, energy: 6, fatigue: null, sleepQuality: null, stress: null, discomfort: null, notes: null });
    expect(rec.discomfortAreas).toEqual([]);
    expect((await call('GET', '/recovery-logs')).body.data).toHaveLength(1);
  });
});
