/**
 * Importa un paquete del avatar 3D (Antigravity) a la biblioteca del PC.
 *   npm run media:import -- <carpeta-del-paquete> [--dry-run]
 * El paquete contiene avatar-package.json (shared/AVATAR_MEDIA_CONTRACT.md) y sus archivos.
 * Lo importado queda SIN PUBLICAR hasta aprobarlo en el panel (http://localhost:3000/server).
 *
 * Importación real (sin --dry-run), en este orden:
 *   1. valida el paquete completo sin escribir nada; si hay errores, termina sin tocar la base;
 *   2. crea una copia de seguridad consistente de la base y la verifica (integridad y recuentos);
 *      si la verificación falla, no importa;
 *   3. importa (nunca borra ni sobrescribe datos de entrenamiento: sólo añade o actualiza recursos multimedia).
 */
import { resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openDatabase, pendingMigrations } from '../src/db/database.js';
import { createBackup, resolveBackup, verifyBackup } from '../src/modules/backup.js';
import { ensureMediaDirs } from '../src/modules/media.js';
import { importAvatarPackage } from '../src/modules/avatar-import.js';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
if (!dir) { console.error('Uso: npm run media:import -- <carpeta-del-paquete> [--dry-run]'); process.exit(1); }
const cfg = loadConfig();
const db = openDatabase(resolve(cfg.DATABASE_PATH));
if (pendingMigrations(db).length) { console.error('Hay migraciones pendientes: ejecuta npm run migrate (hace copia de seguridad antes).'); process.exit(1); }
const mediaDir = ensureMediaDirs(cfg.MEDIA_DIR);

// 1. Validación completa sin escribir
const check = await importAvatarPackage(db, mediaDir, resolve(dir), { dryRun: true });
if (dryRun || check.errors.length) {
  console.log(JSON.stringify({ ...check, registered: check.registered.length, dryRun: true }, null, 2));
  if (check.errors.length && !dryRun) console.error('El paquete tiene errores: no se hizo copia ni se importó nada.');
  db.close();
  process.exit(check.errors.length ? 1 : 0);
}

// 2. Copia de seguridad verificada antes de escribir en la base real
const backup = createBackup(db, cfg.BACKUP_DIR, { photosDir: cfg.PHOTOS_DIR, label: 'pre-importacion-avatar', serverDir: cfg.SERVER_DATA_DIR });
const info = resolveBackup(cfg.BACKUP_DIR, backup.name);
const verified = info ? verifyBackup(info) : null;
if (!verified?.ok) {
  console.error(`La copia ${backup.name} no superó la verificación: no se importa nada.`, verified?.problems ?? []);
  db.close();
  process.exit(1);
}
console.log(`Copia de seguridad verificada: ${backup.name} (integridad ${verified.integrity}).`);

// 3. Importación real
const r = await importAvatarPackage(db, mediaDir, resolve(dir));
console.log(JSON.stringify({ ...r, registered: r.registered.length, backup: backup.name }, null, 2));
db.close();
process.exit(r.errors.length ? 1 : 0);
