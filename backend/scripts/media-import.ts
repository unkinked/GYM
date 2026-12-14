/**
 * Importa un paquete del avatar 3D (Antigravity) a la biblioteca del PC.
 *   npm run media:import -- <carpeta-del-paquete> [--dry-run]
 * El paquete contiene avatar-package.json (shared/AVATAR_MEDIA_CONTRACT.md) y sus archivos.
 * Lo importado queda SIN PUBLICAR hasta aprobarlo en el panel (http://localhost:3000/server).
 */
import { resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openDatabase, pendingMigrations } from '../src/db/database.js';
import { ensureMediaDirs } from '../src/modules/media.js';
import { importAvatarPackage } from '../src/modules/avatar-import.js';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
if (!dir) { console.error('Uso: npm run media:import -- <carpeta-del-paquete> [--dry-run]'); process.exit(1); }
const cfg = loadConfig();
const db = openDatabase(resolve(cfg.DATABASE_PATH));
if (pendingMigrations(db).length) { console.error('Hay migraciones pendientes: ejecuta npm run migrate (hace copia de seguridad antes).'); process.exit(1); }
const mediaDir = ensureMediaDirs(cfg.MEDIA_DIR);
const r = await importAvatarPackage(db, mediaDir, resolve(dir), { dryRun: args.includes('--dry-run') });
console.log(JSON.stringify({ ...r, registered: r.registered.length }, null, 2));
db.close();
process.exit(r.errors.length ? 1 : 0);
