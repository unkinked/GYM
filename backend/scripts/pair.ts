/** Genera un código de emparejamiento de un solo uso para vincular el teléfono (alternativa al panel /server). */
import { loadConfig } from '../src/config.js';
import { openDatabase, pendingMigrations } from '../src/db/database.js';
import { createPairingCode } from '../src/modules/auth.js';

const cfg = loadConfig();
const db = openDatabase(cfg.DATABASE_PATH);
if (pendingMigrations(db).length) {
  // Nunca se migra desde aquí: la migración se hace con `npm run migrate` (copia previa + verificación)
  console.error('Hay migraciones pendientes. Ejecuta primero: npm run migrate');
  db.close();
  process.exit(1);
}
const minutes = Number(process.argv[2] ?? cfg.PAIRING_TTL_MINUTES);
const { code, expiresAt } = createPairingCode(db, minutes, 'cli');
console.log(`\n  Código de vinculación: ${code}\n  Expira: ${expiresAt}\n  Es más cómodo usar el QR del panel: http://localhost:${cfg.PORT}/server\n`);
db.close();
