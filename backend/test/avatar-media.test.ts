/**
 * RC3 · biblioteca del avatar 3D: importación de paquetes de Antigravity, dependencias compartidas (avatar, esqueleto,
 * equipamiento) descargadas una sola vez, publicación controlada desde el panel y validaciones de seguridad.
 * Todo en memoria y en directorios temporales: nunca toca backend/data.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importAvatarPackage } from '../src/modules/avatar-import.js';
import { ensureMediaDirs, mediaAssetId } from '../src/modules/media.js';
import { adminKey } from '../src/modules/server-host.js';
import { exerciseId } from '../src/seed/catalog.js';
import { setup } from './helpers.js';

type Env = Awaited<ReturnType<typeof setup>>;
const closers: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });
async function env(): Promise<Env> { const e = await setup(); closers.push(() => e.app.close()); return e; }
const admin = (e: Env) => ({ host: 'localhost:3000', 'x-admin-key': adminKey(e.config), 'content-type': 'application/json' });

// Archivos mínimos con la firma correcta de cada formato (contenido sintético de prueba)
function glb(tag: string): Buffer {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: `test-${tag}` } }).padEnd(48, ' '));
  const h = Buffer.alloc(20);
  h.write('glTF', 0, 'ascii'); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + json.length, 8); h.writeUInt32LE(json.length, 12); h.write('JSON', 16, 'ascii');
  return Buffer.concat([h, json]);
}
const mp4 = (tag: string) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.from(`mdat-${tag}`.repeat(200))]);
const webp = () => Buffer.concat([Buffer.from('RIFF'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(18)]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function writePkg(dir: string, files: Record<string, Buffer>, manifest: unknown) {
  for (const [rel, buf] of Object.entries(files)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), buf); }
  writeFileSync(join(dir, 'avatar-package.json'), JSON.stringify(manifest));
}

function samplePackage(e: Env, name = 'pkg1') {
  const dir = join(e.tmp, name);
  const f = {
    'avatars/truegym-athlete-v1.glb': glb('avatar'), 'skeletons/truegym-rig-v1.glb': glb('rig'), 'equipment/dumbbell-v1.glb': glb('db'), 'equipment/incline-bench-v1.glb': glb('bench'),
    'animations/press-inclinado-mancuernas.glb': glb('anim-pim'), 'animations/curl-mancuernas.glb': glb('anim-curl'),
    'rendered/press-inclinado-mancuernas--front--sd.mp4': mp4('pim'), 'thumbnails/press-inclinado-mancuernas--front.webp': webp(),
  };
  const shared = { kind: 'shared', quality: 'lod0', format: 'glb' };
  const manifest = {
    format: 'truegym-avatar-package', version: 1, packageId: name, producer: 'Antigravity',
    assets: [
      { key: 'avatar/athlete-v1', type: 'avatar', file: 'avatars/truegym-athlete-v1.glb', title: 'Avatar atlético', materials: { body: '#3a3d40', primary: '#c4ff3a', secondary: '#2f6b1f' }, ...shared, sha256: sha(f['avatars/truegym-athlete-v1.glb']), dependencies: [{ key: 'skeleton/rig-v1', role: 'skeleton' }] },
      { key: 'skeleton/rig-v1', type: 'skeleton', file: 'skeletons/truegym-rig-v1.glb', title: 'Esqueleto base', ...shared },
      { key: 'equipment/dumbbell-v1', type: 'equipment', file: 'equipment/dumbbell-v1.glb', title: 'Mancuerna', ...shared },
      { key: 'equipment/incline-bench-v1', type: 'equipment', file: 'equipment/incline-bench-v1.glb', title: 'Banco inclinado', ...shared },
      { key: 'anim/press-inclinado-mancuernas', type: 'animation', kind: 'exercise', exercise: 'press-inclinado-mancuernas', file: 'animations/press-inclinado-mancuernas.glb', format: 'glb', title: 'Press inclinado con mancuernas',
        durationSeconds: 8, frameRate: 30, repetitions: 2, loopable: true, muscles: { primary: ['pecho'], secondary: ['deltoide_anterior', 'triceps'] }, equipment: ['dumbbell-v1', 'incline-bench-v1'],
        dependencies: [{ key: 'skeleton/rig-v1', role: 'skeleton' }, { key: 'avatar/athlete-v1', role: 'avatar' }, { key: 'equipment/dumbbell-v1', role: 'equipment' }, { key: 'equipment/incline-bench-v1', role: 'equipment' }] },
      { key: 'anim/curl-mancuernas', type: 'animation', kind: 'exercise', exercise: 'curl-mancuernas', file: 'animations/curl-mancuernas.glb', format: 'glb', title: 'Curl de bíceps con mancuernas',
        dependencies: [{ key: 'skeleton/rig-v1', role: 'skeleton' }, { key: 'avatar/athlete-v1', role: 'avatar' }, { key: 'equipment/dumbbell-v1', role: 'equipment' }] },
      { key: 'render/press-inclinado-mancuernas/front/sd', type: 'rendered_video', kind: 'exercise', exercise: 'press-inclinado-mancuernas', file: 'rendered/press-inclinado-mancuernas--front--sd.mp4', format: 'mp4', codec: 'avc1.4d401f',
        title: 'Press inclinado con mancuernas (frontal)', angle: 'front', quality: 'sd', width: 720, height: 1280, durationSeconds: 8, frameRate: 30, repetitions: 2, loopable: true, hasAudio: false,
        thumbnail: 'thumbnails/press-inclinado-mancuernas--front.webp', alsoShows: [{ exercise: 'press-banca-mancuernas', notes: 'Mismo patrón con banco plano: referencia' }],
        dependencies: [{ key: 'anim/press-inclinado-mancuernas', role: 'rendered_from', required: false }] },
    ],
  };
  writePkg(dir, f, manifest);
  return { dir, files: f, manifest };
}

describe('RC3 · biblioteca del avatar 3D', () => {
  it('importa un paquete sin publicarlo: la app no ve nada hasta aprobarlo en el panel', async () => {
    const e = await env();
    const media = ensureMediaDirs(e.config.MEDIA_DIR);
    for (const d of ['avatars', 'skeletons', 'animations', 'equipment', 'textures', 'rendered', 'thumbnails', 'manifests', 'licenses']) expect(existsSync(join(media, d))).toBe(true);
    const { dir } = samplePackage(e);
    const r = await importAvatarPackage(e.db, media, dir);
    expect(r.errors).toEqual([]);
    expect(r.registered).toHaveLength(7);
    expect(r.copied).toBe(7);
    expect(existsSync(join(media, 'avatars/truegym-athlete-v1.glb'))).toBe(true);

    const m = (await e.call('GET', '/media/manifest')).body.data;
    expect(m.items).toHaveLength(0);
    const renderId = mediaAssetId('avatar:render/press-inclinado-mancuernas/front/sd');
    expect((await e.call('GET', `/media/files/${renderId}`)).status).toBe(404);

    // El panel sí lo lista, sin publicar y con revisión técnica automática
    const list = (await e.app.inject({ method: 'GET', url: '/server/api/media', headers: admin(e) })).json().data;
    expect(list).toHaveLength(7);
    expect(list.every((x: { published: boolean; reviewStatus: string }) => !x.published && x.reviewStatus === 'technical_ok')).toBe(true);
  });

  it('publica tras la revisión; dependencias compartidas una sola vez y antes que lo que las usa', async () => {
    const e = await env();
    const media = ensureMediaDirs(e.config.MEDIA_DIR);
    const { files } = samplePackage(e);
    await importAvatarPackage(e.db, media, join(e.tmp, 'pkg1'));
    const id = (k: string) => mediaAssetId(`avatar:${k}`);
    const publish = (k: string) => e.app.inject({ method: 'POST', url: `/server/api/media/${id(k)}/review`, headers: admin(e), payload: { reviewStatus: 'visual_reviewed', published: true } });

    // Sólo la animación publicada: el plan avisa de dependencias obligatorias no disponibles
    expect((await publish('anim/press-inclinado-mancuernas')).statusCode).toBe(200);
    let plan = (await e.call('POST', '/media/download-plan', { scope: 'exercises', exerciseIds: [exerciseId('press-inclinado-mancuernas')] })).body.data;
    expect(plan.items.map((i: { id: string }) => i.id)).toEqual([id('anim/press-inclinado-mancuernas')]);
    expect(plan.unavailableDependencies.sort()).toEqual([id('avatar/athlete-v1'), id('equipment/dumbbell-v1'), id('equipment/incline-bench-v1'), id('skeleton/rig-v1')].sort());

    for (const k of ['avatar/athlete-v1', 'skeleton/rig-v1', 'equipment/dumbbell-v1', 'equipment/incline-bench-v1', 'anim/curl-mancuernas', 'render/press-inclinado-mancuernas/front/sd']) expect((await publish(k)).statusCode).toBe(200);

    plan = (await e.call('POST', '/media/download-plan', { scope: 'exercises', exerciseIds: [exerciseId('press-inclinado-mancuernas'), exerciseId('curl-mancuernas')] })).body.data;
    const ids: string[] = plan.items.map((i: { id: string }) => i.id);
    expect(plan.unavailableDependencies).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length); // sin duplicados: el esqueleto/avatar/mancuerna aparecen una vez
    expect(ids).toHaveLength(7);
    const pos = (k: string) => ids.indexOf(id(k));
    expect(pos('skeleton/rig-v1')).toBeLessThan(pos('anim/curl-mancuernas'));
    expect(pos('avatar/athlete-v1')).toBeLessThan(pos('anim/press-inclinado-mancuernas'));
    expect(plan.missingExerciseIds).toEqual([]);

    // Lo ya descargado con el mismo hash no se vuelve a descargar
    const have = [{ id: id('skeleton/rig-v1'), sha256: sha(files['skeletons/truegym-rig-v1.glb']) }, { id: id('avatar/athlete-v1'), sha256: sha(files['avatars/truegym-athlete-v1.glb']) }];
    plan = (await e.call('POST', '/media/download-plan', { scope: 'exercises', exerciseIds: [exerciseId('curl-mancuernas')], have })).body.data;
    expect(plan.counts).toEqual({ download: 2, update: 0, keep: 2 });

    // Manifiesto: metadatos del avatar
    const m = (await e.call('GET', '/media/manifest')).body.data;
    const render = m.items.find((i: { id: string }) => i.id === id('render/press-inclinado-mancuernas/front/sd'));
    expect(render).toMatchObject({ assetType: 'rendered_video', origin: 'avatar_3d', format: 'mp4', contentType: 'video/mp4', angle: 'front', repetitions: 2, loopable: true, license: 'TRUEGYM-OWN' });
    expect(render.exerciseIds).toContain(exerciseId('press-banca-mancuernas'));
    const anim = m.items.find((i: { id: string }) => i.id === id('anim/press-inclinado-mancuernas'));
    expect(anim).toMatchObject({ assetType: 'animation', contentType: 'model/gltf-binary', skeletonAssetId: id('skeleton/rig-v1'), avatarAssetId: id('avatar/athlete-v1') });
    expect(anim.muscles.primary).toEqual(['pecho']);

    // Archivos servidos: GLB con su tipo y miniatura WebP
    const g = await e.app.inject({ method: 'GET', url: `/api/v1/media/files/${id('skeleton/rig-v1')}`, headers: { authorization: `Bearer ${e.tokens.accessToken}`, range: 'bytes=0-3' } });
    expect(g.statusCode).toBe(206);
    expect(g.headers['content-type']).toBe('model/gltf-binary');
    expect(g.body).toBe('glTF');
    const t = await e.app.inject({ method: 'GET', url: `/api/v1/media/thumbnails/${id('render/press-inclinado-mancuernas/front/sd')}`, headers: { authorization: `Bearer ${e.tokens.accessToken}` } });
    expect(t.statusCode).toBe(200);
    expect(t.headers['content-type']).toBe('image/webp');

    // Retirar: desaparece del manifiesto incremental como "removed"
    const v = m.manifestVersion;
    await e.app.inject({ method: 'POST', url: `/server/api/media/${id('anim/curl-mancuernas')}/review`, headers: admin(e), payload: { published: false } });
    const inc = (await e.call('GET', `/media/manifest?sinceVersion=${v}`)).body.data;
    expect(inc.removed).toContain(id('anim/curl-mancuernas'));
  });

  it('no permite publicar lo pendiente de revisión ni lo rechazado', async () => {
    const e = await env();
    const media = ensureMediaDirs(e.config.MEDIA_DIR);
    samplePackage(e);
    await importAvatarPackage(e.db, media, join(e.tmp, 'pkg1'));
    const rid = mediaAssetId('avatar:skeleton/rig-v1');
    const rej = await e.app.inject({ method: 'POST', url: `/server/api/media/${rid}/review`, headers: admin(e), payload: { reviewStatus: 'rejected', published: true } });
    expect(rej.statusCode).toBe(409);
    const pend = await e.app.inject({ method: 'POST', url: `/server/api/media/${rid}/review`, headers: admin(e), payload: { reviewStatus: 'pending_review', published: true } });
    expect(pend.statusCode).toBe(409);
    // sin clave de administración ⇒ 401
    expect((await e.app.inject({ method: 'POST', url: `/server/api/media/${rid}/review`, headers: { host: 'localhost:3000', 'content-type': 'application/json' }, payload: { published: true } })).statusCode).toBe(401);
  });

  it('reimportar el mismo paquete no copia ni versiona; un cambio real sube la versión', async () => {
    const e = await env();
    const media = ensureMediaDirs(e.config.MEDIA_DIR);
    const { dir, files, manifest } = samplePackage(e);
    await importAvatarPackage(e.db, media, dir);
    const before = Number((e.db.prepare('SELECT version FROM media_assets WHERE id = ?').get(mediaAssetId('avatar:anim/curl-mancuernas')) as { version: number }).version);
    const again = await importAvatarPackage(e.db, media, dir);
    expect(again).toMatchObject({ copied: 0, unchanged: 7, errors: [] });
    // Antigravity entrega una versión nueva de la animación
    writePkg(dir, { ...files, 'animations/curl-mancuernas.glb': glb('anim-curl-v2') }, manifest);
    const r = await importAvatarPackage(e.db, media, dir);
    expect(r.copied).toBe(1);
    const after = Number((e.db.prepare('SELECT version FROM media_assets WHERE id = ?').get(mediaAssetId('avatar:anim/curl-mancuernas')) as { version: number }).version);
    expect(after).toBe(before + 1);
  });

  it('la rutina semanal personal (guardada como plantilla) cuenta como rutina activa para cobertura y resumen', async () => {
    const e = await env();
    expect((await e.call('POST', '/routines/templates/personal')).status).toBe(201);
    const summary = (await e.call('GET', '/sync/initial/summary')).body.data;
    expect(summary.activeRoutine).not.toBeNull();
    const status = (await e.call('GET', '/media/status')).body.data;
    expect(status.coverage.exercises).toBeGreaterThan(20);
    expect(status.coverage.withVideo).toBe(0); // todavía no hay animaciones del avatar
    expect(status.coverage.withoutVideo).toContain(exerciseId('sentadilla-barra'));
    expect(status.coverage.withoutVideo).not.toContain(exerciseId('farmer-walk')); // excluido de la rutina
    const plan = (await e.call('POST', '/media/download-plan', { scope: 'routine' })).body.data;
    expect(plan.items).toEqual([]);
    expect(plan.missingExerciseIds.length).toBeGreaterThan(20);
  });

  it('rechaza paquetes inválidos sin registrar ni copiar nada', async () => {
    const e = await env();
    const media = ensureMediaDirs(e.config.MEDIA_DIR);
    const dir = join(e.tmp, 'bad');
    const base = { format: 'truegym-avatar-package', version: 1, packageId: 'bad' };
    const cases: Array<[string, Record<string, Buffer>, unknown, RegExp]> = [
      ['traversal', { 'rendered/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'rendered/../../escape.mp4', format: 'mp4', title: 'x' }] }, /ruta inválida|no existe/],
      ['sha', { 'rendered/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'rendered/x.mp4', format: 'mp4', title: 'x', sha256: 'a'.repeat(64) }] }, /SHA-256/],
      ['magic', { 'rendered/x.mp4': Buffer.from('no soy un mp4 de verdad') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'rendered/x.mp4', format: 'mp4', title: 'x' }] }, /no es un mp4/],
      ['ejercicio', { 'rendered/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'ejercicio-inventado', file: 'rendered/x.mp4', format: 'mp4', title: 'x' }] }, /desconocido/],
      ['carpeta', { 'avatars/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'avatars/x.mp4', format: 'mp4', title: 'x' }] }, /debe empezar por rendered/],
      ['dependencia', { 'animations/x.glb': glb('x') }, { ...base, assets: [{ key: 'a/x', type: 'animation', kind: 'exercise', exercise: 'curl-mancuernas', file: 'animations/x.glb', format: 'glb', title: 'x', dependencies: [{ key: 'skeleton/no-existe', role: 'skeleton' }] }] }, /dependencia desconocida/],
      ['musculo', { 'rendered/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'rendered/x.mp4', format: 'mp4', title: 'x', muscles: { primary: ['biceps_inventado'], secondary: [] } }] }, /músculo desconocido/],
      ['licencia', { 'rendered/x.mp4': mp4('x') }, { ...base, assets: [{ key: 'r/x', type: 'rendered_video', kind: 'exercise', exercise: 'curl-mancuernas', file: 'rendered/x.mp4', format: 'mp4', title: 'x', license: 'CC-BY-4.0' }] }, /licencia/],
    ];
    for (const [name, files, manifest, re] of cases) {
      const d = join(dir, name);
      writePkg(d, files, manifest);
      const r = await importAvatarPackage(e.db, media, d);
      expect(r.errors.join(' | '), name).toMatch(re);
      expect(r.registered, name).toHaveLength(0);
    }
    expect(Number((e.db.prepare('SELECT COUNT(*) AS n FROM media_assets').get() as { n: number }).n)).toBe(0);
    expect(existsSync(join(e.tmp, 'escape.mp4'))).toBe(false);
  });
});
