/**
 * Integra el catálogo de RepDB (https://github.com/RepDB/exercise-dataset) desde una copia LOCAL.
 * Licencia "RepDB Free Tier License v1.0": uso gratuito dentro de la app, atribución obligatoria
 * ("Exercise data by RepDB (repdb.co)"), PROHIBIDO redistribuir el dataset. Por eso los datos no se
 * versionan: se leen de una carpeta local y se guardan sólo en la base SQLite y en data/ (ignorado por git).
 *
 * Uso: npm run catalog:repdb -- <carpeta-del-repo-clonado>   (contiene exercises.json e images/flat/)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig } from '../src/config.js';
import { get, migrate, openDatabase, run, transaction } from '../src/db/database.js';
import { MUSCLES, equipmentId, muscleId, seedCatalog } from '../src/seed/catalog.js';
import { normalizeText, nowIso, stableUuid } from '../src/lib/util.js';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'exercises.json'))) {
  console.error('Uso: npm run catalog:repdb -- <carpeta con exercises.json>');
  process.exit(1);
}
type RepEx = {
  id: string; name_es?: string; name_en?: string; description_es?: string; instructions_es?: string[]; tips_es?: string[];
  equipment?: string; primary_muscles?: string[]; secondary_muscles?: string[]; is_unilateral?: boolean; is_bodyweight?: boolean;
  images?: { flat?: Record<string, string> };
};
const data = JSON.parse(readFileSync(join(dir, 'exercises.json'), 'utf8')) as { exercises: RepEx[] };
const cfg = loadConfig();
const db = openDatabase(cfg.DATABASE_PATH);
migrate(db);
seedCatalog(db);
const imgDir = resolve(cfg.PHOTOS_DIR, '..', 'exercise-images');
mkdirSync(imgDir, { recursive: true });

// Correspondencias aproximadas (inglés → catálogo local). Lo no reconocido queda sin asignar (no se inventa).
const MUSCLE_MAP: Record<string, string> = {
  chest: 'pecho', pectorals: 'pecho', shoulders: 'deltoide_anterior', 'front delts': 'deltoide_anterior', 'side delts': 'deltoide_lateral', 'rear delts': 'deltoide_posterior',
  triceps: 'triceps', biceps: 'biceps', brachialis: 'braquial', forearms: 'flexores_antebrazo', lats: 'dorsal_ancho', traps: 'trapecio', 'upper back': 'romboides', rhomboids: 'romboides',
  'lower back': 'erectores', quadriceps: 'cuadriceps', quads: 'cuadriceps', hamstrings: 'isquiotibiales', glutes: 'gluteos', adductors: 'aductores', abductors: 'abductores', calves: 'pantorrillas', abs: 'abdomen', core: 'abdomen', obliques: 'abdomen',
};
const EQUIP_MAP: Record<string, string> = { barbell: 'barra', 'ez bar': 'barra_z', dumbbell: 'mancuernas', cable: 'polea', machine: 'maquina', 'smith machine': 'maquina_smith', band: 'banda', bodyweight: 'peso_corporal' };
const known = new Set(MUSCLES.map((m) => m[0]));

let n = 0;
transaction(db, () => {
  for (const e of data.exercises) {
    const id = stableUuid(`exercise:repdb:${e.id}`);
    if (get(db, 'SELECT 1 FROM exercises WHERE id = ?', id)) continue;
    const name = e.name_es ?? e.name_en ?? e.id;
    const pm = MUSCLE_MAP[(e.primary_muscles?.[0] ?? '').toLowerCase()];
    const eq = EQUIP_MAP[(e.equipment ?? (e.is_bodyweight ? 'bodyweight' : '')).toLowerCase()];
    const flat = e.images?.flat ?? {};
    const firstImg = flat.start ?? flat.main ?? Object.values(flat)[0];
    let illustration: string | null = null;
    if (firstImg && existsSync(join(dir, firstImg))) {
      const file = firstImg.split('/').pop()!;
      copyFileSync(join(dir, firstImg), join(imgDir, file));
      illustration = `/media/exercises/${file}`;
    }
    const loadType = eq === 'barra' || eq === 'barra_z' ? 'barbell' : eq === 'mancuernas' ? 'dumbbell' : eq === 'polea' ? 'cable' : eq === 'maquina' ? 'machine_weight' : eq === 'maquina_smith' ? 'smith' : e.is_bodyweight ? 'bodyweight' : 'external';
    const at = nowIso();
    run(db, `INSERT INTO exercises (id, user_id, version, created_at, updated_at, name, aliases, search_text, illustration_url, primary_muscle_id, equipment_id, load_type, laterality, weight_entry_mode, instructions, content_status, source, external_id, is_custom)
             VALUES (?,NULL,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
      id, at, at, name, JSON.stringify(e.name_en ? [e.name_en] : []), normalizeText(`${name} ${e.name_en ?? ''}`), illustration,
      pm && known.has(pm) ? muscleId(pm) : null, eq ? equipmentId(eq) : null, loadType, e.is_unilateral ? 'unilateral' : 'bilateral',
      loadType === 'dumbbell' ? 'per_hand' : e.is_unilateral ? 'per_side' : 'total',
      JSON.stringify({ preparation: e.description_es ? [e.description_es] : [], execution: e.instructions_es ?? [], breathing: [], commonMistakes: [], safety: [], tips: e.tips_es ?? [] }),
      'verified', 'repdb', e.id);
    run(db, "INSERT INTO change_log (user_id, entity, entity_id, op, version, origin, changed_at) VALUES (NULL,'exercises',?,'upsert',1,'system',?)", id, at);
    n++;
  }
});
console.log(`RepDB: ${n} ejercicios nuevos. Atribución obligatoria en la app: "Exercise data by RepDB (repdb.co)".`);
db.close();
