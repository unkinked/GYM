/**
 * Restaura una copia. DETÉN EL SERVIDOR ANTES.
 *   npm run restore -- <nombre-de-copia | ruta-a-copia.db>
 *   npm run restore -- <copia> --target <ruta.db> [--photos-target <carpeta>]   restauración aislada (pruebas):
 *     sin --photos-target, las fotos van a <ruta>-photos, junto a la base de prueba; nunca a la carpeta real
 * La base y las fotos actuales se conservan como *.before-restore-<fecha> (no se elimina nada).
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { type BackupInfo, resolveBackup, verifyBackup } from '../src/modules/backup.js';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const srcArg = args[0];
for (const flag of ['--target', '--photos-target']) {
  if (args.includes(flag) && (!opt(flag) || opt(flag)!.startsWith('--'))) {
    console.error(`Falta el valor de ${flag}; no se restaura nada.`);
    process.exit(1);
  }
}
if (!srcArg || srcArg.startsWith('--')) {
  console.error('Uso: npm run restore -- <nombre-de-copia | ruta.db> [--target <ruta.db>] [--photos-target <carpeta>]');
  process.exit(1);
}
const cfg = loadConfig();
let info: BackupInfo | null = resolveBackup(cfg.BACKUP_DIR, srcArg);
if (!info && existsSync(srcArg)) {
  const st = statSync(srcArg);
  info = st.isDirectory()
    ? { name: basename(srcArg), path: resolve(srcArg), kind: 'directory', sizeBytes: 0, createdAt: '', label: null, hasPhotos: existsSync(join(srcArg, 'photos')), damaged: false }
    : { name: basename(srcArg), path: resolve(srcArg), kind: 'legacy_file', sizeBytes: st.size, createdAt: '', label: null, hasPhotos: false, damaged: false };
}
if (!info) {
  console.error(`Copia no encontrada: ${srcArg}`);
  process.exit(1);
}
const v = verifyBackup(info);
if (!v.ok) {
  console.error(`La copia no supera la verificación: ${v.problems.join('; ')}`);
  process.exit(2);
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = resolve(opt('--target') ?? cfg.DATABASE_PATH);
// Con otra base de destino (ensayo) las fotos tampoco van a la carpeta real
const isolated = target !== resolve(cfg.DATABASE_PATH);
const photosTarget = resolve(opt('--photos-target') ?? (isolated ? `${target.replace(/\.db$/i, '')}-photos` : cfg.PHOTOS_DIR));
mkdirSync(dirname(target), { recursive: true });
if (existsSync(target)) {
  const keep = `${target}.before-restore-${stamp}.db`;
  renameSync(target, keep);
  for (const ext of ['-wal', '-shm']) if (existsSync(target + ext)) renameSync(target + ext, keep + ext);
  console.log(`Base anterior conservada en ${keep}`);
}
copyFileSync(info.kind === 'directory' ? join(info.path, 'true-gym.db') : info.path, target);
if (info.kind === 'directory' && existsSync(join(info.path, 'photos'))) {
  if (existsSync(photosTarget)) {
    renameSync(photosTarget, `${photosTarget}.before-restore-${stamp}`);
    console.log(`Fotos anteriores conservadas en ${photosTarget}.before-restore-${stamp}`);
  }
  cpSync(join(info.path, 'photos'), photosTarget, { recursive: true });
}
console.log(`Restaurada ${info.name} → ${target} (esquema v${v.schemaVersion}, recuentos ${JSON.stringify(v.counts)}). Ya puedes iniciar el servidor.`);
