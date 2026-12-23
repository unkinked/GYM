import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { type Config, loadConfig } from './config.js';
import { type DB, all, get, migrate, openDatabase, pendingMigrations, schemaVersion } from './db/database.js';
import { ENTITIES } from './db/entities.js';
import { type Ctx, create, findById, list, listQuerySchema, mustSpec, softDelete, update } from './db/repository.js';
import { AppError, badRequest, notFound } from './lib/errors.js';
import { ok, parse } from './lib/http.js';
import { normalizeText, nowIso } from './lib/util.js';
import { authenticate, authRoutes, hasRemoteInvite } from './modules/auth.js';
import { seedCatalog } from './seed/catalog.js';
import * as svc from './domain/services.js';
import * as hevy from './domain/hevy/importer.js';
import * as sync from './domain/sync.js';
import { barbellTotal, computeLoad, convert, snapToScale, toKg } from './domain/weights.js';
import { generateRotation, substitute, type RotDay, type RotExercise } from './domain/rotation.js';
import { appliedPlanFor, localDate } from './domain/rotation-apply.js';
import { backupBeforeMigrations, startBackupScheduler } from './modules/backup.js';
import { registerRelease1, imageKind, MAX_IMAGE_BYTES } from './routes/release1.js';
import { registerRc3Api, syncCompleteness } from './routes/rc3.js';
import { registerCoachApi } from './routes/coach.js';
import { hasScopedIds, scopeIds, unscopeIds } from './modules/people.js';
import { coachAiFromConfig, type CoachAiProvider } from './modules/coach-ai.js';
import { registerServerPanel, type SurfaceState } from './routes/panel.js';
import { recordEvent } from './modules/events.js';
import { type LanAddress, inSubnet, loadIdentity, publicTls, serverName } from './modules/server-host.js';
import { ensureMediaDirs } from './modules/media.js';
import type { ServerSurface } from '../../shared/types.js';
import { warmupPrefsSchema, progressionPrefsSchema } from './db/entities.js';
import { mergeProgressionPrefs, mergeWarmupPrefs } from './domain/r1-common.js';
import type { ExerciseClassification, SubstitutionReason } from '../../shared/types.js';

const here = dirname(fileURLToPath(import.meta.url));
export const VERSION = '1.2.0';
const SHARED_OPENAPI = resolve(here, '../../shared/openapi.yaml');

/** Contexto compartido entre las superficies (local, LAN, remota) del mismo proceso. */
export interface ServerContext {
  startedAt: string;
  lan: () => LanAddress | null;
  surfaces: () => SurfaceState[];
}

export interface BuildOptions {
  config?: Config;
  db?: DB;
  logger?: boolean;
  /** RC3: superficie de red de esta instancia (por defecto 'local'). */
  surface?: ServerSurface;
  /** Copias automáticas en proceso: sólo una superficie debe arrancarlas. */
  startBackgroundJobs?: boolean;
  /** TLS para la superficie LAN. */
  https?: { key: Buffer; cert: Buffer };
  server?: ServerContext;
  /** RC6: proveedor de IA del coach (pruebas: simulado; null = ninguno). Por defecto, Groq si hay clave. */
  coachAiProvider?: CoachAiProvider | null;
}

export async function buildApp(opts: BuildOptions = {}): Promise<{ app: FastifyInstance; db: DB; config: Config }> {
  const config = opts.config ?? loadConfig();
  const db = opts.db ?? openDatabase(config.DATABASE_PATH);
  // Copia de seguridad consistente ANTES de migrar una base existente (nunca se migra sin copia)
  const pending = pendingMigrations(db);
  if (config.DATABASE_PATH !== ':memory:' && !opts.db && config.BACKUP_BEFORE_MIGRATION === 'true') {
    backupBeforeMigrations(db, { dir: config.BACKUP_DIR, photosDir: config.PHOTOS_DIR, pending });
  }
  migrate(db);
  seedCatalog(db);
  const surface: ServerSurface = opts.surface ?? 'local';
  const identity = loadIdentity(config);
  const sName = serverName(config);
  /** Una sola instancia por superficie; el consentimiento se guarda en SERVER_DATA_DIR/coach-ai.json. */
  const coachAi = coachAiFromConfig(config, opts.coachAiProvider);
  ensureMediaDirs(config.MEDIA_DIR);
  const serverCtx: ServerContext = opts.server ?? { startedAt: nowIso(), lan: () => null, surfaces: () => [{ surface, url: `http://localhost:${config.PORT}`, listening: true, tls: false }] };
  const tlsInfo = () => publicTls(config);

  const app = Fastify({
    ...(opts.https ? { https: { key: opts.https.key, cert: opts.https.cert, minVersion: 'TLSv1.2' as const } } : {}),
    logger: opts.logger === false ? false : {
      level: config.LOG_LEVEL,
      // Logs sin datos personales: no se registran cuerpos ni cabeceras de autorización
      redact: ['req.headers.authorization', 'req.headers.cookie'],
      serializers: { req: (r) => ({ method: r.method, url: r.url.replace(/([?&](access_token|token|refreshToken|k)=)[^&]+/g, '$1***') }) },
    },
    bodyLimit: 2 * 1024 * 1024, // por defecto; rutas de importación/sync/imágenes declaran su propio límite
    // La superficie remota sólo recibe tráfico del agente ngrok local: se confía en 127.0.0.1 como proxy
    trustProxy: surface === 'remote' ? '127.0.0.1' : config.TRUST_PROXY === 'true',
  });

  // ---------------------------------------------------------------- RC3: filtros por superficie
  app.addHook('onRequest', async (req) => {
    const path = req.url.split('?')[0]!;
    if (surface === 'lan') {
      const lan = serverCtx.lan();
      if (!lan || !inSubnet(req.socket.remoteAddress ?? '', lan)) throw new AppError(403, 'FORBIDDEN', 'Sólo se aceptan conexiones de la red local');
    }
    if (surface !== 'local') {
      if (path === '/server' || path.startsWith('/server/') || path.startsWith('/docs')) throw notFound();
    }
    if (surface === 'remote') {
      if (path === '/api/v1/auth/pair' && !hasRemoteInvite(db)) throw new AppError(403, 'FORBIDDEN', 'Genera un QR remoto desde el panel del PC.');
      if ((path.startsWith('/api/v1/media/files') || path.startsWith('/api/v1/media/thumbnails')) && config.REMOTE_MEDIA !== 'true') {
        throw new AppError(403, 'MEDIA_LAN_ONLY', 'Los vídeos sólo se descargan en la red de casa (REMOTE_MEDIA=false)');
      }
    }
  });
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode === 401 || reply.statusCode === 403) recordEvent({ level: 'warn', surface, message: `Acceso rechazado (${reply.statusCode})`, route: req.url, status: reply.statusCode });
  });

  app.addContentTypeParser(['text/csv', 'text/plain'], { parseAs: 'string' }, (_req, body, done) => done(null, body));
  app.addContentTypeParser(/^image\/(jpeg|png|webp)$/, { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  await app.register(cors, {
    origin: (origin, cb) => {
      // Las apps nativas no envían Origin; los navegadores sólo desde orígenes autorizados
      if (!origin || config.corsOrigins.includes(origin) || (config.PUBLIC_URL && origin === config.PUBLIC_URL)) cb(null, true);
      else cb(null, false);
    },
    credentials: false,
  });
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, error: { code: 'RATE_LIMITED', message: `Demasiadas solicitudes; reintenta en ${ctx.after}`, details: [] } }),
  });

  if (existsSync(SHARED_OPENAPI)) {
    const spec = parseYaml(readFileSync(SHARED_OPENAPI, 'utf8'));
    await app.register(swagger, { mode: 'static', specification: { document: spec } });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    const status = (err as FastifyError).statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Demasiadas solicitudes', details: [] } });
    if ((err as FastifyError).validation) return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: err.message, details: [] } });
    if (status < 500) return reply.code(status).send({ error: { code: status === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR', message: err.message, details: [] } });
    req.log.error({ err: { message: err.message, stack: err.stack } }, 'error interno');
    recordEvent({ level: 'error', surface, message: err.message, route: req.url, status: 500 });
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor', details: [] } });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Ruta no encontrada', details: [] } }));

  app.get('/', async () => ok({ name: 'TRUE Gym API', docs: '/docs', api: '/api/v1' }));

  // Ilustraciones del catálogo (no son datos personales). Nombre de archivo saneado contra path traversal.
  const imgDir = resolve(config.PHOTOS_DIR, '..', 'exercise-images');
  app.get<{ Params: { file: string } }>('/media/exercises/:file', async (req, reply) => {
    const f = req.params.file;
    if (!/^[\w.-]+\.(webp|png|jpg)$/i.test(f) || !existsSync(join(imgDir, f))) throw notFound('Imagen');
    reply.header('Cache-Control', 'public, max-age=604800').type(f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : 'image/jpeg');
    return readFileSync(join(imgDir, f));
  });

  await app.register(async (api) => {
    const PUBLIC = new Set(['/api/v1/health', '/api/v1/auth/pair', '/api/v1/auth/login', '/api/v1/auth/sign-in', '/api/v1/auth/refresh', '/api/v1/credits', '/api/v1/server/info', '/api/v1/server/ca.pem']);
    api.addHook('onRequest', async (req) => {
      const path = req.url.split('?')[0]!;
      if (PUBLIC.has(path)) return;
      // <video src> no puede enviar cabeceras: se admite ?access_token= sólo para binarios multimedia (se oculta en logs)
      if (!req.headers.authorization && (path.startsWith('/api/v1/media/files/') || path.startsWith('/api/v1/media/thumbnails/'))) {
        const t = (req.query as Record<string, unknown> | undefined)?.access_token;
        if (typeof t === 'string' && t.length < 4096) req.headers.authorization = `Bearer ${t}`;
      }
      req.auth = authenticate(db, config, req);
    });
    // Personas añadidas: los identificadores fijos de sus plantillas se guardan con su marca y vuelven sin ella
    api.addHook('preValidation', async (req) => {
      if (!req.auth || !hasScopedIds(db, req.auth.userId)) return;
      const userId = req.auth.userId;
      const scoped = <T>(v: T): T => (v && typeof v === 'object' && !Buffer.isBuffer(v) ? JSON.parse(scopeIds(userId, JSON.stringify(v))) as T : v);
      req.body = scoped(req.body);
      req.params = scoped(req.params);
      req.query = scoped(req.query);
    });
    api.addHook('onSend', async (req, _reply, payload) => {
      if (typeof payload !== 'string' || !req.auth || !hasScopedIds(db, req.auth.userId)) return payload;
      return unscopeIds(req.auth.userId, payload);
    });
    const ctxOf = (req: { auth?: { userId: string; deviceId: string } }): Ctx => ({ db, userId: req.auth!.userId, deviceId: req.auth!.deviceId });
    const tzOf = (ctx: Ctx) => String(get(db, 'SELECT timezone FROM preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId)?.timezone ?? config.DEFAULT_TIMEZONE);

    api.get('/health', async () => ok({ status: 'ok', version: VERSION, apiVersion: 'v1', serverTime: nowIso(), timezone: config.DEFAULT_TIMEZONE, dbSchemaVersion: schemaVersion(db), publicUrl: config.PUBLIC_URL || null }));

    authRoutes(api, db, config, surface === 'remote');
    registerRc3Api(api, { db, config, version: VERSION, surface, serverId: identity.serverId, serverName: sName, tls: tlsInfo }, ctxOf);
    registerCoachApi(api, coachAi, ctxOf);

    api.get('/credits', async () => ok([
      { name: 'RepDB exercise dataset', text: 'Exercise data by RepDB (repdb.co)', url: 'https://repdb.co', license: 'RepDB Free Tier License v1.0 (sin redistribución del dataset)', active: Boolean(get(db, "SELECT 1 FROM exercises WHERE source = 'repdb' LIMIT 1")) },
    ]));

    // ---------------------------------------------------------- Perfil y preferencias
    api.get('/profile', async (req) => {
      const ctx = ctxOf(req);
      const r = get(db, 'SELECT id FROM profiles WHERE user_id = ? AND deleted_at IS NULL', ctx.userId);
      return ok(r ? findById(ctx, 'profiles', String(r.id)) : null);
    });
    api.put('/profile', async (req) => {
      const ctx = ctxOf(req);
      const body = { ...(req.body as Record<string, unknown>) };
      const extra = parse(z.object({ currentWeightKg: z.number().positive().nullable().optional(), bodyFatPercent: z.number().min(1).max(70).nullable().optional() }).passthrough(), body);
      delete body.currentWeightKg;
      delete body.bodyFatPercent;
      const r = get(db, 'SELECT id FROM profiles WHERE user_id = ? AND deleted_at IS NULL', ctx.userId);
      const profile = r ? update(ctx, 'profiles', String(r.id), body) : create(ctx, 'profiles', body).record;
      if (extra.currentWeightKg != null || extra.bodyFatPercent != null) {
        create(ctx, 'body-measurements', { measuredAt: nowIso(), weightKg: extra.currentWeightKg ?? null, bodyFatPercent: extra.bodyFatPercent ?? null, source: 'user', notes: 'Registrado en el perfil' });
      }
      return ok(profile);
    });
    const ensurePrefs = (ctx: Ctx) => {
      const r = get(db, 'SELECT id FROM preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId);
      return r ? findById(ctx, 'preferences', String(r.id))! : create(ctx, 'preferences', { timezone: config.DEFAULT_TIMEZONE }).record;
    };
    api.get('/preferences', async (req) => ok(ensurePrefs(ctxOf(req))));
    const putPrefs = async (req: Parameters<typeof ctxOf>[0] & { body?: unknown }) => {
      const ctx = ctxOf(req);
      const p = ensurePrefs(ctx);
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const k of ['notifications', 'rotation'] as const) if (body[k] && typeof body[k] === 'object') body[k] = { ...(p[k] as object), ...(body[k] as object) };
      // Release 1: fusión parcial (también de warmup.approach) validada antes de guardar
      if (body.warmup && typeof body.warmup === 'object') {
        const w = parse(warmupPrefsSchema, body.warmup);
        const cur = mergeWarmupPrefs(p.warmup);
        body.warmup = mergeWarmupPrefs({ ...cur, ...w, approach: { ...cur.approach, ...(w.approach ?? {}) } });
      }
      if (body.progression && typeof body.progression === 'object') body.progression = mergeProgressionPrefs({ ...(p.progression as object), ...parse(progressionPrefsSchema, body.progression) });
      if (typeof body.timezone === 'string') {
        try { new Intl.DateTimeFormat('es', { timeZone: body.timezone }); } catch { throw badRequest('Zona horaria inválida'); }
      }
      return ok(update(ctx, 'preferences', String(p.id), body));
    };
    api.put('/preferences', async (req) => putPrefs(req));
    api.patch('/preferences', async (req) => putPrefs(req));

    // ---------------------------------------------------------- Catálogo
    api.get<{ Querystring: { q?: string; muscleId?: string; equipmentId?: string } }>('/exercises/search', async (req) => {
      const ctx = ctxOf(req);
      const q = normalizeText(req.query.q ?? '');
      const rows = all(db, 'SELECT id, name, aliases, primary_muscle_id, equipment_id FROM exercises WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', ctx.userId);
      const hits = rows
        .filter((r) => (!req.query.muscleId || r.primary_muscle_id === req.query.muscleId) && (!req.query.equipmentId || r.equipment_id === req.query.equipmentId))
        .map((r) => {
          const hay = normalizeText([String(r.name), ...(JSON.parse(String(r.aliases)) as string[])].join(' | '));
          const score = !q ? 1 : hay.startsWith(q) ? 3 : hay.includes(q) ? 2 : q.split(' ').every((t) => hay.includes(t)) ? 1 : 0;
          return { r, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || String(a.r.name).localeCompare(String(b.r.name), 'es'))
        .slice(0, 50)
        .map((x) => findById(ctx, 'exercises', String(x.r.id)));
      return ok(hits, { count: hits.length, nextCursor: null });
    });
    api.get<{ Params: { id: string } }>('/exercises/:id/detail', async (req) => {
      const ctx = ctxOf(req);
      const ex = findById(ctx, 'exercises', req.params.id);
      if (!ex) throw notFound('Ejercicio');
      const ids = (sql: string) => all(db, sql, req.params.id).map((r) => String(r.id));
      const muscles = ids('SELECT id FROM exercise_muscles WHERE exercise_id = ? AND deleted_at IS NULL').map((id) => {
        const em = findById(ctx, 'exercise-muscles', id)!;
        return { ...em, muscle: findById(ctx, 'muscles', String(em.muscleId)) };
      });
      const variants = ids('SELECT id FROM exercise_variants WHERE (exercise_id = ? OR variant_exercise_id = ?1) AND deleted_at IS NULL').map((id) => findById(ctx, 'exercise-variants', id));
      const substitutions = ids('SELECT id FROM exercise_substitutions WHERE exercise_id = ? AND deleted_at IS NULL').map((id) => {
        const s = findById(ctx, 'exercise-substitutions', id)!;
        return { ...s, substitute: findById(ctx, 'exercises', String(s.substituteId)) };
      });
      const pref = get(db, 'SELECT id FROM exercise_preferences WHERE exercise_id = ? AND user_id = ? AND deleted_at IS NULL', req.params.id, ctx.userId);
      return ok({ ...ex, muscles, variants, substitutions, preference: pref ? findById(ctx, 'exercise-preferences', String(pref.id)) : null, equipment: ex.equipmentId ? findById(ctx, 'equipment', String(ex.equipmentId)) : null });
    });

    // ---------------------------------------------------------- Rutinas
    api.post('/routines/templates/personal', async (req, reply) => {
      const ctx = ctxOf(req);
      const r = svc.importPersonalTemplate(ctx);
      reply.code(r.created ? 201 : 200);
      return ok(svc.routineFull(ctx, r.routineId), { created: r.created });
    });
    api.get<{ Params: { id: string } }>('/routines/:id/full', async (req) => ok(svc.routineFull(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/routines/:id/duplicate', async (req, reply) => {
      const body = parse(z.object({ name: z.string().min(1).max(100).optional() }), req.body);
      reply.code(201);
      return ok(svc.duplicateRoutine(ctxOf(req), req.params.id, body.name));
    });
    api.post<{ Params: { id: string } }>('/routines/:id/reorder', async (req) => {
      const body = parse(z.object({ dayIds: z.array(z.string().uuid()).optional(), routineDayId: z.string().uuid().optional(), exerciseIds: z.array(z.string().uuid()).optional() }), req.body);
      svc.reorder(ctxOf(req), req.params.id, body);
      return ok({ reordered: true });
    });

    // ---------------------------------------------------------- Entrenamientos
    api.post('/workouts/start', async (req, reply) => {
      const body = parse(z.object({ id: z.string().uuid().optional(), routineDayId: z.string().uuid().optional(), title: z.string().max(150).optional(), startedAt: z.string().datetime({ offset: true }).optional(), applyRotation: z.boolean().optional() }), req.body);
      reply.code(201);
      return ok(svc.startWorkout(ctxOf(req), body));
    });
    api.get('/workouts/active', async (req) => ok(svc.activeWorkout(ctxOf(req))));
    api.get<{ Params: { id: string } }>('/workouts/:id/full', async (req) => ok(svc.workoutFull(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/workouts/:id/pause', async (req) => ok(svc.pauseWorkout(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/workouts/:id/resume', async (req) => ok(svc.resumeWorkout(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/workouts/:id/finish', async (req) => {
      const score = z.number().int().min(1).max(10).optional();
      const body = parse(z.object({
        endedAt: z.string().datetime({ offset: true }).optional(), energy: score, fatigue: score, difficulty: score, notes: z.string().max(5000).optional(),
        discomfort: z.boolean().optional(), discomfortNotes: z.string().max(2000).optional(),
        warmupSeconds: z.number().int().min(0).max(7200).optional(), cooldownSeconds: z.number().int().min(0).max(7200).optional(),
      }), req.body ?? {});
      return ok(svc.finishWorkout(ctxOf(req), req.params.id, body));
    });
    api.post<{ Params: { id: string } }>('/workouts/:id/recalculate', async (req) => ok(svc.recalculateWorkout(ctxOf(req), req.params.id)));

    // ---------------------------------------------------------- Pesos
    const unit = z.enum(['kg', 'lb']);
    api.post('/weights/convert', async (req) => {
      const b = parse(z.object({ value: z.number(), from: unit }), req.body);
      return ok({ input: b, kg: toKg(b.value, b.from), lb: convert(b.value, b.from, 'lb') });
    });
    api.post('/weights/barbell', async (req) => {
      const q = z.object({ value: z.number().nonnegative(), unit });
      const b = parse(z.object({ bar: q, platesPerSide: z.array(q).max(30) }), req.body);
      return ok(barbellTotal(b.bar, b.platesPerSide));
    });
    api.post('/weights/load', async (req) => {
      const b = parse(z.object({
        loadType: z.string(), weightValue: z.number().nonnegative().optional(), weightUnit: unit.optional(),
        weightEntryMode: z.enum(['total', 'per_hand', 'per_side']).optional(), laterality: z.enum(['bilateral', 'unilateral', 'alternating']).optional(),
        bodyweightKg: z.number().positive().optional(), assistKg: z.number().nonnegative().optional(), addedKg: z.number().nonnegative().optional(),
      }), req.body);
      return ok(computeLoad(b as Parameters<typeof computeLoad>[0]));
    });
    api.post('/weights/suggest', async (req) => {
      const ctx = ctxOf(req);
      const b = parse(z.object({ targetKg: z.number().nonnegative(), weightScaleId: z.string().uuid().optional(), values: z.array(z.number().nonnegative()).optional(), unit: unit.optional(), direction: z.enum(['nearest', 'up', 'down']).default('nearest') }), req.body);
      let values = b.values;
      let u = b.unit ?? 'kg';
      if (b.weightScaleId) {
        const s = findById(ctx, 'weight-scales', b.weightScaleId);
        if (!s) throw notFound('Escala');
        if (s.unit === 'level') throw badRequest('La escala es de niveles sin peso conocido; no se puede sugerir en kg');
        values = s.values as number[];
        u = s.unit as 'kg' | 'lb';
      }
      if (!values?.length) throw badRequest('Indica weightScaleId o values');
      return ok(snapToScale(b.targetKg, values, u, b.direction));
    });

    // ---------------------------------------------------------- Estadísticas
    api.get<{ Querystring: { from?: string; to?: string } }>('/stats/overview', async (req) => ok(svc.overview(ctxOf(req), req.query.from, req.query.to)));
    api.get<{ Params: { id: string } }>('/stats/exercises/:id', async (req) => ok(svc.exerciseStats(ctxOf(req), req.params.id)));
    api.get('/stats/records', async (req) => {
      const r = list(ctxOf(req), 'personal-records', { limit: 500 });
      return ok(r.items, { count: r.items.length, nextCursor: r.nextCursor });
    });
    api.get<{ Querystring: { weeks?: string } }>('/stats/weekly-volume', async (req) => {
      const d = svc.weeklyVolume(ctxOf(req), Math.min(104, Number(req.query.weeks ?? 12) || 12));
      return ok(d, { count: d.length, nextCursor: null });
    });
    api.get('/stats/bodyweight', async (req) => {
      const d = svc.bodyweightSeries(ctxOf(req));
      return ok(d, { count: d.length, nextCursor: null });
    });
    api.get('/stats/phases', async (req) => {
      const d = svc.phaseComparison(ctxOf(req));
      return ok(d, { count: d.length, nextCursor: null });
    });

    // ---------------------------------------------------------- Importación Hevy
    api.post('/imports/hevy/preview', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
      const ctx = ctxOf(req);
      const body = typeof req.body === 'string' ? { workoutCsv: req.body } : parse(z.object({ workoutCsv: z.string().min(1), measurementCsv: z.string().optional(), fileName: z.string().max(200).optional() }), req.body);
      const r = hevy.createPreview(ctx, body, tzOf(ctx));
      reply.code(r.reused ? 200 : 201);
      return ok(r.record, { reused: r.reused });
    });
    api.get<{ Params: { id: string } }>('/imports/:id', async (req) => {
      const r = get(db, 'SELECT * FROM imports WHERE id = ? AND user_id = ?', req.params.id, req.auth!.userId);
      if (!r) throw notFound('Importación');
      return ok(hevy.serializeImport(r));
    });
    api.put<{ Params: { id: string } }>('/imports/:id/mapping', async (req) => {
      const b = parse(z.object({ exerciseMapping: z.record(z.string(), z.string().uuid()).optional(), exerciseUnits: z.record(z.string(), unit).optional(), issueResolutions: z.record(z.string(), z.enum(['accept', 'reject', 'pending', 'as_lb'])).optional() }), req.body);
      return ok(hevy.setMapping(ctxOf(req), req.params.id, b));
    });
    api.post<{ Params: { id: string } }>('/imports/:id/commit', async (req) => ok(hevy.commitImport(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/imports/:id/cancel', async (req) => ok(hevy.cancelImport(ctxOf(req), req.params.id)));
    api.post<{ Params: { id: string } }>('/imports/:id/undo', async (req) => ok(hevy.undoImport(ctxOf(req), req.params.id)));

    // ---------------------------------------------------------- Sincronización
    api.post('/sync/push', { bodyLimit: 10 * 1024 * 1024 }, async (req) => {
      const ctx = ctxOf(req);
      const body = parse(sync.pushSchema, req.body);
      if (body.deviceId !== req.auth!.deviceId) throw badRequest('deviceId no coincide con el token');
      const r = sync.push(ctx, body);
      // RC3: se guarda el resumen del último push para no declarar la sincronización completa con operaciones rechazadas
      const { applied, duplicate, conflict, rejected } = r.summary;
      db.prepare('UPDATE devices SET last_push_summary = ? WHERE id = ?').run(JSON.stringify({ applied, duplicate, conflict, rejected }), req.auth!.deviceId);
      if (rejected) req.log.warn({ rejected, motivos: sync.rejectionReasons(r.results), bases: r.results.flatMap((x, i) => (x.status === 'rejected' ? [`${x.entity} ${body.operations[i]!.op} base ${body.operations[i]!.baseVersion ?? 'nueva'}`] : [])) }, 'Cambios del teléfono rechazados');
      return ok(r);
    });
    api.get<{ Querystring: { cursor?: string; limit?: string } }>('/sync/pull', async (req) => {
      const r = sync.pull(ctxOf(req), req.query.cursor, Number(req.query.limit ?? 500) || 500, req.auth!.deviceId);
      db.prepare('UPDATE devices SET last_pull_at = ? WHERE id = ?').run(nowIso(), req.auth!.deviceId);
      return ok(r);
    });
    api.get('/sync/status', async (req) => {
      const base = sync.status(ctxOf(req), req.auth!.deviceId);
      return ok({ ...base, ...syncCompleteness(db, req.auth!.deviceId, base) });
    });
    api.get('/sync/conflicts', async (req) => {
      const d = sync.listConflicts(ctxOf(req));
      return ok(d, { count: d.length, nextCursor: null });
    });
    api.post<{ Params: { id: string } }>('/sync/conflicts/:id/resolve', async (req) => {
      const b = parse(z.object({ resolution: z.enum(['keep_server', 'use_client', 'merged']), data: z.record(z.string(), z.unknown()).optional() }), req.body);
      return ok(sync.resolveConflict(ctxOf(req), req.params.id, b.resolution, b.data));
    });

    // ---------------------------------------------------------- Rotación
    /** Release 1: valoraciones vigentes, uso histórico (últimas 12 semanas) y ejercicios inactivos de la rutina. */
    const rotationExtras = (ctx: Ctx, routineId: string | null) => {
      const ratings = new Map<string, 'like' | 'neutral' | 'dislike'>();
      for (const r of all(db, 'SELECT exercise_id, rating FROM exercise_ratings WHERE user_id = ? AND deleted_at IS NULL ORDER BY rated_at', ctx.userId)) ratings.set(String(r.exercise_id), r.rating as 'like');
      const since = new Date(Date.now() - 84 * 86400000).toISOString();
      const usage = new Map<string, number>(all(db, "SELECT we.exercise_id, COUNT(DISTINCT w.id) AS n FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id WHERE w.user_id = ? AND w.deleted_at IS NULL AND we.deleted_at IS NULL AND w.status = 'finished' AND w.started_at >= ? GROUP BY we.exercise_id", ctx.userId, since).map((r) => [String(r.exercise_id), Number(r.n)]));
      const inactiveExerciseIds = new Set<string>(routineId
        ? all(db, `SELECT re.exercise_id FROM routine_exercises re JOIN routine_days rd ON rd.id = re.routine_day_id
                    WHERE rd.routine_id = ? AND re.deleted_at IS NULL AND re.is_active = 0 AND re.exercise_id IS NOT NULL
                      AND re.exercise_id NOT IN (SELECT re2.exercise_id FROM routine_exercises re2 JOIN routine_days rd2 ON rd2.id = re2.routine_day_id WHERE rd2.routine_id = ? AND re2.is_active = 1 AND re2.deleted_at IS NULL AND re2.exercise_id IS NOT NULL)`, routineId, routineId).map((r) => String(r.exercise_id))
        : all(db, "SELECT DISTINCT re.exercise_id FROM routine_exercises re WHERE re.user_id = ? AND re.deleted_at IS NULL AND re.is_active = 0 AND re.exercise_id IS NOT NULL AND re.exercise_id NOT IN (SELECT exercise_id FROM routine_exercises WHERE user_id = ? AND is_active = 1 AND deleted_at IS NULL AND exercise_id IS NOT NULL)", ctx.userId, ctx.userId).map((r) => String(r.exercise_id)));
      return { ratings, usage, inactiveExerciseIds };
    };
    const rotationInput = (ctx: Ctx, routineId: string) => {
      const full = svc.routineFull(ctx, routineId);
      const exercises = new Map<string, RotExercise>();
      for (const r of all(db, 'SELECT id, name, primary_muscle_id, equipment_id, movement_pattern, load_type FROM exercises WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', ctx.userId)) {
        exercises.set(String(r.id), { id: String(r.id), name: String(r.name), primaryMuscleId: (r.primary_muscle_id as string) ?? null, equipmentId: (r.equipment_id as string) ?? null, movementPattern: (r.movement_pattern as string) ?? null, loadType: String(r.load_type) });
      }
      const preferences = new Map<string, ExerciseClassification>(all(db, 'SELECT exercise_id, classification FROM exercise_preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId).map((r) => [String(r.exercise_id), r.classification as ExerciseClassification]));
      const substitutions = new Map<string, string[]>();
      for (const r of all(db, 'SELECT exercise_id, substitute_id FROM exercise_substitutions WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL) ORDER BY substitute_id', ctx.userId)) {
        substitutions.set(String(r.exercise_id), [...(substitutions.get(String(r.exercise_id)) ?? []), String(r.substitute_id)]);
      }
      const { ratings, usage, inactiveExerciseIds } = rotationExtras(ctx, routineId);
      const days: RotDay[] = full.days.map((d) => ({
        routineDayId: String(d.id),
        intensity: String(d.intensity),
        slots: d.exercises.map((e) => ({ routineExerciseId: String(e.id), exerciseId: (e.exerciseId as string) ?? null, position: Number(e.position), section: (e.section as string) ?? null, sets: (e.setsMin as number) ?? null, alternatives: (e.alternatives as string[]) ?? [], isActive: Boolean(e.isActive) })),
      }));
      return { days, exercises, preferences, substitutions, ratings, usage, inactiveExerciseIds };
    };
    const mondayOf = (d: Date, tz: string) => svc.isoWeekStart(d.toISOString(), tz);
    api.post('/rotations/generate', async (req, reply) => {
      const ctx = ctxOf(req);
      const prefs = ensurePrefs(ctx).rotation as { stablePercent?: number; cycleWeeks?: number };
      const b = parse(z.object({
        routineId: z.string().uuid(), cycleStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), weeks: z.number().int().min(1).max(12).optional(),
        stablePercent: z.number().min(0).max(100).optional(), seed: z.string().max(100).optional(), variant: z.number().int().min(0).default(0),
        availableEquipmentIds: z.array(z.string().uuid()).optional(), varietyPercent: z.number().min(0).max(100).optional(),
      }), req.body);
      const cycleStart = b.cycleStart ?? mondayOf(new Date(), tzOf(ctx));
      const weeks = b.weeks ?? prefs.cycleWeeks ?? 4;
      const stablePercent = b.varietyPercent != null ? 100 - b.varietyPercent : b.stablePercent ?? prefs.stablePercent ?? 70;
      const seed = b.seed ?? `${b.routineId}:${cycleStart}`;
      const input = rotationInput(ctx, b.routineId);
      const plan = generateRotation({ ...input, weeks, stablePercent, seed, variant: b.variant, availableEquipmentIds: b.availableEquipmentIds ?? null });
      // Las propuestas anteriores sin aplicar para el mismo ciclo se descartan
      for (const r of all(db, "SELECT id FROM rotation_plans WHERE user_id = ? AND routine_id = ? AND cycle_start = ? AND status = 'proposed' AND deleted_at IS NULL", ctx.userId, b.routineId, cycleStart)) update(ctx, 'rotation-plans', String(r.id), { status: 'discarded' });
      const { record } = create(ctx, 'rotation-plans', { routineId: b.routineId, cycleStart, weeks, seed, variant: b.variant, status: 'proposed', config: { stablePercent, varietyPercent: 100 - stablePercent, availableEquipmentIds: b.availableEquipmentIds ?? null }, plan, lockedWeeks: [] });
      reply.code(201);
      return ok(record);
    });
    // Release 1: regenerar una semana concreta (no bloqueada) conservando el resto del ciclo
    api.post<{ Params: { id: string; week: string } }>('/rotations/:id/weeks/:week/regenerate', async (req) => {
      const ctx = ctxOf(req);
      const b = parse(z.object({ variant: z.number().int().min(0).optional() }), req.body ?? {});
      const p = findById(ctx, 'rotation-plans', req.params.id);
      if (!p) throw notFound('Plan de rotación');
      if (p.status === 'discarded') throw new AppError(409, 'INVALID_STATE', 'El plan está descartado');
      const week = Number(req.params.week);
      if (!Number.isInteger(week) || week < 1 || week > Number(p.weeks)) throw badRequest('Semana fuera del ciclo');
      const locked = (p.lockedWeeks as number[]) ?? [];
      if (locked.includes(week)) throw new AppError(409, 'INVALID_STATE', `La semana ${week} está bloqueada`);
      const cfg = (p.config ?? {}) as { stablePercent?: number; availableEquipmentIds?: string[] | null };
      const plan = p.plan as { weeks: Array<{ week: number; days: unknown[] }>; stats: unknown; regenerated?: Record<string, number> };
      const variant = b.variant ?? (plan.regenerated?.[String(week)] ?? Number(p.variant)) + 1;
      const gen = generateRotation({ ...rotationInput(ctx, String(p.routineId)), weeks: Number(p.weeks), stablePercent: cfg.stablePercent ?? 70, seed: String(p.seed), variant, availableEquipmentIds: cfg.availableEquipmentIds ?? null });
      const fresh = gen.weeks.find((w) => w.week === week)!;
      const weeks = plan.weeks.map((w) => (w.week === week ? fresh : w));
      return ok(update(ctx, 'rotation-plans', req.params.id, { plan: { ...plan, weeks, regenerated: { ...(plan.regenerated ?? {}), [String(week)]: variant } } }));
    });
    api.post<{ Params: { id: string; week: string } }>('/rotations/:id/weeks/:week/lock', async (req) => {
      const ctx = ctxOf(req);
      const b = parse(z.object({ locked: z.boolean() }), req.body);
      const p = findById(ctx, 'rotation-plans', req.params.id);
      if (!p) throw notFound('Plan de rotación');
      const week = Number(req.params.week);
      if (!Number.isInteger(week) || week < 1 || week > Number(p.weeks)) throw badRequest('Semana fuera del ciclo');
      const set = new Set((p.lockedWeeks as number[]) ?? []);
      if (b.locked) set.add(week); else set.delete(week);
      return ok(update(ctx, 'rotation-plans', req.params.id, { lockedWeeks: [...set].sort((x, y) => x - y) }));
    });
    api.get<{ Querystring: { routineId?: string } }>('/rotations/usage', async (req) => {
      const ctx = ctxOf(req);
      const { ratings } = rotationExtras(ctx, req.query.routineId ?? null);
      const rows = all(db, "SELECT we.exercise_id, COUNT(DISTINCT w.id) AS n, MAX(w.started_at) AS last FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id WHERE w.user_id = ? AND w.deleted_at IS NULL AND we.deleted_at IS NULL AND w.status = 'finished' GROUP BY we.exercise_id ORDER BY n DESC", ctx.userId);
      const d: Array<{ exerciseId: string; timesUsed: number; lastUsedAt: string | null; rating: string | null }> = rows.map((r) => ({ exerciseId: String(r.exercise_id), timesUsed: Number(r.n), lastUsedAt: (r.last as string) ?? null, rating: ratings.get(String(r.exercise_id)) ?? null }));
      for (const [exerciseId, rating] of ratings) if (!d.some((x) => x.exerciseId === exerciseId)) d.push({ exerciseId, timesUsed: 0, lastUsedAt: null, rating });
      return ok(d, { count: d.length, nextCursor: null });
    });
    api.post<{ Params: { id: string } }>('/rotations/:id/apply', async (req) => {
      const ctx = ctxOf(req);
      const p = findById(ctx, 'rotation-plans', req.params.id);
      if (!p) throw notFound('Propuesta');
      if (p.status !== 'proposed') throw new AppError(409, 'INVALID_STATE', 'Sólo se puede aplicar una propuesta');
      for (const r of all(db, "SELECT id FROM rotation_plans WHERE user_id = ? AND routine_id = ? AND cycle_start = ? AND status = 'applied' AND deleted_at IS NULL", ctx.userId, p.routineId, p.cycleStart)) update(ctx, 'rotation-plans', String(r.id), { status: 'discarded' });
      return ok(update(ctx, 'rotation-plans', req.params.id, { status: 'applied' }));
    });
    api.get<{ Querystring: { routineId?: string; date?: string } }>('/rotations/current', async (req) => {
      const ctx = ctxOf(req);
      if (!req.query.routineId) throw badRequest('routineId es obligatorio');
      if (req.query.date && !/^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) throw badRequest('date debe ser YYYY-MM-DD');
      // Fecha local del usuario (no UTC): en Bogotá, el domingo a las 21:00 sigue en la misma semana
      const date = req.query.date ?? localDate(Date.now(), tzOf(ctx));
      const found = appliedPlanFor(ctx, req.query.routineId, date);
      if (!found) return ok(null, { date });
      return ok(found.plan, { currentWeek: found.week, expired: found.expired, date });
    });
    api.post('/rotations/substitute', async (req) => {
      const ctx = ctxOf(req);
      const b = parse(z.object({ exerciseId: z.string().uuid(), reason: z.enum(['boredom', 'equipment_busy', 'unwanted', 'equipment_unavailable', 'discomfort', 'try_new']), availableEquipmentIds: z.array(z.string().uuid()).optional() }), req.body);
      const exercises = new Map<string, RotExercise>();
      for (const r of all(db, 'SELECT id, name, primary_muscle_id, equipment_id, movement_pattern, load_type FROM exercises WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', ctx.userId)) exercises.set(String(r.id), { id: String(r.id), name: String(r.name), primaryMuscleId: (r.primary_muscle_id as string) ?? null, equipmentId: (r.equipment_id as string) ?? null, movementPattern: (r.movement_pattern as string) ?? null, loadType: String(r.load_type) });
      if (!exercises.has(b.exerciseId)) throw notFound('Ejercicio');
      const preferences = new Map<string, ExerciseClassification>(all(db, 'SELECT exercise_id, classification FROM exercise_preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId).map((r) => [String(r.exercise_id), r.classification as ExerciseClassification]));
      const substitutions = new Map<string, string[]>();
      for (const r of all(db, 'SELECT exercise_id, substitute_id FROM exercise_substitutions WHERE deleted_at IS NULL ORDER BY substitute_id')) substitutions.set(String(r.exercise_id), [...(substitutions.get(String(r.exercise_id)) ?? []), String(r.substitute_id)]);
      return ok(substitute(b.exerciseId, b.reason as SubstitutionReason, { exercises, preferences, substitutions, availableEquipmentIds: b.availableEquipmentIds ?? null, ...rotationExtras(ctx, null) }));
    });

    // ---------------------------------------------------------- Fotos de progreso (archivo privado local)
    api.put<{ Params: { id: string } }>('/progress-photos/:id/file', { bodyLimit: MAX_IMAGE_BYTES }, async (req) => {
      const ctx = ctxOf(req);
      const p = findById(ctx, 'progress-photos', req.params.id);
      if (!p) throw notFound('Foto');
      if (!Buffer.isBuffer(req.body)) throw badRequest('Envía la imagen como image/jpeg, image/png o image/webp');
      const ext = imageKind(req.body);
      if (!ext) throw badRequest('El archivo no es una imagen JPEG, PNG o WebP válida');
      const dir = resolve(config.PHOTOS_DIR, ctx.userId);
      mkdirSync(dir, { recursive: true });
      const fileName = `${req.params.id}.${ext}`;
      writeFileSync(join(dir, fileName), req.body);
      return ok(update(ctx, 'progress-photos', req.params.id, { fileName, hasFile: true }, { internal: true }));
    });
    api.get<{ Params: { id: string } }>('/progress-photos/:id/file', async (req, reply) => {
      const ctx = ctxOf(req);
      const p = findById(ctx, 'progress-photos', req.params.id);
      if (!p?.fileName) throw notFound('Foto');
      const file = join(resolve(config.PHOTOS_DIR, ctx.userId), String(p.fileName));
      if (!existsSync(file)) throw notFound('Archivo');
      const ext = String(p.fileName).split('.').pop();
      reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff').type(ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
      return readFileSync(file);
    });

    // ---------------------------------------------------------- Release 1 (calentamiento, progresión, estadísticas, copias…)
    registerRelease1(api, db, config, ctxOf, VERSION);

    // ---------------------------------------------------------- CRUD genérico (al final para no tapar rutas específicas)
    const RESOURCES = ENTITIES.map((e) => e.resource);
    for (const resource of RESOURCES) {
      mustSpec(resource);
      const singleton = resource === 'preferences'; // GET/PUT /preferences ya cubren la colección
      if (!singleton) api.get<{ Querystring: Record<string, string> }>(`/${resource}`, async (req) => {
        const q = parse(listQuerySchema.passthrough(), req.query);
        const filters: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.query)) {
          const m = k.match(/^filter\[(\w+)\]$/);
          if (m) filters[m[1]!] = v;
        }
        const r = list(ctxOf(req), resource, { limit: q.limit, cursor: q.cursor, updatedSince: q.updatedSince, includeDeleted: q.includeDeleted as boolean | undefined, filters });
        return ok(r.items, { count: r.items.length, nextCursor: r.nextCursor });
      });
      api.get<{ Params: { id: string } }>(`/${resource}/:id`, async (req) => {
        const r = findById(ctxOf(req), resource, req.params.id);
        if (!r) throw notFound();
        return ok(r);
      });
      if (!singleton) api.post(`/${resource}`, async (req, reply) => {
        const r = create(ctxOf(req), resource, (req.body ?? {}) as Record<string, unknown>);
        reply.code(r.created ? 201 : 200);
        return ok(r.record, { created: r.created });
      });
      api.patch<{ Params: { id: string } }>(`/${resource}/:id`, async (req) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const ifMatch = req.headers['if-match'];
        const expected = ifMatch ? Number(String(ifMatch).replace(/"/g, '')) : typeof body.version === 'number' ? body.version : null;
        return ok(update(ctxOf(req), resource, req.params.id, body, { expectedVersion: expected }));
      });
      api.delete<{ Params: { id: string } }>(`/${resource}/:id`, async (req) => {
        const ctx = ctxOf(req);
        const deleted = softDelete(ctx, resource, req.params.id);
        // Un récord no puede quedarse apuntando a un entrenamiento borrado
        if (resource === 'workouts') svc.rebuildRecords(ctx, all(db, 'SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?', req.params.id).map((r) => String(r.exercise_id)));
        return ok(deleted);
      });
    }
  }, { prefix: '/api/v1' });

  if (surface === 'local') {
    registerServerPanel(app, {
      db, config, version: VERSION, serverId: identity.serverId, serverName: sName, startedAt: serverCtx.startedAt,
      lan: serverCtx.lan, tls: () => { const t = tlsInfo(); return t ? { caSha256: t.caSha256, certSha256: t.certSha256, validTo: t.validTo } : null; }, surfaces: serverCtx.surfaces,
    });
  }

  const stopScheduler = opts.startBackgroundJobs === false
    ? () => {}
    : startBackupScheduler(db, { dir: config.BACKUP_DIR, photosDir: config.PHOTOS_DIR, intervalHours: config.BACKUP_INTERVAL_HOURS, keep: config.BACKUP_KEEP, serverDir: config.SERVER_DATA_DIR }, (m) => app.log.info(m));
  app.addHook('onClose', async () => {
    stopScheduler();
    if (!opts.db) db.close();
  });
  return { app, db, config };
}
