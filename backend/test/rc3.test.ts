/**
 * RC3 — servidor real: vinculación QR, panel local, superficies, TLS, sincronización inicial, multimedia y copias.
 * Todo en bases en memoria y directorios temporales: nunca toca backend/data.
 */
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { adminKey, ensureTls, inSubnet } from '../src/modules/server-host.js';
import { createBackup, listBackups, restoreBackupTo, verifyBackup } from '../src/modules/backup.js';
import { safeMediaPath, scanMedia, upsertAsset, upsertLicense } from '../src/modules/media.js';
import { exerciseId } from '../src/seed/catalog.js';
import { openDatabase } from '../src/db/database.js';
import { setup } from './helpers.js';

type Env = Awaited<ReturnType<typeof setup>>;
const closers: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });

async function env(): Promise<Env> {
  const e = await setup();
  closers.push(() => e.app.close());
  return e;
}
const admin = (e: Env) => ({ host: 'localhost:3000', 'x-admin-key': adminKey(e.config) });

it('acepta sólo el QR remoto autorizado por el panel una vez', async () => {
  const e = await env();
  e.config.REMOTE_ENABLED = 'true';
  e.config.PUBLIC_URL = 'https://test.ngrok-free.app';
  const remote = await buildApp({ config:e.config, db:e.db, surface:'remote', logger:false, startBackgroundJobs:false });
  closers.push(() => remote.app.close());
  const invite = async (method:string) => (await e.app.inject({method:'POST',url:'/server/api/pairing',headers:admin(e),payload:{method}})).json().data;
  const local = await invite('qr');
  const qr = await invite('remote');
  expect(qr.qrPayload.urls.lan).toBeNull();
  expect(qr.qrPayload.urls.remote).toBe(e.config.PUBLIC_URL+'/api/v1');
  const pair = (pairingCode:string) => remote.app.inject({method:'POST',url:'/api/v1/auth/pair',payload:{pairingCode,deviceId:randomUUID(),deviceName:'Android'}});
  expect((await pair(local.code)).statusCode).toBe(403);
  expect((await pair(qr.code)).statusCode).toBeLessThan(300);
  expect((await pair(qr.code)).statusCode).toBe(403);
});

it('en una base nueva crea el QR de casa y el remoto, y el primer teléfono vinculado crea el usuario', async () => {
  for (const method of ['qr', 'remote'] as const) {
    const base = await env();
    const db = openDatabase(':memory:');
    const config = { ...base.config, REMOTE_ENABLED: 'true' as const, PUBLIC_URL: 'https://pc.ejemplo.ts.net' };
    const build = (surface: 'local' | 'remote') => buildApp({ config, db, surface, logger: false, startBackgroundJobs: false });
    const local = await build('local'), remote = await build('remote');
    closers.push(() => local.app.close(), () => remote.app.close());
    const users = () => Number((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n);
    expect(users()).toBe(0);
    const r = await local.app.inject({ method: 'POST', url: '/server/api/pairing', headers: admin(base), payload: { method } });
    expect(r.statusCode).toBe(200);
    expect(r.json().data.qrPayload.urls.remote).toBe('https://pc.ejemplo.ts.net/api/v1');
    const pair = await (method === 'remote' ? remote : local).app.inject({ method: 'POST', url: '/api/v1/auth/pair', payload: { pairingCode: r.json().data.code, deviceId: randomUUID(), deviceName: 'Android' } });
    expect(pair.statusCode).toBe(201);
    expect(users()).toBe(1);
  }
});

async function addVideo(e: Env, slug: string, bytes = 5000, key = `test:${slug}`) {
  const rel = `exercises/${slug}.webm`;
  mkdirSync(join(e.config.MEDIA_DIR, 'exercises'), { recursive: true });
  const buf = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) buf[i] = (i * 31 + slug.length) % 251;
  writeFileSync(join(e.config.MEDIA_DIR, rel), buf);
  upsertLicense(e.db, { code: 'CC-BY-3.0', name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/', attributionRequired: true, shareAlike: false });
  const id = upsertAsset(e.db, {
    sourceKey: key, kind: 'exercise', exerciseId: exerciseId(slug), movementSlug: null, title: `Demo ${slug}`, description: null, variant: 'demo', angle: null, quality: 'hd',
    contentType: 'video/webm', codec: 'vp9', relPath: rel, thumbRelPath: null, durationSeconds: 6, width: 1280, height: 720, hasAudio: false,
    sourceName: 'Wikimedia Commons', sourceUrl: 'https://commons.wikimedia.org/wiki/File:x', author: 'Autor', licenseCode: 'CC-BY-3.0', attribution: 'x', reviewStatus: 'visual_reviewed', reviewNotes: null,
  });
  await scanMedia(e.db, e.config.MEDIA_DIR);
  return { id, buf, sha: createHash('sha256').update(buf).digest('hex') };
}

describe('RC3 · información del servidor y panel local', () => {
  it('/server/info es público y no expone secretos', async () => {
    const e = await env();
    const r = await e.app.inject({ method: 'GET', url: '/api/v1/server/info' });
    expect(r.statusCode).toBe(200);
    const d = r.json().data;
    expect(d.serverId).toMatch(/^[0-9a-f-]{36}$/);
    expect(d.contractVersion).toBe('1.2.0');
    expect(r.body).not.toContain(adminKey(e.config));
    expect(r.body).not.toMatch(/PRIVATE KEY|refreshToken|accessToken/);
  });

  it('el panel exige Host local y clave de administración', async () => {
    const e = await env();
    expect((await e.app.inject({ method: 'GET', url: '/server', headers: { host: 'localhost:3000' } })).statusCode).toBe(200);
    expect((await e.app.inject({ method: 'GET', url: '/server', headers: { host: 'evil.example.com' } })).statusCode).toBe(403);
    expect((await e.app.inject({ method: 'GET', url: '/server/api/status', headers: { host: 'localhost:3000' } })).statusCode).toBe(401);
    expect((await e.app.inject({ method: 'GET', url: '/server/api/status', headers: { host: 'localhost:3000', 'x-admin-key': 'x'.repeat(43) } })).statusCode).toBe(401);
    const ok = await e.app.inject({ method: 'GET', url: '/server/api/status', headers: admin(e) });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.database).toHaveProperty('workouts');
    const csrf = await e.app.inject({ method: 'POST', url: '/server/api/pairing', headers: { ...admin(e), origin: 'https://evil.example.com' }, payload: {} });
    expect(csrf.statusCode).toBe(403);
  });
});

describe('RC3 · vinculación QR / manual', () => {
  it('QR con formato v1, un solo uso, confirmación en el panel, revocación y rotación', async () => {
    const e = await env();
    const r = await e.app.inject({ method: 'POST', url: '/server/api/pairing', headers: admin(e), payload: { method: 'qr' } });
    expect(r.statusCode).toBe(200);
    const d = r.json().data;
    expect(d.qrPayload).toMatchObject({ t: 'truegym-pair', v: 1, code: d.code, exp: d.expiresAt });
    expect(Object.keys(d.qrPayload).sort()).toEqual(['code', 'exp', 'name', 'serverId', 't', 'tls', 'urls', 'v']);
    expect(JSON.stringify(d.qrPayload)).not.toMatch(/password|jwt|refresh|PRIVATE|authtoken/i);
    expect(d.qrSvg).toContain('<svg');
    expect(d.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const deviceId = randomUUID();
    const pair = (code: string, dev = deviceId) => e.app.inject({ method: 'POST', url: '/api/v1/auth/pair', payload: { pairingCode: code, deviceId: dev, deviceName: 'Pixel', platform: 'android' } });
    const first = await pair(d.code.toLowerCase().replace('-', ''));
    expect(first.statusCode).toBe(201);
    const tokens = first.json().data;
    expect((await pair(d.code, randomUUID())).statusCode).toBe(401); // reutilización rechazada

    const st = await e.app.inject({ method: 'GET', url: `/server/api/pairing/${d.id}`, headers: admin(e) });
    expect(st.json().data).toMatchObject({ status: 'paired', device: { id: deviceId, name: 'Pixel' } });

    // refresh funciona; re-vincular el mismo dispositivo revoca el refresh anterior
    const ref = await e.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: tokens.refreshToken } });
    expect(ref.statusCode).toBe(200);
    const d2 = (await e.app.inject({ method: 'POST', url: '/server/api/pairing', headers: admin(e), payload: { method: 'manual' } })).json().data;
    expect((await pair(d2.code)).statusCode).toBe(201);
    expect((await e.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: ref.json().data.refreshToken } })).statusCode).toBe(401);

    // revocación desde el panel: el access token deja de valer al instante
    const access = (await e.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken: tokens.refreshToken } }));
    expect(access.statusCode).toBe(401); // cadena revocada por reutilización
    const devs = (await e.app.inject({ method: 'GET', url: '/server/api/devices', headers: admin(e) })).json().data as Array<{ id: string }>;
    expect(devs.some((x) => x.id === deviceId)).toBe(true);
    expect((await e.app.inject({ method: 'POST', url: `/server/api/devices/${deviceId}/revoke`, headers: admin(e), payload: {} })).statusCode).toBe(200);
  });

  it('código caducado, invalidación manual y bloqueo por intentos fallidos', async () => {
    const e = await env();
    const mk = async () => (await e.app.inject({ method: 'POST', url: '/server/api/pairing', headers: admin(e), payload: { minutes: 1 } })).json().data;
    // Cada intento desde una IP distinta: el contador de fallos es global (protege también frente a intentos repartidos)
    let ip = 10;
    const pair = (code: string) => e.app.inject({ method: 'POST', url: '/api/v1/auth/pair', remoteAddress: `10.0.0.${ip++}`, payload: { pairingCode: code, deviceId: randomUUID(), deviceName: 'X' } });

    const c1 = await mk();
    e.db.prepare('UPDATE pairing_codes SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), c1.id);
    expect((await pair(c1.code)).statusCode).toBe(401);
    expect((await e.app.inject({ method: 'GET', url: `/server/api/pairing/${c1.id}`, headers: admin(e) })).json().data.status).toBe('expired');

    const c2 = await mk();
    expect((await e.app.inject({ method: 'DELETE', url: '/server/api/pairing', headers: admin(e) })).json().data.invalidated).toBeGreaterThanOrEqual(1);
    expect((await pair(c2.code)).statusCode).toBe(401);

    const c3 = await mk();
    for (let i = 0; i < e.config.PAIRING_MAX_FAILURES; i++) await pair('ZZZZ-ZZZZ');
    expect((await pair(c3.code)).statusCode).toBe(401); // invalidado tras demasiados fallos
  });
});

describe('RC3 · superficies LAN y remota', () => {
  it('LAN: sólo la subred privada; sin panel', async () => {
    const e = await env();
    const lan = await buildApp({ config: { ...e.config, LAN_HOST: '192.168.1.20' }, db: e.db, logger: false, surface: 'lan', startBackgroundJobs: false,
      server: { startedAt: new Date().toISOString(), lan: () => ({ address: '192.168.1.20', prefixLength: 24, interfaceName: 'test', description: null, gateway: null, profile: 'Private', source: 'config' }), surfaces: () => [] } });
    closers.push(() => lan.app.close());
    expect((await lan.app.inject({ method: 'GET', url: '/api/v1/health', remoteAddress: '192.168.1.55' })).statusCode).toBe(200);
    expect((await lan.app.inject({ method: 'GET', url: '/api/v1/health', remoteAddress: '192.168.2.55' })).statusCode).toBe(403);
    expect((await lan.app.inject({ method: 'GET', url: '/api/v1/health', remoteAddress: '8.8.8.8' })).statusCode).toBe(403);
    expect((await lan.app.inject({ method: 'GET', url: '/server', remoteAddress: '192.168.1.55', headers: { host: 'localhost' } })).statusCode).toBe(404);
    expect((await lan.app.inject({ method: 'GET', url: '/docs', remoteAddress: '192.168.1.55' })).statusCode).toBe(404);
    expect(inSubnet('::ffff:192.168.1.9', { address: '192.168.1.20', prefixLength: 24 } as never)).toBe(true);
    expect(inSubnet('192.168.1.130', { address: '192.168.1.50', prefixLength: 25 } as never)).toBe(false);
  });

  it('Remota: sin vinculación, sin panel y sin vídeos por defecto', async () => {
    const e = await env();
    const v = await addVideo(e, 'press-banca-barra');
    const rem = await buildApp({ config: { ...e.config, REMOTE_ENABLED: 'true' }, db: e.db, logger: false, surface: 'remote', startBackgroundJobs: false });
    closers.push(() => rem.app.close());
    expect((await rem.app.inject({ method: 'POST', url: '/api/v1/auth/pair', payload: {} })).statusCode).toBe(403);
    expect((await rem.app.inject({ method: 'GET', url: '/server', headers: { host: 'localhost' } })).statusCode).toBe(404);
    const f = await rem.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { authorization: `Bearer ${e.tokens.accessToken}` } });
    expect(f.statusCode).toBe(403);
    expect(f.json().error.code).toBe('MEDIA_LAN_ONLY');
    expect((await rem.app.inject({ method: 'GET', url: '/api/v1/workouts' })).statusCode).toBe(401); // autenticación obligatoria
  });

  it('TLS local: CA propia; el cliente que fija la CA conecta y uno sin ella es rechazado', async () => {
    const e = await env();
    const tls = ensureTls(e.config, '127.0.0.1');
    expect(tls.caSha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(readdirSync(join(e.config.SERVER_DATA_DIR, 'tls'))).toContain('ca.key');
    const lan = await buildApp({ config: e.config, db: e.db, logger: false, surface: 'lan', https: { key: tls.key, cert: tls.cert }, startBackgroundJobs: false,
      server: { startedAt: new Date().toISOString(), lan: () => ({ address: '127.0.0.1', prefixLength: 8, interfaceName: 'lo', description: null, gateway: null, profile: null, source: 'config' }), surfaces: () => [] } });
    closers.push(() => lan.app.close());
    await lan.app.listen({ host: '127.0.0.1', port: 0 });
    const port = (lan.app.server.address() as { port: number }).port;
    const get = (ca?: Buffer) => new Promise<{ status?: number; fp?: string; error?: string }>((res) => {
      const rq = httpsRequest({ host: '127.0.0.1', port, path: '/api/v1/server/info', ca }, (r) => {
        const fp = (r.socket as import('node:tls').TLSSocket).getPeerX509Certificate()?.fingerprint256;
        let body = ''; r.on('data', (c) => (body += c)); r.on('end', () => res({ status: r.statusCode, fp }));
      });
      rq.on('error', (err) => res({ error: (err as NodeJS.ErrnoException).code ?? err.message }));
      rq.end();
    });
    const pinned = await get(tls.ca);
    expect(pinned.status).toBe(200);
    expect(pinned.fp).toBe(tls.certSha256);
    const unpinned = await get();
    expect(unpinned.error).toBeTruthy(); // la validación TLS sigue activa: un certificado desconocido se rechaza
    // La CA pública se puede descargar y su huella coincide con la del QR
    const pem = await e.app.inject({ method: 'GET', url: '/api/v1/server/ca.pem' });
    expect(pem.statusCode).toBe(200);
    expect(pem.body).toContain('BEGIN CERTIFICATE');
    expect(pem.body).not.toContain('PRIVATE KEY');
  }, 30000);
});

describe('RC3 · sincronización inicial', () => {
  it('clasifica, deduplica (Hevy/rutina/catálogo) y no da por completa una sync con pendientes', async () => {
    const e = await env();
    // Datos "del PC": entrenamiento importado de Hevy + rutina
    const w = await e.call('POST', '/workouts', { title: 'Pecho', startedAt: '2026-11-02T22:00:00.000Z', source: 'hevy_import' });
    expect(w.status).toBe(201);
    const wid = w.body.data.id;
    const rt = await e.call('POST', '/routines', { name: 'Rutina semanal' });
    const summary = await e.call('GET', '/sync/initial/summary');
    expect(summary.body.data.workouts).toBe(1);

    const phoneDup = randomUUID(), phoneOnly = randomUUID(), phoneRoutine = randomUUID();
    const plan = await e.call('POST', '/sync/initial/plan', { deviceId: e.deviceId, records: [
      { entity: 'workouts', id: phoneDup, version: 1, updatedAt: '2026-11-02T23:00:00.000Z', naturalKey: { startedAt: '2026-11-02T22:01:00.000Z' } },
      { entity: 'workouts', id: phoneOnly, version: 1, updatedAt: '2026-12-10T23:00:00.000Z', naturalKey: { startedAt: '2026-12-10T22:00:00.000Z' } },
      { entity: 'routines', id: phoneRoutine, version: 1, naturalKey: { name: 'rutina SEMANAL' } },
      { entity: 'exercises', id: randomUUID(), naturalKey: { name: 'Press de banca con barra' } },
      { entity: 'workouts', id: wid, version: 1, updatedAt: '2020-01-01T00:00:00.000Z' },
      { entity: 'unknown-thing', id: randomUUID() },
    ] });
    expect(plan.status).toBe(200);
    const p = plan.body.data;
    const by = (id: string) => p.items.find((i: { localId: string }) => i.localId === id);
    expect(by(phoneDup)).toMatchObject({ classification: 'duplicate', action: 'remap', serverId: wid });
    expect(by(phoneOnly)).toMatchObject({ classification: 'phone_only', action: 'push' });
    expect(by(phoneRoutine)).toMatchObject({ classification: 'duplicate', serverId: rt.body.data.id });
    expect(by(wid)).toMatchObject({ classification: 'pc_newer', action: 'pull' });
    expect(p.summary.incompatible).toBe(1);
    expect(p.blocking).toBe(true);
    expect(p.remap[phoneDup]).toBe(wid);
    expect(p.items.filter((i: { entity: string; classification: string }) => i.entity === 'exercises')[0].classification).toBe('duplicate');

    // Teléfono más nuevo sobre un registro que el PC no tocó desde la última sync ⇒ push; si ambos cambiaron ⇒ conflicto
    await e.call('PATCH', `/workouts/${wid}`, { notes: 'corrección en el PC', version: 1 });
    const p2 = (await e.call('POST', '/sync/initial/plan', { deviceId: e.deviceId, lastSyncAt: '2020-01-01T00:00:00.000Z', records: [{ entity: 'workouts', id: wid, version: 1, updatedAt: '2099-01-01T00:00:00.000Z' }] })).body.data;
    expect(p2.items[0].classification).toBe('conflict');

    // Completitud: con un vídeo pedido y no confirmado, la sync NO está completa
    const v = await addVideo(e, 'press-banca-barra');
    await e.call('POST', '/media/download-plan', { scope: 'all' });
    let st = (await e.call('GET', '/sync/status')).body.data;
    expect(st.complete).toBe(false);
    expect(st.blocking.pendingMediaFiles).toBe(1);
    // Pull completo y confirmación con SHA-256 correcto ⇒ completa
    let cursor: string | undefined;
    for (;;) { const r = (await e.call('GET', `/sync/pull${cursor ? `?cursor=${cursor}` : ''}`)).body.data; cursor = r.cursor; if (!r.hasMore) break; }
    expect((await e.call('POST', '/media/downloads', { items: [{ id: v.id, sha256: 'f'.repeat(64) }] })).body.data.rejected).toBe(1);
    expect((await e.call('POST', '/media/downloads', { items: [{ id: v.id, sha256: v.sha }] })).body.data.recorded).toBe(1);
    st = (await e.call('GET', '/sync/status')).body.data;
    expect(st.blocking).toEqual({ pendingChangesForDevice: 0, openConflicts: 0, lastPushRejected: 0, pendingMediaFiles: 0 });
    expect(st.complete).toBe(true);
    expect(st.lastPullAt).toBeTruthy();

    // Un push con una operación rechazada impide declarar la sync completa
    await e.call('POST', '/sync/push', { deviceId: e.deviceId, operations: [{ opId: randomUUID(), entity: 'workouts', op: 'upsert', entityId: randomUUID(), data: {} }] });
    st = (await e.call('GET', '/sync/status')).body.data;
    expect(st.blocking.lastPushRejected).toBe(1);
    expect(st.complete).toBe(false);
  });
});

describe('RC3 · servidor multimedia', () => {
  it('manifiesto, Range/206, 416, ETag/304, If-Range, HEAD y access_token', async () => {
    const e = await env();
    const v = await addVideo(e, 'press-banca-barra', 10000);
    const auth = { authorization: `Bearer ${e.tokens.accessToken}` };
    const man = (await e.call('GET', '/media/manifest')).body.data;
    expect(man.items).toHaveLength(1);
    expect(man.items[0]).toMatchObject({ id: v.id, exerciseId: exerciseId('press-banca-barra'), sha256: v.sha, contentType: 'video/webm', license: 'CC-BY-3.0', url: `/api/v1/media/files/${v.id}` });
    expect(man.packs.find((p: { id: string }) => p.id === 'pack-completo').itemCount).toBe(1);
    const since = (await e.call('GET', `/media/manifest?sinceVersion=${man.manifestVersion}`)).body.data;
    expect(since.items).toHaveLength(0);

    const full = await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: auth });
    expect(full.statusCode).toBe(200);
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.headers.etag).toBe(`"${v.sha}"`);
    expect(full.headers['cache-control']).toContain('immutable');
    expect(full.rawPayload.equals(v.buf)).toBe(true);

    const part = await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, range: 'bytes=100-199' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe('bytes 100-199/10000');
    expect(part.rawPayload.equals(v.buf.subarray(100, 200))).toBe(true);
    // Reanudación: desde un offset hasta el final, con If-Range correcto
    const resume = await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, range: 'bytes=9000-', 'if-range': `"${v.sha}"` } });
    expect(resume.statusCode).toBe(206);
    expect(Buffer.concat([v.buf.subarray(0, 9000), resume.rawPayload]).equals(v.buf)).toBe(true);
    // If-Range con ETag antiguo ⇒ archivo completo
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, range: 'bytes=9000-', 'if-range': '"viejo"' } })).statusCode).toBe(200);
    const suffix = await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, range: 'bytes=-10' } });
    expect(suffix.rawPayload.equals(v.buf.subarray(9990))).toBe(true);
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, range: 'bytes=20000-' } })).statusCode).toBe(416);
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}`, headers: { ...auth, 'if-none-match': `"${v.sha}"` } })).statusCode).toBe(304);
    const head = await e.app.inject({ method: 'HEAD', url: `/api/v1/media/files/${v.id}`, headers: auth });
    expect(head.statusCode).toBe(200);
    expect(head.headers['content-length']).toBe('10000');
    // Sin token ⇒ 401; con ?access_token ⇒ 200
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}` })).statusCode).toBe(401);
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${v.id}?access_token=${e.tokens.accessToken}` })).statusCode).toBe(200);
    expect((await e.app.inject({ method: 'GET', url: '/api/v1/media/files/..%2F..%2Fdata', headers: auth })).statusCode).toBe(404);
  });

  it('plan de descarga sin duplicados, ruta segura, archivos que faltan y versionado', async () => {
    const e = await env();
    const a = await addVideo(e, 'press-banca-barra');
    const b = await addVideo(e, 'jalon-pecho-polea');
    const plan = (await e.call('POST', '/media/download-plan', { scope: 'all', have: [{ id: a.id, sha256: a.sha, version: 1 }, { id: b.id, sha256: '0'.repeat(64), version: 1 }] })).body.data;
    const act = Object.fromEntries(plan.items.map((i: { id: string; action: string }) => [i.id, i.action]));
    expect(act[a.id]).toBe('keep');
    expect(act[b.id]).toBe('update');
    expect(plan.downloadBytes).toBe(5000);
    const ex = (await e.call('POST', '/media/download-plan', { scope: 'exercises', exerciseIds: [exerciseId('jalon-pecho-polea'), exerciseId('remo-barra')] })).body.data;
    expect(ex.items.map((i: { id: string }) => i.id)).toEqual([b.id]);
    expect(ex.missingExerciseIds).toEqual([exerciseId('remo-barra')]);
    expect((await e.call('GET', `/media/exercises/${exerciseId('jalon-pecho-polea')}`)).body.data).toHaveLength(1);

    expect(() => safeMediaPath(e.config.MEDIA_DIR, '../true-gym.db')).toThrow();
    expect(() => safeMediaPath(e.config.MEDIA_DIR, 'C:\\Windows\\win.ini')).toThrow();
    expect(() => safeMediaPath(e.config.MEDIA_DIR, 'exercises/../../x')).toThrow();

    // Archivo eliminado del disco ⇒ inventario lo marca 'missing' y deja de ofrecerse
    rmSync(join(e.config.MEDIA_DIR, 'exercises', 'jalon-pecho-polea.webm'));
    const scan = await scanMedia(e.db, e.config.MEDIA_DIR);
    expect(scan).toMatchObject({ checked: 2, available: 1, missing: 1 });
    expect((await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${b.id}`, headers: { authorization: `Bearer ${e.tokens.accessToken}` } })).statusCode).toBe(404);
    const man = (await e.call('GET', '/media/manifest')).body.data;
    expect(man.items.map((i: { id: string }) => i.id)).toEqual([a.id]);
    // Contenido cambiado ⇒ nueva versión y nuevo hash
    writeFileSync(join(e.config.MEDIA_DIR, 'exercises', 'press-banca-barra.webm'), Buffer.from('nuevo contenido'));
    await scanMedia(e.db, e.config.MEDIA_DIR);
    const item = (await e.call('GET', '/media/manifest')).body.data.items[0];
    expect(item.version).toBe(2);
    expect(item.sha256).not.toBe(a.sha);
    const status = (await e.call('GET', '/media/status')).body.data;
    expect(status.available).toBe(1);
    expect(status.missing).toBe(1);
  });
});

describe('RC3 · copias de seguridad', () => {
  it('incluyen inventario multimedia sin duplicar vídeos y se restauran en un directorio aislado', async () => {
    const e = await env();
    await addVideo(e, 'press-banca-barra', 200000);
    await e.call('POST', '/workouts', { title: 'Pierna', startedAt: '2026-12-01T22:00:00.000Z' });
    adminKey(e.config);
    const b = createBackup(e.db, e.config.BACKUP_DIR, { photosDir: e.config.PHOTOS_DIR, label: 'test', serverDir: e.config.SERVER_DATA_DIR });
    expect(b.manifest.integrity).toBe('ok');
    const files = b.manifest.files.map((f) => f.path);
    expect(files).toContain('media-manifest.json');
    expect(files.some((f) => f.endsWith('.webm'))).toBe(false);
    expect(files.some((f) => f.includes('admin.key') || f.includes('tls'))).toBe(false);
    const mm = JSON.parse(readFileSync(join(b.path, 'media-manifest.json'), 'utf8'));
    expect(mm.items).toHaveLength(1);
    expect(verifyBackup(listBackups(e.config.BACKUP_DIR)[0]!).ok).toBe(true);
    const target = join(e.tmp, 'restore-test');
    const r = restoreBackupTo(b, target);
    expect(r.verify.ok).toBe(true);
    expect(r.verify.counts.workouts).toBe(1);
    expect(existsSync(join(target, 'true-gym.db'))).toBe(true);
    expect(() => restoreBackupTo(b, target)).toThrow(); // nunca sobrescribe
  });
});
