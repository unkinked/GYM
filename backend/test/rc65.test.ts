/** RC6.5 · Varias personas, músculos sentidos, peso por serie y preguntas abiertas. */
import { randomUUID as id } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { planLoad, type AdvisorInput, type AdvisorSet } from '../../shared/logic/load-advisor.js';
import { setAccess } from '../src/modules/auth.js';
import { addPerson, listPeople, scopeIds, unscopeIds } from '../src/modules/people.js';
import { adminKey } from '../src/modules/server-host.js';
import { setup } from './helpers.js';

const NOW = '2026-12-23T18:00:00.000Z';
const GYM = '40000000-0000-4000-8000-000000000001';
const PROFILE = '00000000-0000-4000-8000-000000000001';
const MUSCLE = '10000000-0000-4000-8000-000000000001';
const EXERCISE = '30000000-0000-4000-8000-000000000001';
const op = (entity: string, entityId: string, data: Record<string, unknown>) => ({ opId: id(), entity, entityId, op: 'upsert', baseVersion: null, data });

type Pc = Awaited<ReturnType<typeof setup>>;
const signIn = (pc: Pc, username: string, password: string, deviceId = id()) =>
  pc.app.inject({ method: 'POST', url: '/api/v1/auth/sign-in', payload: { username, password, deviceId, deviceName: 'Otro' } });
async function phone(pc: Pc, personId: string) {
  const deviceId = id();
  setAccess(pc.db, personId, 'mate', 'clave-de-prueba');
  const paired = await signIn(pc, 'Mate', 'clave-de-prueba', deviceId);
  const tokens = paired.json().data;
  const call = async (method: string, url: string, payload?: unknown) => {
    const r = await pc.app.inject({ method: method as 'GET', url: `/api/v1${url}`, payload: payload as never, headers: { authorization: `Bearer ${tokens.accessToken}` } });
    return { status: r.statusCode, body: r.json() };
  };
  return { deviceId, call, tokens };
}
const template = (name: string) => [
  op('muscles', MUSCLE, { slug: `pecho-${MUSCLE.slice(0, 4)}`, name: 'Pecho', region: 'torso' }),
  op('exercises', EXERCISE, { name: 'Press de prueba', slug: 'press-de-prueba-x' }),
  op('profiles', PROFILE, { name, heightCm: name === 'Dueño' ? 178 : 165 }),
  op('gyms', GYM, { name: `Gym de ${name}` }),
];

describe('hasta tres personas en el mismo servidor', () => {
  it('las plantillas con los mismos identificadores no chocan y nadie ve los datos de otro', async () => {
    const pc = await setup();
    const mate = await phone(pc, addPerson(pc.db, 'Compañero').id);
    const own = (await pc.call('POST', '/sync/push', { deviceId: pc.deviceId, operations: template('Dueño') })).body.data;
    expect(own.results.filter((r: { status: string }) => r.status === 'rejected')).toEqual([]);

    const w = id(); const we = id();
    const r = (await mate.call('POST', '/sync/push', { deviceId: mate.deviceId, operations: [
      ...template('Compañero'),
      op('workouts', w, { title: 'Pecho', status: 'finished', startedAt: NOW }),
      op('workout-exercises', we, { workoutId: w, exerciseId: EXERCISE, position: 0 }),
      op('workout-sets', id(), { workoutExerciseId: we, position: 0, weightValue: 40, weightUnit: 'kg', reps: 10, completed: true }),
    ] })).body.data;
    expect(r.results.filter((x: { status: string }) => x.status !== 'applied')).toEqual([]);
    expect(r.results.map((x: { entityId: string }) => x.entityId)).toContain(GYM); // el teléfono recibe su identificador original

    expect((await mate.call('GET', `/gyms/${GYM}`)).body.data).toMatchObject({ id: GYM, name: 'Gym de Compañero' });
    expect((await pc.call('GET', `/gyms/${GYM}`)).body.data).toMatchObject({ id: GYM, name: 'Gym de Dueño' });
    expect((await mate.call('GET', '/profile')).body.data.heightCm).toBe(165);
    expect((await pc.call('GET', '/profile')).body.data.heightCm).toBe(178);
    expect((await pc.call('GET', `/workouts/${w}`)).status).toBe(404);
    const seen = JSON.stringify((await pc.call('GET', '/sync/pull?limit=500')).body.data);
    expect(seen).not.toContain('Compañero');
    expect(JSON.stringify((await mate.call('GET', '/sync/pull?limit=500')).body.data)).not.toContain('Dueño');
    expect(listPeople(pc.db).map((p) => [p.name, p.owner, p.workouts])).toEqual([['Tú', true, 0], ['Compañero', false, 1]]);
  });

  it('admite tres como máximo y un teléfono no puede cambiar de persona', async () => {
    const pc = await setup();
    const second = addPerson(pc.db, 'B').id;
    addPerson(pc.db, 'C');
    expect(() => addPerson(pc.db, 'D')).toThrow(/3 personas/);
    setAccess(pc.db, second, 'b.uno', 'clave-de-prueba');
    expect((await signIn(pc, 'b.uno', 'clave-de-prueba', pc.deviceId)).statusCode).toBe(409);
  });

  it('entra con usuario y contraseña, bloquea tras cinco fallos y cambiarla cierra sus sesiones', async () => {
    const pc = await setup();
    const mate = addPerson(pc.db, 'B').id;
    expect((await signIn(pc, 'b.uno', 'clave-de-prueba')).statusCode).toBe(401);
    setAccess(pc.db, mate, 'b.uno', 'clave-de-prueba');
    expect(JSON.stringify(pc.db.prepare('SELECT * FROM users').all())).not.toContain('clave-de-prueba');
    const first = (await signIn(pc, ' B.UNO ', 'clave-de-prueba')).json().data;
    expect(first.userId).toBe(mate);
    const me = (token: string) => pc.app.inject({ method: 'GET', url: '/api/v1/auth/devices', headers: { authorization: `Bearer ${token}` } });
    expect((await me(first.accessToken)).statusCode).toBe(200);

    setAccess(pc.db, mate, 'b.uno', 'otra-clave-nueva');
    expect((await me(first.accessToken)).statusCode).toBe(401);
    expect((await pc.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: first.refreshToken } })).statusCode).toBe(401);
    expect((await pc.call('GET', '/auth/devices')).status).toBe(200); // el dueño sigue dentro
    expect(() => setAccess(pc.db, String(pc.tokens.userId), 'b.uno', 'clave-de-prueba')).toThrow(/ya existe/);

    // Mismo mensaje para usuario inexistente y contraseña errónea
    const wrong = await signIn(pc, 'b.uno', 'mala');
    expect(wrong.json().error.message).toBe((await signIn(pc, 'nadie', 'mala')).json().error.message);
    for (let i = 0; i < 4; i++) await signIn(pc, 'b.uno', 'mala');
    expect((await signIn(pc, 'b.uno', 'otra-clave-nueva')).statusCode).toBe(429);
    pc.db.prepare("UPDATE login_failures SET at = '2020-01-01T00:00:00.000Z'").run();
  });

  it('el panel añade a la persona con su acceso y no la crea a medias', async () => {
    const pc = await setup();
    const panel = (method: string, url: string, payload?: unknown) => pc.app.inject({ method: method as 'GET', url: `/server/api/${url}`, payload: payload as never, headers: { host: 'localhost:3000', 'x-admin-key': adminKey(pc.config) } });
    expect((await panel('POST', 'people', { name: 'Ana', username: 'ana', password: 'corta' })).statusCode).toBe(400);
    expect((await panel('POST', 'people', { name: 'Ana', username: 'Ana', password: 'clave-de-prueba' })).statusCode).toBe(200);
    expect((await panel('POST', 'people', { name: 'Otra', username: 'ana', password: 'clave-de-prueba' })).statusCode).toBe(409);
    expect(listPeople(pc.db)).toHaveLength(2);
    const { items } = (await panel('GET', 'people')).json().data;
    expect(items[1]).toMatchObject({ name: 'Ana', username: 'ana' });
    expect((await signIn(pc, 'ana', 'clave-de-prueba')).statusCode).toBe(200);
    expect((await panel('PUT', `people/${items[1].id}/access`, { username: 'ana', password: 'otra-clave-nueva' })).statusCode).toBe(200);
    expect((await signIn(pc, 'ana', 'clave-de-prueba')).statusCode).toBe(401);
  });

  it('marcar y desmarcar identificadores es reversible y no toca el catálogo común', () => {
    const user = id();
    const text = JSON.stringify([GYM, PROFILE, EXERCISE, MUSCLE, id()]);
    const scoped = scopeIds(user, text);
    expect(scoped).toContain(EXERCISE);
    expect(scoped).not.toContain(GYM);
    expect(unscopeIds(user, scoped)).toBe(text);
  });
});

describe('músculos sentidos', () => {
  it('los informes que quedaron guardados aparte se cargan solos', async () => {
    const pc = await setup();
    const report = {
      workoutId: id(), workoutExerciseId: id(), workoutSetId: id(), exerciseId: EXERCISE, recordedAt: NOW, setNumber: 2, quickAnswer: null,
      zones: [{ region: 'triceps', side: 'right', sensation: 'effort', intensity: 4 }], machineId: null, weightValue: 20, weightUnit: 'kg',
      reps: 12, weightEntryMode: 'total', rir: 2, notes: null,
    };
    const rid = id();
    const res = (await pc.call('POST', '/sync/push', { deviceId: pc.deviceId, operations: [op('sensation-reports', rid, report)] })).body.data;
    expect(res.summary).toMatchObject({ applied: 1, rejected: 0 });
    expect((await pc.call('GET', `/sensation-reports/${rid}`)).body.data).toMatchObject(report);
    // Lo apartado por una versión anterior del servidor entra en la siguiente sincronización
    const parked = id();
    const user = String(pc.db.prepare('SELECT id FROM users').get()!.id);
    pc.db.prepare('INSERT INTO sync_parked_operations (op_id, user_id, device_id, entity, entity_id, op, base_version, data, received_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id(), user, pc.deviceId, 'sensation-reports', parked, 'upsert', null, JSON.stringify(report), NOW);
    await pc.call('POST', '/sync/push', { deviceId: pc.deviceId, operations: [op('app-feedback', id(), { category: 'idea', body: 'Más colores', sentAt: NOW })] });
    expect((await pc.call('GET', `/sensation-reports/${parked}`)).body.data).toMatchObject(report);
    expect(pc.db.prepare('SELECT COUNT(*) AS n FROM sync_parked_operations').get()!.n).toBe(0);
  });
});

const s = (weightValue: number, reps: number, rir: number | null = null, extra: Partial<AdvisorSet> = {}): AdvisorSet => ({ weightValue, weightUnit: 'kg', reps, rir, ...extra });
const input = (extra: Partial<AdvisorInput> = {}): AdvisorInput => ({
  loadType: 'barbell', target: { sets: 3, repsMin: 8, repsMax: 12, rirTarget: 2 }, today: [], previous: [], scale: null, fatigue: null, lightDay: false, ...extra,
});

describe('peso de la próxima serie', () => {
  it('sube, mantiene o baja según la última serie', () => {
    expect(planLoad(input({ today: [s(60, 12, 3)] }))!.advice).toMatchObject({ move: 'subir', weightValue: 62.5, reps: 8 });
    expect(planLoad(input({ today: [s(60, 10, 2)] }))!.advice).toMatchObject({ move: 'mantener', weightValue: 60, reps: 10 });
    expect(planLoad(input({ today: [s(60, 5, 0)] }))!.advice).toMatchObject({ move: 'bajar', weightValue: 57.5 });
    expect(planLoad(input({ today: [s(60, 0, null, { failed: true })] }))!.advice.move).toBe('bajar');
  });
  it('la semana siguiente parte del peso anterior e ignora calentamientos marcados como normales', () => {
    const previous = [{ daysAgo: 7, sets: [s(20, 12), s(60, 12, 2), s(60, 12, 2)] }];
    expect(planLoad(input({ previous }))!.advice).toMatchObject({ move: 'subir', weightValue: 62.5 });
    expect(planLoad(input({ previous: [{ daysAgo: 7, sets: [s(60, 9, 2), s(60, 8, 1)] }] }))!.advice).toMatchObject({ move: 'mantener', weightValue: 60, reps: 10 });
    expect(planLoad(input({ previous: [{ daysAgo: 30, sets: [s(60, 12, 2)] }] }))!.advice.move).toBe('bajar');
  });
  it('mientras calienta con poco peso no toma esa serie como referencia', () => {
    const previous = [{ daysAgo: 7, sets: [s(60, 12, 2), s(80, 8, 2)] }];
    expect(planLoad(input({ previous, today: [s(20, 9)] }))).toMatchObject({ stage: 'start', advice: { weightValue: 60 } });
    expect(planLoad(input({ previous, today: [s(60, 12, 3)] }))).toMatchObject({ stage: 'next', advice: { weightValue: 62.5 } });
  });
  it('respeta la escala de la máquina, la fatiga y el día ligero', () => {
    const scale = { unit: 'lb' as const, values: [55, 70, 85] };
    const lb = { weightValue: 70, weightUnit: 'lb' as const, reps: 12, rir: 3 };
    expect(planLoad(input({ loadType: 'machine_weight', scale, today: [lb] }))!.advice).toMatchObject({ weightValue: 85, weightUnit: 'lb', approx: false });
    expect(planLoad(input({ loadType: 'machine_weight', scale, today: [{ ...lb, weightValue: 85 }] }))!.advice).toMatchObject({ move: 'mantener', weightValue: 85 });
    for (const x of [{ fatigue: 9 }, { lightDay: true }]) {
      const p = planLoad(input({ today: [s(60, 12, 3)], ...x }))!;
      expect(p.advice.move).toBe('mantener');
      expect(p.options.map((o) => o.move)).not.toContain('subir');
    }
    expect(planLoad(input())).toBeNull();
  });
});

describe('Groq con datos de entrenamiento (proveedor simulado)', () => {
  const body = { exercise: 'Sentadilla', input: input({ today: [s(60, 12, 3)] }) };
  async function withAi(reply: string) {
    const sent: string[] = [];
    const t = await setup({ config: { COACH_AI_ENABLED: 'true' }, coachAiProvider: { name: 'fake', complete: async ({ user }) => { sent.push(user); return reply; } } });
    return { ...t, sent };
  }
  it('un permiso antiguo no autoriza a enviar pesos ni a conversar', async () => {
    const { call, sent } = await withAi('{}');
    await call('PUT', '/coach/ai/consent', { consent: true });
    expect((await call('POST', '/coach/ai/load', body)).body.data).toMatchObject({ source: 'local', fallbackReason: 'no_consent', advice: { move: 'subir', weightValue: 62.5 } });
    expect((await call('POST', '/coach/ai/chat', { messages: [{ role: 'user', content: 'Hola' }] })).body.data).toEqual({ answer: null, fallbackReason: 'no_consent' });
    expect(sent).toHaveLength(0);
  });
  it('Groq elige entre las opciones; un peso inventado se descarta', async () => {
    const good = await withAi(JSON.stringify({ opcion: 'mantener', repeticiones: 40, motivo: 'Repite 60 kg y consolida.' }));
    await good.call('PUT', '/coach/ai/consent', { consent: true, training: true });
    expect((await good.call('POST', '/coach/ai/load', body)).body.data).toMatchObject({ source: 'ai', advice: { move: 'mantener', weightValue: 60, reps: 12 } });
    for (const bad of [{ opcion: 'triplicar', repeticiones: 8, motivo: 'x' }, { opcion: 'subir', repeticiones: 8, motivo: 'Pon 100 kg.' }]) {
      const t = await withAi(JSON.stringify(bad));
      await t.call('PUT', '/coach/ai/consent', { consent: true, training: true });
      expect((await t.call('POST', '/coach/ai/load', body)).body.data).toMatchObject({ source: 'local', fallbackReason: 'invalid_response', advice: { weightValue: 62.5 } });
    }
  });
  it('responde cualquier pregunta con el contexto propio, sin nombre ni identificadores', async () => {
    const { call, sent } = await withAi(JSON.stringify({ respuesta: 'Come algo ligero una hora antes.' }));
    await call('PUT', '/profile', { name: 'NombrePrivado', heightCm: 172, currentWeightKg: 70.5 });
    await call('PUT', '/coach/ai/consent', { consent: true, training: true });
    const messages = [{ role: 'user', content: '¿Qué como antes de entrenar?' }];
    expect((await call('POST', '/coach/ai/chat', { messages })).body.data).toEqual({ answer: 'Come algo ligero una hora antes.', fallbackReason: null });
    expect(sent[0]).toContain('¿Qué como antes de entrenar?');
    expect(sent[0]).toContain('70.5');
    expect(sent[0]).not.toMatch(/NombrePrivado|[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect((await call('POST', '/coach/ai/chat', { messages: [] })).status).toBe(400);
  });
});
