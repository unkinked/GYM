/**
 * Valida un paquete del avatar 3D contra una base TEMPORAL en memoria (nunca toca la base personal ni backend/data).
 *   npm run media:validate -- <carpeta-del-paquete>
 *
 * Hace la importación completa en un directorio temporal, publica todo en esa base desechable y comprueba
 * el manifiesto y el plan de descarga que vería la app. Pensado para Antigravity antes de entregar un paquete.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { buildApp } from '../src/app.js';
import { createPairingCode } from '../src/modules/auth.js';
import { importAvatarPackage } from '../src/modules/avatar-import.js';
import { ensureMediaDirs, setReview } from '../src/modules/media.js';
import { exerciseId } from '../src/seed/catalog.js';

const dir = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!dir) { console.error('Uso: npm run media:validate -- <carpeta-del-paquete>'); process.exit(1); }

const tmp = mkdtempSync(join(tmpdir(), 'truegym-validate-'));
try {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'validate-only-validate-only-validate-1', BACKUP_DIR: join(tmp, 'b'), PHOTOS_DIR: join(tmp, 'p'), SERVER_DATA_DIR: join(tmp, 's'), MEDIA_DIR: join(tmp, 'media'), LOG_DIR: join(tmp, 'l') });
  const db = openDatabase(':memory:');
  const { app } = await buildApp({ config, db, logger: false, startBackgroundJobs: false });
  const media = ensureMediaDirs(config.MEDIA_DIR);
  const r = await importAvatarPackage(db, media, resolve(dir));
  const report: Record<string, unknown> = { errors: r.errors, warnings: r.warnings, assets: r.assets, registered: r.registered.length };
  if (!r.errors.length) {
    for (const id of r.registered) setReview(db, id, { reviewStatus: 'visual_reviewed', published: true });
    const { code } = createPairingCode(db);
    const pair = (await app.inject({ method: 'POST', url: '/api/v1/auth/pair', payload: { pairingCode: code, deviceId: randomUUID(), deviceName: 'validador' } })).json().data;
    const H = { authorization: `Bearer ${pair.accessToken}` };
    const m = (await app.inject({ method: 'GET', url: '/api/v1/media/manifest', headers: H })).json().data;
    const pilots = ['press-inclinado-mancuernas', 'curl-mancuernas', 'sentadilla-barra'];
    const plans: Record<string, unknown> = {};
    for (const s of pilots) {
      const p = (await app.inject({ method: 'POST', url: '/api/v1/media/download-plan', headers: H, payload: { scope: 'exercises', exerciseIds: [exerciseId(s)] } })).json().data;
      const v = (await app.inject({ method: 'POST', url: '/api/v1/media/download-plan', headers: H, payload: { scope: 'exercises', exerciseIds: [exerciseId(s)], assetTypes: ['rendered_video'] } })).json().data;
      plans[s] = {
        completo3D: { items: p.items.map((i: { assetType: string }) => i.assetType).join(' → '), downloadBytes: p.downloadBytes, unavailableDependencies: p.unavailableDependencies.length },
        soloVideo: v.items.length ? { items: v.items.length, downloadBytes: v.downloadBytes } : 'sin vídeo MP4/WebM: una app sin motor 3D no puede mostrarlo',
      };
    }
    report.manifestItems = m.items.length;
    report.byType = m.items.reduce((a: Record<string, number>, i: { assetType: string }) => ((a[i.assetType] = (a[i.assetType] ?? 0) + 1), a), {});
    report.plans = plans;
  }
  await app.close();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = r.errors.length ? 1 : 0;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
