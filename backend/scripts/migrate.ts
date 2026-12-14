/**
 * Aplica las migraciones pendientes. Antes, si la base ya tiene datos, crea una copia consistente
 * (BD + fotos + manifiesto) y verifica su integridad; si la copia falla, no migra.
 *   npm run migrate
 */
import { loadConfig } from '../src/config.js';
import { migrate, openDatabase, pendingMigrations } from '../src/db/database.js';
import { backupBeforeMigrations } from '../src/modules/backup.js';
import { seedCatalog } from '../src/seed/catalog.js';

const cfg = loadConfig();
const db = openDatabase(cfg.DATABASE_PATH);
const pending = pendingMigrations(db);
if (pending.length) console.log(`Migraciones pendientes: ${pending.join(', ')}`);
if (cfg.DATABASE_PATH !== ':memory:' && cfg.BACKUP_BEFORE_MIGRATION === 'true') {
  const b = backupBeforeMigrations(db, { dir: cfg.BACKUP_DIR, photosDir: cfg.PHOTOS_DIR, pending });
  if (b) console.log(`Copia previa creada y verificada: ${b.name} (integridad ${b.manifest.integrity})`);
}
const v = migrate(db);
const s = seedCatalog(db);
const integrity = (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
const fk = db.prepare('PRAGMA foreign_key_check').all().length;
console.log(`Esquema en versión ${v}. Catálogo: ${s.inserted} registros nuevos. Integridad: ${integrity}. Claves foráneas rotas: ${fk}.`);
db.close();
