/** Importa la plantilla de rutina personal para el usuario vinculado (idempotente). */
import { loadConfig } from '../src/config.js';
import { get, migrate, openDatabase } from '../src/db/database.js';
import { seedCatalog } from '../src/seed/catalog.js';
import { importPersonalTemplate } from '../src/domain/services.js';

const cfg = loadConfig();
const db = openDatabase(cfg.DATABASE_PATH);
migrate(db);
seedCatalog(db);
const user = get(db, 'SELECT id FROM users ORDER BY created_at LIMIT 1');
if (!user) {
  console.error('No hay usuario todavía: vincula primero un dispositivo.');
  process.exit(1);
}
const r = importPersonalTemplate({ db, userId: String(user.id) });
console.log(r.created ? `Rutina creada: ${r.routineId}` : `La rutina ya existía: ${r.routineId}`);
db.close();
