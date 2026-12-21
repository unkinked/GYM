/**
 * RC3 — rutas de la API (/api/v1): información del servidor, sincronización inicial y biblioteca multimedia.
 * Las rutas del panel local (/server) están en routes/panel.ts.
 */
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { type DB, all, get, run } from '../db/database.js';
import type { Ctx } from '../db/repository.js';
import { buildInitialPlan, initialSummary } from '../domain/initial-sync.js';
import { AppError, notFound } from '../lib/errors.js';
import { ok, parse } from '../lib/http.js';
import { nowIso, uuid } from '../lib/util.js';
import { ASSET_TYPES, buildDownloadPlan, getAsset, listAssets, manifestVersion, removedSince, safeMediaPath, sendRanged, thumbMime, withDependencies, type MediaItem } from '../modules/media.js';
import type { ServerSurface } from '../../../shared/types.js';

export const CONTRACT_VERSION = '1.2.0';

export interface Rc3Deps {
  db: DB;
  config: Config;
  version: string;
  surface: ServerSurface;
  serverId: string;
  serverName: string;
  tls: () => { caSha256: string; certSha256: string; validTo: string; caPem: string } | null;
}

// ------------------------------------------------------------------ Ejercicios de la rutina (para planes y cobertura)
/**
 * Rutina activa: la propia (no plantilla) no archivada más reciente; si no hay, la plantilla personal del usuario
 * (la rutina semanal importada se guarda como plantilla personal con user_id, ver importPersonalTemplate).
 */
export const ACTIVE_ROUTINE_SQL = `SELECT id, name FROM routines WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL
                                   ORDER BY is_template ASC, updated_at DESC LIMIT 1`;
export function activeRoutineId(db: DB, userId: string): string | null {
  const r = get(db, ACTIVE_ROUTINE_SQL, userId);
  return r ? String(r.id) : null;
}

/**
 * Ejercicios de un alcance: los activos de la rutina (o de un día) y, si `related`, sus variantes y sustituciones.
 * Los ejercicios inactivos/excluidos de la rutina (p. ej. Farmer Walk) no se incluyen.
 */
export function scopeExerciseIds(db: DB, userId: string, opts: { routineDayId?: string | null; related?: boolean }): string[] {
  const rid = activeRoutineId(db, userId);
  if (!rid && !opts.routineDayId) return [];
  const main = opts.routineDayId
    ? all(db, 'SELECT DISTINCT re.exercise_id FROM routine_exercises re WHERE re.routine_day_id = ? AND re.user_id = ? AND re.deleted_at IS NULL AND re.is_active = 1 AND re.exercise_id IS NOT NULL', opts.routineDayId, userId)
    : all(db, `SELECT DISTINCT re.exercise_id FROM routine_exercises re JOIN routine_days rd ON rd.id = re.routine_day_id
               WHERE rd.routine_id = ? AND rd.deleted_at IS NULL AND re.deleted_at IS NULL AND re.is_active = 1 AND re.exercise_id IS NOT NULL`, rid);
  const ids = new Set(main.map((r) => String(r.exercise_id)));
  if (opts.related) {
    for (const id of [...ids]) {
      for (const r of all(db, 'SELECT variant_exercise_id AS x FROM exercise_variants WHERE exercise_id = ? AND deleted_at IS NULL', id)) ids.add(String(r.x));
      for (const r of all(db, 'SELECT substitute_id AS x FROM exercise_substitutions WHERE exercise_id = ? AND deleted_at IS NULL AND (user_id IS NULL OR user_id = ?)', id, userId)) ids.add(String(r.x));
    }
  }
  return [...ids];
}

function favoriteExerciseIds(db: DB, userId: string): string[] {
  const s = new Set<string>();
  for (const r of all(db, "SELECT exercise_id FROM exercise_ratings WHERE user_id = ? AND deleted_at IS NULL AND rating = 'like'", userId)) s.add(String(r.exercise_id));
  for (const r of all(db, "SELECT exercise_id FROM exercise_preferences WHERE user_id = ? AND deleted_at IS NULL AND classification = 'favorite'", userId)) s.add(String(r.exercise_id));
  return [...s];
}

export function mediaCoverage(db: DB, userId: string | null) {
  const exIds = userId ? scopeExerciseIds(db, userId, { related: false }) : [];
  const withVideo = new Set(all(db, `SELECT DISTINCT em.exercise_id FROM exercise_media em JOIN media_assets a ON a.id = em.asset_id
                                      WHERE a.deleted_at IS NULL AND a.availability = 'available' AND a.published = 1 AND a.review_status <> 'rejected' AND a.asset_type IN ('rendered_video', 'animation') AND em.exercise_id IS NOT NULL`).map((r) => String(r.exercise_id)));
  return { exercises: exIds.length, withVideo: exIds.filter((i) => withVideo.has(i)).length, withoutVideo: exIds.filter((i) => !withVideo.has(i)) };
}

const packHash = (items: MediaItem[]) => createHash('sha256').update(items.map((i) => `${i.id}:${i.sha256}`).sort().join('\n')).digest('hex');
function packs(db: DB, userId: string, items: MediaItem[]) {
  const routine = new Set(scopeExerciseIds(db, userId, { related: true }));
  const defs: Array<{ id: string; name: string; description: string; pick: (i: MediaItem) => boolean }> = [
    { id: 'pack-rutina', name: 'Rutina activa', description: 'Vídeos de los ejercicios de la rutina activa, sus variantes y sustituciones.', pick: (i) => i.exerciseIds.some((e) => routine.has(e)) },
    { id: 'pack-calentamiento', name: 'Calentamiento y vuelta a la calma', description: 'Movilidad y estiramientos.', pick: (i) => i.targetKind === 'warmup' || i.targetKind === 'cooldown' },
    { id: 'pack-completo', name: 'Biblioteca completa', description: 'Todos los vídeos disponibles en el PC.', pick: () => true },
  ];
  return defs.map((d) => {
    const sel = withDependencies(db, items.filter(d.pick)).items;
    const updated = sel.map((i) => String(i.updatedAt)).sort().pop() ?? null;
    return { id: d.id, name: d.name, description: d.description, quality: 'sd' as const, itemCount: sel.length, totalBytes: sel.reduce((a, i) => a + (i.sizeBytes ?? 0), 0), sha256: packHash(sel), updatedAt: updated, itemIds: sel.map((i) => String(i.id)) };
  });
}

// ------------------------------------------------------------------ Completitud de la sincronización
export function syncCompleteness(db: DB, deviceId: string, base: { pendingChangesForDevice: number; openConflicts: number }) {
  const dev = get(db, 'SELECT last_pull_at, last_push_summary, media_wanted FROM devices WHERE id = ?', deviceId);
  const summary = dev?.last_push_summary ? (JSON.parse(String(dev.last_push_summary)) as { applied: number; duplicate: number; conflict: number; rejected: number }) : null;
  const wanted = dev?.media_wanted ? (JSON.parse(String(dev.media_wanted)) as string[]) : [];
  let pendingMedia = 0;
  for (const id of wanted) {
    const a = get(db, "SELECT sha256 FROM media_assets WHERE id = ? AND deleted_at IS NULL AND availability = 'available'", id);
    if (!a) continue;
    if (!get(db, 'SELECT 1 FROM media_downloads WHERE device_id = ? AND asset_id = ? AND sha256 = ?', deviceId, id, a.sha256)) pendingMedia++;
  }
  const blocking = { pendingChangesForDevice: base.pendingChangesForDevice, openConflicts: base.openConflicts, lastPushRejected: summary?.rejected ?? 0, pendingMediaFiles: pendingMedia };
  return { complete: Object.values(blocking).every((n) => n === 0), blocking, lastPullAt: (dev?.last_pull_at as string) ?? null, lastPushSummary: summary };
}

// ------------------------------------------------------------------ Rutas
const recordSchema = z.object({
  entity: z.string().max(60), id: z.string().uuid(), version: z.number().int().positive().optional(),
  updatedAt: z.string().datetime({ offset: true }).optional(), deletedAt: z.string().datetime({ offset: true }).nullable().optional(),
  naturalKey: z.record(z.string(), z.unknown()).optional(),
});
const planSchema = z.object({
  scope: z.enum(['routine', 'day', 'week', 'warmups', 'favorites', 'exercises', 'missing', 'updated', 'all']),
  routineDayId: z.string().uuid().nullable().optional(),
  exerciseIds: z.array(z.string().uuid()).max(500).optional(),
  quality: z.enum(['sd', 'hd']).optional(),
  include: z.object({ warmups: z.boolean().optional() }).optional(),
  // Opcional (añadido el 2026-12-15, compatible con 1.2.0): sólo estos tipos de recurso (más sus dependencias obligatorias). Una app sin motor 3D
  // pide ['rendered_video','thumbnail'] y no descarga avatar, esqueleto ni animaciones GLB.
  assetTypes: z.array(z.enum(ASSET_TYPES)).min(1).max(8).optional(),
  have: z.array(z.object({ id: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(), version: z.number().int().nullable().optional() })).max(5000).optional(),
});

export function registerRc3Api(api: FastifyInstance, deps: Rc3Deps, ctxOf: (req: FastifyRequest) => Ctx): void {
  const { db, config } = deps;

  // --- Servidor (público: sin datos personales)
  api.get('/server/info', async () => {
    const t = deps.surface === 'remote' ? null : deps.tls();
    return ok({
      serverId: deps.serverId, name: deps.serverName, apiVersion: 'v1', version: deps.version, contractVersion: CONTRACT_VERSION, surface: deps.surface,
      tls: t ? { caSha256: t.caSha256, certSha256: t.certSha256, validTo: t.validTo } : null, pairingRequired: true,
      features: { media: true, initialSync: true, remote: config.REMOTE_ENABLED === 'true' }, serverTime: nowIso(),
    });
  });
  api.get('/server/ca.pem', async (_req, reply) => {
    const t = deps.tls();
    if (!t) throw notFound('Certificado de la CA local');
    reply.type('application/x-pem-file').header('Content-Disposition', 'attachment; filename="truegym-local-ca.pem"');
    return t.caPem;
  });

  // --- Sincronización inicial
  api.get('/sync/initial/summary', async (req) => ok(initialSummary(ctxOf(req))));
  api.post('/sync/initial/plan', { bodyLimit: 10 * 1024 * 1024 }, async (req) => {
    const body = parse(z.object({ deviceId: z.string().uuid(), lastSyncAt: z.string().datetime({ offset: true }).nullable().optional(), records: z.array(recordSchema).max(50000) }), req.body);
    if (body.deviceId !== req.auth!.deviceId) throw new AppError(400, 'VALIDATION_ERROR', 'deviceId no coincide con el token');
    return ok(buildInitialPlan(ctxOf(req), body));
  });

  // --- Multimedia
  api.get<{ Querystring: { kind?: string; quality?: string; sinceVersion?: string } }>('/media/manifest', async (req) => {
    const ctx = ctxOf(req);
    const q = req.query;
    const kind = q.kind && ['exercise', 'warmup', 'cooldown', 'shared'].includes(q.kind) ? q.kind : undefined;
    const quality = q.quality && ['sd', 'hd', 'lod0', 'lod1', 'lod2'].includes(q.quality) ? q.quality : undefined;
    const since = q.sinceVersion != null && /^\d+$/.test(q.sinceVersion) ? Number(q.sinceVersion) : undefined;
    const items = listAssets(db, { kind, quality, sinceVersion: since });
    const all_ = since == null ? items : listAssets(db, { kind, quality });
    return ok({ manifestVersion: manifestVersion(db), generatedAt: nowIso(), packs: packs(db, ctx.userId, all_), items, removed: since == null ? [] : removedSince(db, since) }, { count: items.length });
  });
  api.get<{ Params: { exerciseId: string } }>('/media/exercises/:exerciseId', async (req) => {
    const d = listAssets(db, { exerciseId: req.params.exerciseId });
    return ok(d, { count: d.length });
  });
  api.get<{ Params: { slug: string } }>('/media/movements/:slug', async (req) => {
    const d = listAssets(db, { movementSlug: req.params.slug });
    return ok(d, { count: d.length });
  });
  const fileRoute = async (req: FastifyRequest<{ Params: { id: string } }>, reply: import('fastify').FastifyReply, thumb: boolean) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw notFound('Recurso multimedia');
    const a = getAsset(db, req.params.id);
    // Lo no publicado (pendiente de revisión) no se sirve a la app
    if (!a || a.review_status === 'rejected' || Number(a.published ?? 1) !== 1) throw notFound('Recurso multimedia');
    if (thumb) {
      if (!a.thumb_rel_path) throw notFound('Miniatura');
      return sendRanged(req, reply, safeMediaPath(config.MEDIA_DIR, String(a.thumb_rel_path)), thumbMime(String(a.thumb_rel_path)), null);
    }
    if (a.availability !== 'available') throw new AppError(404, 'NOT_FOUND', 'El archivo no está disponible en el servidor (inventario: falta)');
    return sendRanged(req, reply, safeMediaPath(config.MEDIA_DIR, String(a.rel_path)), String(a.content_type), a.sha256 ? String(a.sha256) : null);
  };
  api.get<{ Params: { id: string } }>('/media/files/:id', (req, reply) => fileRoute(req, reply, false));
  api.get<{ Params: { id: string } }>('/media/files/:id/thumb', (req, reply) => fileRoute(req, reply, true));
  api.get<{ Params: { id: string } }>('/media/thumbnails/:id', (req, reply) => fileRoute(req, reply, true));

  api.get('/media/status', async (req) => {
    const ctx = ctxOf(req);
    const rows = all(db, "SELECT kind, asset_type, availability, published, COUNT(*) AS n, COALESCE(SUM(size_bytes),0) AS b FROM media_assets WHERE deleted_at IS NULL AND review_status <> 'rejected' GROUP BY kind, asset_type, availability, published");
    const byKind: Record<string, number> = {};
    const byType: Record<string, number> = {};
    let available = 0, missing = 0, unpublished = 0, totalBytes = 0;
    for (const r of rows) {
      if (r.availability !== 'available') { missing += Number(r.n); continue; }
      if (Number(r.published) !== 1) { unpublished += Number(r.n); continue; }
      available += Number(r.n); totalBytes += Number(r.b);
      byKind[String(r.kind)] = (byKind[String(r.kind)] ?? 0) + Number(r.n);
      byType[String(r.asset_type)] = (byType[String(r.asset_type)] ?? 0) + Number(r.n);
    }
    return ok({ manifestVersion: manifestVersion(db), available, missing, pendingReview: unpublished, totalBytes, byKind, byType, coverage: mediaCoverage(db, ctx.userId) });
  });

  api.post('/media/download-plan', async (req) => {
    const ctx = ctxOf(req);
    const b = parse(planSchema, req.body ?? {});
    const items = listAssets(db, { quality: b.quality });
    const have = b.have ?? [];
    const haveIds = new Set(have.map((h) => h.id));
    let exIds: Set<string> | null = null;
    let pick: (i: MediaItem) => boolean;
    switch (b.scope) {
      case 'routine': case 'week': exIds = new Set(scopeExerciseIds(db, ctx.userId, { related: b.scope === 'routine' })); break;
      case 'day':
        if (!b.routineDayId) throw new AppError(400, 'VALIDATION_ERROR', 'routineDayId es obligatorio con scope "day"');
        exIds = new Set(scopeExerciseIds(db, ctx.userId, { routineDayId: b.routineDayId, related: true })); break;
      case 'favorites': exIds = new Set(favoriteExerciseIds(db, ctx.userId)); break;
      case 'exercises': exIds = new Set(b.exerciseIds ?? []); break;
      default: break;
    }
    const warm = b.scope === 'warmups' || Boolean(b.include?.warmups);
    if (exIds) { const s = exIds; pick = (i) => i.exerciseIds.some((e) => s.has(e)) || (warm && (i.targetKind === 'warmup' || i.targetKind === 'cooldown')); }
    else if (b.scope === 'warmups') pick = (i) => i.targetKind === 'warmup' || i.targetKind === 'cooldown';
    else if (b.scope === 'missing') pick = (i) => !haveIds.has(String(i.id));
    else if (b.scope === 'updated') pick = (i) => haveIds.has(String(i.id));
    else pick = () => true;
    // Lo seleccionado + sus recursos compartidos (avatar, esqueleto, equipamiento…) una sola vez
    const types = b.assetTypes ? new Set<string>(b.assetTypes) : null;
    const { items: sel, unavailableDependencies } = withDependencies(db, items.filter((i) => pick(i) && (!types || types.has(i.assetType))));
    const plan = buildDownloadPlan(sel, have);
    // Se recuerda qué quiere el dispositivo para no declarar la sincronización completa con archivos pendientes
    run(db, 'UPDATE devices SET media_wanted = ? WHERE id = ?', JSON.stringify(plan.items.map((i) => i.id)), req.auth!.deviceId);
    const playable = types ? (['rendered_video', 'animation'] as const).filter((t) => types.has(t)) : ['rendered_video', 'animation'];
    const withVideo = new Set(items.filter((i) => (playable as readonly string[]).includes(i.assetType)).flatMap((i) => i.exerciseIds));
    const missingExerciseIds = exIds ? [...exIds].filter((id) => !withVideo.has(id)) : [];
    const lanPreferred = deps.surface === 'remote';
    return ok({ scope: b.scope, ...plan, surface: deps.surface, lanPreferred, missingExerciseIds, unavailableDependencies });
  });

  api.post('/media/downloads', async (req) => {
    const b = parse(z.object({ items: z.array(z.object({ id: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1).max(5000) }), req.body);
    const ctx = ctxOf(req);
    const results = b.items.map((it) => {
      const a = get(db, 'SELECT sha256, version FROM media_assets WHERE id = ? AND deleted_at IS NULL', it.id);
      if (!a) return { id: it.id, status: 'rejected', reason: 'Recurso desconocido' };
      if (a.sha256 !== it.sha256) return { id: it.id, status: 'rejected', reason: 'SHA-256 distinto del servidor: descarga corrupta o desactualizada' };
      run(db, `INSERT INTO media_downloads (id, user_id, device_id, asset_id, version, sha256, completed_at) VALUES (?,?,?,?,?,?,?)
               ON CONFLICT(device_id, asset_id, version) DO UPDATE SET sha256 = excluded.sha256, completed_at = excluded.completed_at`,
        uuid(), ctx.userId, ctx.deviceId, it.id, Number(a.version), it.sha256, nowIso());
      return { id: it.id, status: 'recorded' };
    });
    return ok({ results, recorded: results.filter((r) => r.status === 'recorded').length, rejected: results.filter((r) => r.status === 'rejected').length });
  });
}
