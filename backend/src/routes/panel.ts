/**
 * RC3 — Panel de administración local: http://localhost:3000/server
 *
 * Sólo en la superficie local (127.0.0.1). Protecciones:
 *  - Host debe ser localhost/127.0.0.1 (evita DNS rebinding desde una web externa).
 *  - /server/api/* exige la cabecera X-Admin-Key (clave en data/server/admin.key; nunca en logs).
 *  - Peticiones de escritura con Origin sólo si el Origin es local.
 */
import { execFile } from 'node:child_process';
import { request as httpsRequest } from 'node:https';
import { existsSync, readFileSync, statSync, statfsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { Config } from '../config.js';
import { type DB, all, get, run, schemaVersion, transaction } from '../db/database.js';
import { AppError, notFound, unauthorized } from '../lib/errors.js';
import { ok, parse } from '../lib/http.js';
import { nowIso } from '../lib/util.js';
import { createPairingCode, invalidatePairingCodes, pairingStatus, authorizeRemoteQr, passwordSchema, setAccess, usernameSchema } from '../modules/auth.js';
import { createBackup, listBackups, nextAutoBackupAt, pruneBackups, resolveBackup, verifyBackup } from '../modules/backup.js';
import { addPerson, listFeedback, listPeople, MAX_PEOPLE, ownerId, requirePerson } from '../modules/people.js';
import { recentEvents, recordEvent } from '../modules/events.js';
import { checkAdminKey, detectLan, hostInfo, type LanAddress } from '../modules/server-host.js';
import { getAsset, listAssets, safeMediaPath, scanMedia, sendRanged, setReview, thumbMime } from '../modules/media.js';
import { mediaCoverage } from './rc3.js';

const here = dirname(fileURLToPath(import.meta.url));
const PANEL_DIR = resolve(here, '../panel');

export interface SurfaceState { surface: 'local' | 'lan' | 'remote'; url: string; listening: boolean; tls: boolean; note?: string }
export interface PanelDeps {
  db: DB;
  config: Config;
  version: string;
  serverId: string;
  serverName: string;
  startedAt: string;
  lan: () => LanAddress | null;
  tls: () => { caSha256: string; certSha256: string; validTo: string } | null;
  surfaces: () => SurfaceState[];
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostOf = (h: string | undefined) => (h ?? '').replace(/:\d+$/, '').toLowerCase();
const isLocalOrigin = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(o);

export function backupStatus(cfg: Config) {
  const list = listBackups(cfg.BACKUP_DIR);
  const last = list[0];
  let verified: boolean | null = null;
  if (last) { try { verified = verifyBackup(last).ok; } catch { verified = false; } }
  return {
    last: last ? { name: last.name, createdAt: last.createdAt, sizeBytes: last.sizeBytes, verified } : null,
    count: list.length, keep: cfg.BACKUP_KEEP, intervalHours: cfg.BACKUP_INTERVAL_HOURS, nextAutoAt: nextAutoBackupAt(), dir: cfg.BACKUP_DIR,
  };
}

export function serverStatus(deps: PanelDeps) {
  const { db, config } = deps;
  const n = (sql: string, ...p: unknown[]) => Number(get(db, sql, ...p)?.n ?? 0);
  const dbPath = resolve(config.DATABASE_PATH);
  const size = ['', '-wal'].reduce((a, ext) => a + (existsSync(dbPath + ext) ? statSync(dbPath + ext).size : 0), 0);
  const reps = Number(get(db, `SELECT COALESCE(SUM(s.reps),0) AS n FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
                               WHERE s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL`)?.n ?? 0);
  const media = get(db, `SELECT SUM(CASE WHEN availability='available' AND published=1 THEN 1 ELSE 0 END) AS a, SUM(CASE WHEN availability<>'available' THEN 1 ELSE 0 END) AS m,
                                SUM(CASE WHEN availability='available' AND published=0 THEN 1 ELSE 0 END) AS u,
                                SUM(CASE WHEN availability='available' AND published=1 AND asset_type IN ('rendered_video','animation') THEN 1 ELSE 0 END) AS anim,
                                COALESCE(SUM(CASE WHEN availability='available' THEN size_bytes END),0) AS b
                           FROM media_assets WHERE deleted_at IS NULL AND review_status <> 'rejected'`);
  let diskFree: number | null = null;
  try { const s = statfsSync(resolve(config.MEDIA_DIR)); diskFree = s.bavail * s.bsize; } catch { /* sin dato */ }
  const cov = mediaCoverage(db, ownerId(db));
  const lan = deps.lan();
  const h = hostInfo();
  return {
    server: { name: deps.serverName, serverId: deps.serverId, version: deps.version, pid: process.pid, startedAt: deps.startedAt, uptimeSeconds: Math.round(process.uptime()), hostname: h.hostname, node: h.node, os: `${h.platform} ${h.osRelease}` },
    surfaces: deps.surfaces(),
    network: { lanAddress: lan?.address ?? null, prefixLength: lan?.prefixLength ?? null, interfaceName: lan?.interfaceName ?? null, profile: lan?.profile ?? null, gateway: lan?.gateway ?? null },
    tls: deps.tls(),
    database: {
      path: config.DATABASE_PATH, sizeBytes: size, schemaVersion: schemaVersion(db), integrity: String(get(db, 'PRAGMA quick_check')?.quick_check ?? 'desconocido'),
      workouts: n('SELECT COUNT(*) AS n FROM workouts WHERE deleted_at IS NULL'), sets: n('SELECT COUNT(*) AS n FROM workout_sets WHERE deleted_at IS NULL'), reps,
      routines: n('SELECT COUNT(*) AS n FROM routines WHERE deleted_at IS NULL AND user_id IS NOT NULL'),
    },
    media: { available: Number(media?.a ?? 0), animations: Number(media?.anim ?? 0), pendingReview: Number(media?.u ?? 0), missing: Number(media?.m ?? 0), totalBytes: Number(media?.b ?? 0), diskFreeBytes: diskFree, coverage: { exercises: cov.exercises, withVideo: cov.withVideo } },
    devices: {
      total: n('SELECT COUNT(*) AS n FROM devices'), active: n('SELECT COUNT(*) AS n FROM devices WHERE revoked_at IS NULL'),
      lastSyncAt: (get(db, 'SELECT MAX(COALESCE(last_push_at, last_pull_at, last_seen_at)) AS t FROM devices WHERE revoked_at IS NULL')?.t as string) ?? null,
    },
    backups: backupStatus(config),
    remote: { enabled: config.REMOTE_ENABLED === 'true', publicUrl: config.PUBLIC_URL || null, reachable: null, mediaAllowed: config.REMOTE_MEDIA === 'true' },
    recentErrors: recentEvents(200, 'error').length,
  };
}

function psJson(cmd: string): Promise<unknown> {
  return new Promise((res) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { timeout: 15000, windowsHide: true }, (err, out) => {
      if (err) return res(null);
      try { res(out.trim() ? JSON.parse(out) : null); } catch { res(null); }
    });
  });
}

/** Comprueba desde este PC que la superficie LAN responde con el certificado esperado. NO equivale a una prueba desde el teléfono. */
function probeLan(host: string, port: number, ca: Buffer | null): Promise<{ ok: boolean; status?: number; error?: string; certSha256?: string }> {
  return new Promise((res) => {
    const req = httpsRequest({ host, port, path: '/api/v1/health', method: 'GET', ca: ca ?? undefined, servername: undefined, timeout: 4000 }, (r) => {
      const cert = (r.socket as import('node:tls').TLSSocket).getPeerX509Certificate?.();
      r.resume();
      res({ ok: r.statusCode === 200, status: r.statusCode, certSha256: cert?.fingerprint256 });
    });
    req.on('timeout', () => { req.destroy(); res({ ok: false, error: 'timeout' }); });
    req.on('error', (e) => res({ ok: false, error: e.message }));
    req.end();
  });
}

export function registerServerPanel(app: FastifyInstance, deps: PanelDeps): void {
  const { db, config } = deps;
  const html = () => readFileSync(join(PANEL_DIR, 'index.html'), 'utf8');
  const js = () => readFileSync(join(PANEL_DIR, 'panel.js'), 'utf8');

  app.register(async (p) => {
    p.addHook('onRequest', async (req, reply) => {
      if (!LOCAL_HOSTS.has(hostOf(req.headers.host))) throw new AppError(403, 'FORBIDDEN', 'El panel sólo está disponible en http://localhost');
      reply.header('X-Frame-Options', 'DENY').header('Referrer-Policy', 'no-referrer').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store')
        .header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      const path = req.url.split('?')[0]!;
      if (!path.startsWith('/server/api/')) return;
      if (!checkAdminKey(config, req.headers['x-admin-key'] as string | undefined)) throw unauthorized('Clave de administración ausente o incorrecta (abre el panel con Open-TrueGymPanel.ps1)');
      const origin = req.headers.origin;
      if (req.method !== 'GET' && origin && !isLocalOrigin(origin)) throw new AppError(403, 'FORBIDDEN', 'Origen no permitido');
    });

    p.get('/server', async (_req, reply) => reply.type('text/html; charset=utf-8').send(html()));
    p.get('/server/', async (_req, reply) => reply.redirect('/server'));
    p.get('/server/panel.js', async (_req, reply) => reply.type('application/javascript; charset=utf-8').send(js()));

    p.get('/server/api/status', async () => ok(serverStatus(deps)));

    // --- Vinculación
    p.post('/server/api/pairing', async (req) => {
      const b = parse(z.object({ minutes: z.number().int().min(1).max(60).optional(), method: z.enum(['qr', 'manual', 'remote']).optional() }), req.body ?? {});
      const remote = b.method === 'remote';
      if (remote && (config.REMOTE_ENABLED !== 'true' || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(config.PUBLIC_URL))) {
        throw new AppError(409, 'INVALID_STATE', 'El acceso por internet no está configurado en este PC. En el Wi-Fi de casa usa «Generar QR».');
      }
      // Una base nueva aún no tiene usuario: lo crea /auth/pair al vincular el primer teléfono
      const c = createPairingCode(db, remote ? 2 : b.minutes ?? config.PAIRING_TTL_MINUTES, b.method === 'manual' ? 'manual' : 'qr');
      if (remote) authorizeRemoteQr(db, c.code);
      const lan = deps.lan();
      const tls = deps.tls();
      const lanSurface = deps.surfaces().find((s) => s.surface === 'lan' && s.listening);
      const qrPayload = {
        t: 'truegym-pair', v: 1, serverId: deps.serverId, name: deps.serverName,
        urls: { lan: lanSurface ? `${lanSurface.url}/api/v1` : null, local: null, remote: config.REMOTE_ENABLED === 'true' && config.PUBLIC_URL ? `${config.PUBLIC_URL.replace(/\/$/, '')}/api/v1` : null },
        code: c.code, exp: c.expiresAt, tls: { caSha256: tls?.caSha256 ?? null, certSha256: tls?.certSha256 ?? null },
      };
      if (remote) {
        qrPayload.urls.lan = null;
        qrPayload.tls = { caSha256: null, certSha256: null };
      }
      const qrSvg = await QRCode.toString(JSON.stringify(qrPayload), { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
      recordEvent({ level: 'info', surface: 'local', message: `Código de vinculación creado (${b.method ?? 'qr'}), caduca ${c.expiresAt}` });
      return ok({ id: c.id, code: c.code, expiresAt: c.expiresAt, qrPayload, qrSvg, lanAvailable: Boolean(lan && lanSurface) });
    });
    p.get<{ Params: { id: string } }>('/server/api/pairing/:id', async (req) => {
      const s = pairingStatus(db, req.params.id);
      if (!s) throw notFound('Código');
      return ok(s);
    });
    p.delete('/server/api/pairing', async () => ok({ invalidated: invalidatePairingCodes(db) }));

    // --- Personas y sugerencias
    p.get('/server/api/people', async () => ok({ max: MAX_PEOPLE, items: listPeople(db) }));
    p.post('/server/api/people', async (req) => {
      const b = parse(z.object({ name: z.string().trim().min(1).max(60), username: usernameSchema, password: passwordSchema }).strict(), req.body);
      // Todo o nada: sin acceso, la persona ocuparía una plaza sin poder entrar
      const r = transaction(db, () => {
        const person = addPerson(db, b.name);
        setAccess(db, person.id, b.username, b.password);
        return person;
      });
      recordEvent({ level: 'info', surface: 'local', message: 'Persona añadida desde el panel' });
      return ok(r);
    });
    p.put<{ Params: { id: string } }>('/server/api/people/:id/access', async (req) => {
      const b = parse(z.object({ username: usernameSchema, password: passwordSchema }).strict(), req.body);
      requirePerson(db, req.params.id);
      setAccess(db, req.params.id, b.username, b.password);
      recordEvent({ level: 'info', surface: 'local', message: 'Acceso con contraseña cambiado desde el panel' });
      return ok({ updated: true });
    });
    p.get('/server/api/feedback', async () => ok(listFeedback(db)));

    // --- Dispositivos
    p.get('/server/api/devices', async () => ok(all(db, 'SELECT id, user_id, name, platform, paired_via, created_at, last_seen_at, last_push_at, last_pull_at, revoked_at FROM devices ORDER BY created_at').map((d) => ({
      id: d.id, personId: d.user_id, name: d.name, platform: d.platform, pairedVia: d.paired_via ?? null, createdAt: d.created_at, lastSeenAt: d.last_seen_at, lastPushAt: d.last_push_at, lastPullAt: d.last_pull_at ?? null, revokedAt: d.revoked_at,
    }))));
    p.post<{ Params: { id: string } }>('/server/api/devices/:id/revoke', async (req) => {
      const d = get(db, 'SELECT id FROM devices WHERE id = ?', req.params.id);
      if (!d) throw notFound('Dispositivo');
      run(db, 'UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', nowIso(), req.params.id);
      run(db, 'UPDATE refresh_tokens SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL', nowIso(), req.params.id);
      recordEvent({ level: 'info', surface: 'local', message: 'Dispositivo revocado desde el panel' });
      return ok({ revoked: true });
    });

    // --- Copias
    p.get('/server/api/backups', async () => ok({ status: backupStatus(config), items: listBackups(config.BACKUP_DIR).map((b) => ({ name: b.name, kind: b.kind, sizeBytes: b.sizeBytes, createdAt: b.createdAt, label: b.label, hasPhotos: b.hasPhotos })) }));
    p.post('/server/api/backups', async () => {
      const b = createBackup(db, config.BACKUP_DIR, { photosDir: config.PHOTOS_DIR, label: 'panel', serverDir: config.SERVER_DATA_DIR });
      const pruned = pruneBackups(config.BACKUP_DIR, config.BACKUP_KEEP);
      return ok({ name: b.name, sizeBytes: b.sizeBytes, integrity: b.manifest.integrity, counts: b.manifest.counts, pruned });
    });
    p.post<{ Params: { name: string } }>('/server/api/backups/:name/verify', async (req) => {
      const info = resolveBackup(config.BACKUP_DIR, req.params.name);
      if (!info) throw notFound('Copia');
      return ok(verifyBackup(info));
    });

    // --- Multimedia
    p.get('/server/api/media', async () => {
      const items = listAssets(db, { includeUnavailable: true, includeUnpublished: true });
      return ok(items.map((i) => ({ id: i.id, title: i.title, kind: i.targetKind, assetType: i.assetType, format: i.format, angle: i.angle, quality: i.quality, published: i.published, dependencies: i.dependencies.length, exerciseId: i.exerciseId, movementSlug: i.movementSlug, availability: i.availability, reviewStatus: i.reviewStatus, sizeBytes: i.sizeBytes, license: i.license, author: i.author, sourceUrl: i.sourceUrl, durationSeconds: i.durationSeconds, resolution: i.resolution, hasThumbnail: Boolean(i.thumbnailUrl), exerciseName: i.exerciseId ? (get(db, 'SELECT name FROM exercises WHERE id = ?', i.exerciseId)?.name ?? null) : null })), { count: items.length });
    });
    // Vista previa para revisar ANTES de publicar: sirve también lo no publicado, sólo en localhost y con clave
    p.get<{ Params: { id: string }; Querystring: { thumb?: string } }>('/server/api/media/:id/preview', async (req, reply) => {
      const a = getAsset(db, req.params.id);
      if (!a || a.availability !== 'available') throw notFound('Recurso multimedia');
      if (req.query.thumb === '1') {
        if (!a.thumb_rel_path) throw notFound('Miniatura');
        return sendRanged(req, reply, safeMediaPath(config.MEDIA_DIR, String(a.thumb_rel_path)), thumbMime(String(a.thumb_rel_path)), null);
      }
      return sendRanged(req, reply, safeMediaPath(config.MEDIA_DIR, String(a.rel_path)), String(a.content_type), a.sha256 ? String(a.sha256) : null);
    });
    p.post('/server/api/media/scan', async () => ok(await scanMedia(db, config.MEDIA_DIR)));
    // Revisión técnica/visual y publicación (sólo lo publicado llega a la app)
    p.post<{ Params: { id: string } }>('/server/api/media/:id/review', async (req) => {
      const b = parse(z.object({
        reviewStatus: z.enum(['pending_review', 'technical_ok', 'visual_reviewed', 'rejected']).optional(),
        reviewNotes: z.string().max(500).nullable().optional(), published: z.boolean().optional(),
      }), req.body ?? {});
      setReview(db, req.params.id, b);
      recordEvent({ level: 'info', surface: 'local', message: `Recurso multimedia revisado (${b.reviewStatus ?? 'sin cambio'}${b.published == null ? '' : b.published ? ', publicado' : ', retirado'})` });
      return ok({ id: req.params.id, ...b });
    });

    // --- Errores y conectividad
    p.get<{ Querystring: { level?: string } }>('/server/api/events', async (req) => {
      const lvl = req.query.level === 'error' || req.query.level === 'warn' || req.query.level === 'info' ? req.query.level : undefined;
      return ok(recentEvents(100, lvl));
    });
    // Parada ordenada (usada por Stop-TrueGym.ps1): cierra superficies y base antes de salir
    p.post('/server/api/shutdown', async () => {
      recordEvent({ level: 'info', surface: 'local', message: 'Parada solicitada desde este PC' });
      setTimeout(() => process.emit('SIGTERM' as never), 300).unref();
      return ok({ stopping: true });
    });
    p.post('/server/api/connectivity', async () => {
      const lan = detectLan(config, true);
      const tlsDir = join(resolve(config.SERVER_DATA_DIR), 'tls');
      const ca = existsSync(join(tlsDir, 'ca.crt')) ? readFileSync(join(tlsDir, 'ca.crt')) : null;
      const lanSurface = deps.surfaces().find((s) => s.surface === 'lan');
      const probe = lan && lanSurface?.listening ? await probeLan(lan.address, config.LAN_PORT, ca) : { ok: false, error: 'Superficie LAN no activa' };
      const fw = process.platform === 'win32'
        ? await psJson(`$r = Get-NetFirewallRule -DisplayName 'TRUE Gym LAN*' -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ name=$_.DisplayName; enabled=[string]$_.Enabled; profile=[string]$_.Profile; action=[string]$_.Action } }; if ($r) { $r | ConvertTo-Json -Compress } else { '[]' }`)
        : null;
      let remote: { ok: boolean; status?: number; error?: string } | null = null;
      if (config.REMOTE_ENABLED === 'true' && config.PUBLIC_URL) {
        try {
          const r = await fetch(`${config.PUBLIC_URL.replace(/\/$/, '')}/api/v1/health`, { signal: AbortSignal.timeout(5000), headers: { 'ngrok-skip-browser-warning': '1' } });
          remote = { ok: r.ok, status: r.status };
        } catch (e) { remote = { ok: false, error: (e as Error).message }; }
      }
      return ok({
        checkedAt: nowIso(), lan, surfaces: deps.surfaces(), lanProbeFromThisPc: probe,
        firewallRules: fw ? [fw].flat() : [], firewallNote: 'Una prueba desde este PC no demuestra que el teléfono pueda conectar: el firewall de Windows sólo filtra tráfico entrante de otros equipos.',
        remote,
      });
    });
  });
}
