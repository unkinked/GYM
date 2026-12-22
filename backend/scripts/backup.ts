/**
 * Copias de seguridad (base + fotos privadas + manifiesto con sha256).
 *   npm run backup                  crea una copia y rota según BACKUP_KEEP (por clase: automáticas, manuales y previas)
 *   npm run backup -- --list        lista las copias
 *   npm run backup -- --verify <nombre>   verifica integridad y sha256
 */
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createBackup, listBackups, pruneBackups, resolveBackup, verifyBackup } from '../src/modules/backup.js';

const cfg = loadConfig();
const args = process.argv.slice(2);
if (args[0] === '--list') {
  for (const b of listBackups(cfg.BACKUP_DIR)) console.log(`${b.name}\t${b.kind}\t${b.sizeBytes} bytes\tfotos: ${b.hasPhotos ? 'sí' : 'no'}${b.damaged ? '\tDAÑADA' : ''}`);
  process.exit(0);
}
if (args[0] === '--verify') {
  const info = args[1] ? resolveBackup(cfg.BACKUP_DIR, args[1]) : listBackups(cfg.BACKUP_DIR)[0] ?? null;
  if (!info) {
    console.error('Copia no encontrada. Usa --list para ver los nombres.');
    process.exit(1);
  }
  const r = verifyBackup(info);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 2);
}
const db = openDatabase(cfg.DATABASE_PATH);
const b = createBackup(db, cfg.BACKUP_DIR, { photosDir: cfg.PHOTOS_DIR, label: args[0] === '--label' ? args[1] : null, serverDir: cfg.SERVER_DATA_DIR });
db.close();
const pruned = pruneBackups(cfg.BACKUP_DIR, cfg.BACKUP_KEEP);
console.log(`Copia creada: ${b.name} (${b.sizeBytes} bytes, integridad: ${b.manifest.integrity}, esquema v${b.manifest.schemaVersion}, ${b.manifest.files.length} archivos).`);
console.log(`Recuentos: ${JSON.stringify(b.manifest.counts)}. Copias conservadas: ${listBackups(cfg.BACKUP_DIR).length} (eliminadas por rotación: ${pruned}).`);
