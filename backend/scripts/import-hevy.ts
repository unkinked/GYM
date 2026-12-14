/**
 * Importa CSV de Hevy desde la línea de comandos (sin modificar los archivos originales).
 *
 * Uso: npm run import:hevy -- <workout_data.csv> [measurement_data.csv] [opciones]
 *   --create-user          crea el usuario local (vacío, sin datos personales) si aún no existe;
 *                          el teléfono quedará asociado a él al vincularse con `npm run pair`.
 *   --decisions <json>     archivo de decisiones de revisión (ver docs/backend/importacion-hevy.md):
 *                          { exerciseMapping: { "nombre Hevy": "slug-catálogo" | uuid },
 *                            exerciseUnits:   { "nombre Hevy": "kg" | "lb" },
 *                            rows:            { "<fila CSV>": "accept" | "reject" | "as_lb" | "pending" },
 *                            exercises:       { "nombre Hevy": "accept" | "reject" | "as_lb" | "pending" } }
 *                            corrections:     { "<fila CSV>": { weightValue, weightUnit?, reason? } }  (tras confirmar)
 *   --commit               confirma la importación (sin esta opción sólo se crea la vista previa)
 *   --corrections-only     no importa: aplica `corrections` del archivo de decisiones a la última
 *                          importación de Hevy ya confirmada
 */
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { get, migrate, openDatabase, run } from '../src/db/database.js';
import { exerciseId, seedCatalog } from '../src/seed/catalog.js';
import { isUuid, nowIso, uuid } from '../src/lib/util.js';
import '../src/domain/services.js';
import { applyCorrections, commitImport, createPreview, setMapping, type RowCorrection } from '../src/domain/hevy/importer.js';
import type { ImportIssue } from '../../shared/types.js';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const decisionsPath = opt('--decisions');
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--decisions');
if (!files[0]) {
  console.error('Uso: npm run import:hevy -- <workout_data.csv> [measurement_data.csv] [--create-user] [--decisions <json>] [--commit]');
  process.exit(1);
}
const cfg = loadConfig();
const db = openDatabase(cfg.DATABASE_PATH);
migrate(db);
seedCatalog(db);
let user = get(db, 'SELECT id FROM users ORDER BY created_at LIMIT 1');
if (!user && args.includes('--create-user')) {
  const id = uuid();
  run(db, 'INSERT INTO users (id, created_at, updated_at) VALUES (?,?,?)', id, nowIso(), nowIso());
  user = { id };
  console.log('Usuario local creado (sin datos personales):', id);
}
if (!user) {
  console.error('No hay usuario todavía: usa --create-user o vincula primero un dispositivo (npm run pair).');
  process.exit(1);
}
const ctx = { db, userId: String(user.id) };
const corrections = decisionsPath
  ? ((JSON.parse(readFileSync(decisionsPath, 'utf8')) as { corrections?: Record<string, RowCorrection> }).corrections ?? {})
  : {};
const validCorrections = Object.fromEntries(Object.entries(corrections).filter(([k]) => /^\d+$/.test(k)));
if (args.includes('--corrections-only')) {
  const last = get(db, "SELECT id FROM imports WHERE user_id = ? AND source = 'hevy' AND status = 'committed' ORDER BY committed_at DESC LIMIT 1", ctx.userId);
  if (!last) {
    console.error('No hay ninguna importación de Hevy confirmada.');
    process.exit(1);
  }
  const done = applyCorrections(ctx, String(last.id), validCorrections);
  console.log(`Correcciones aplicadas a la importación ${String(last.id)}:`, done.length ? done : 'ninguna (ya estaban aplicadas)');
  db.close();
  process.exit(0);
}
const tz = String(get(db, 'SELECT timezone FROM preferences WHERE user_id = ?', ctx.userId)?.timezone ?? cfg.DEFAULT_TIMEZONE);
const { record } = createPreview(ctx, { workoutCsv: readFileSync(files[0], 'utf8'), measurementCsv: files[1] ? readFileSync(files[1], 'utf8') : undefined, fileName: files[0].split(/[\\/]/).pop() }, tz);
console.log('Importación', record.id, 'estado', record.status);
console.log('Estadísticas:', record.stats);

let issues = record.issues as ImportIssue[];
if (decisionsPath) {
  const d = JSON.parse(readFileSync(decisionsPath, 'utf8')) as {
    exerciseMapping?: Record<string, string>;
    exerciseUnits?: Record<string, 'kg' | 'lb'>;
    rows?: Record<string, 'accept' | 'reject' | 'as_lb' | 'pending'>;
    exercises?: Record<string, 'accept' | 'reject' | 'as_lb' | 'pending'>;
  };
  const issueResolutions: Record<string, 'accept' | 'reject' | 'as_lb' | 'pending'> = {};
  for (const i of issues) {
    if (i.kind !== 'suspect_outlier' && i.kind !== 'possible_unit_error') continue;
    const res = i.row != null ? d.rows?.[String(i.row)] : i.exerciseName ? d.exercises?.[i.exerciseName] : undefined;
    if (res) issueResolutions[i.id] = res;
  }
  const exerciseMapping = Object.fromEntries(Object.entries(d.exerciseMapping ?? {}).map(([k, v]) => [k, isUuid(v) ? v : exerciseId(v)]));
  const updated = setMapping(ctx, String(record.id), { exerciseMapping, exerciseUnits: d.exerciseUnits ?? {}, issueResolutions });
  issues = updated.issues as ImportIssue[];
  console.log(`Decisiones aplicadas: ${Object.keys(issueResolutions).length} resoluciones, ${Object.keys(exerciseMapping).length} asociaciones.`);
}
for (const i of issues) console.log(` [${i.severity}] ${i.id} fila=${i.row ?? '-'} ${i.kind} (${i.resolution}): ${i.message}`);
if (args.includes('--commit')) {
  const r = commitImport(ctx, String(record.id));
  console.log('Confirmada:', r.stats);
  if (Object.keys(validCorrections).length) console.log('Correcciones:', applyCorrections(ctx, String(record.id), validCorrections));
}
db.close();
