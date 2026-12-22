/**
 * Importador de Hevy: vista previa → (mapeo manual / resolución de dudas) → confirmar → (deshacer).
 * Principios:
 * - Se conservan los valores originales (weight_kg de Hevy queda en weightValue + nota de origen).
 * - No se convierte ninguna unidad automáticamente: las posibles libras se marcan para revisión.
 * - Los datos dudosos quedan 'suspect'/'unverified' y no alteran récords ni estadísticas.
 * - No se inventan series, intentos fallidos ni entrenamientos.
 */
import { all, get, run, transaction } from '../../db/database.js';
import { type Ctx, create, softDelete, update } from '../../db/repository.js';
import { AppError, badRequest, invalidState, notFound } from '../../lib/errors.js';
import { normalizeText, nowIso, sha256, stableUuid, uuid } from '../../lib/util.js';
import { csvObjects, num, parseHevyDate } from './parser.js';
import { rebuildRecords, recalculateWorkout } from '../services.js';
import type { ImportIssue } from '../../../../shared/types.js';

type Rec = Record<string, unknown>;

export interface ParsedSet {
  row: number;
  exerciseName: string;
  supersetId: string | null;
  exerciseNotes: string | null;
  setIndex: number;
  setType: string;
  weightKg: number | null;
  reps: number | null;
  distanceKm: number | null;
  durationSeconds: number | null;
  rpe: number | null;
}
export interface ParsedWorkout {
  key: string;
  title: string;
  startedAt: string;
  endedAt: string | null;
  description: string | null;
  sets: ParsedSet[];
}
export interface ParsedMeasurement {
  row: number;
  measuredAt: string;
  values: Record<string, number>;
}
export interface Analysis {
  workouts: ParsedWorkout[];
  measurements: ParsedMeasurement[];
  issues: ImportIssue[];
  stats: { workouts: number; sets: number; reps: number; distinctExercises: number; measurements: number; parseErrors: number };
  exercises: Array<{ hevyName: string; sets: number; suggestedExerciseId: string | null; suggestedExerciseName: string | null; possibleDuplicates: string[]; loadType: string | null }>;
}

const SET_TYPES: Record<string, string> = { normal: 'normal', warmup: 'warmup', failure: 'failure', dropset: 'drop', drop: 'drop' };
const MACHINE_LIKE = new Set(['machine_weight', 'cable', 'machine_level']);
/** Patrón típico de pilas en libras: 10, 25, 40, 55, 70, 85, 100, 115, 130… */
const fitsLbStack = (v: number) => v >= 10 && Number.isInteger(v) && (v - 10) % 15 === 0;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const MEASUREMENT_MAP: Record<string, string> = {
  weight_kg: 'weightKg', fat_percent: 'bodyFatPercent', neck_cm: 'neckCm', shoulder_cm: 'shouldersCm', chest_cm: 'chestCm',
  left_bicep_cm: 'armLeftCm', right_bicep_cm: 'armRightCm', left_forearm_cm: 'forearmLeftCm', right_forearm_cm: 'forearmRightCm',
  abdomen_cm: 'abdomenCm', waist_cm: 'waistCm', hips_cm: 'hipsCm', left_thigh_cm: 'thighLeftCm', right_thigh_cm: 'thighRightCm',
  left_calf_cm: 'calfLeftCm', right_calf_cm: 'calfRightCm',
};

const STOPWORDS = new Set(['con', 'del', 'los', 'las', 'por', 'para', 'una', 'uno']);
function tokens(s: string): Set<string> {
  return new Set(normalizeText(s).split(' ').filter((t) => t.length > 2 && !STOPWORDS.has(t)));
}
function similarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  return inter / Math.max(1, Math.min(A.size, B.size));
}
const stem = (s: string) => normalizeText(s).split(' ').map((w) => w.replace(/(es|s)$/, '')).join(' ');

/** Busca ejercicio del catálogo por nombre/alias exacto normalizado. */
export function matchExercise(ctx: Ctx, hevyName: string): { id: string; name: string; loadType: string } | null {
  const target = stem(hevyName);
  const rows = all(ctx.db, 'SELECT id, name, aliases, load_type FROM exercises WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', ctx.userId);
  for (const r of rows) {
    const names = [String(r.name), ...(JSON.parse(String(r.aliases)) as string[])];
    if (names.some((n) => stem(n) === target)) return { id: String(r.id), name: String(r.name), loadType: String(r.load_type) };
  }
  return null;
}

export function analyze(ctx: Ctx, workoutCsv: string, measurementCsv: string | undefined, timeZone: string): Analysis {
  const issues: ImportIssue[] = [];
  const addIssue = (i: Omit<ImportIssue, 'id' | 'resolution'>) => issues.push({ ...i, id: `iss-${issues.length + 1}`, resolution: 'pending' });
  const rows = csvObjects(workoutCsv);
  const required = ['title', 'start_time', 'exercise_title', 'set_index', 'set_type', 'weight_kg', 'reps'];
  if (rows.length && required.some((h) => !(h in rows[0]!))) throw badRequest('El CSV no tiene el formato de exportación de Hevy', [{ expectedColumns: required }]);
  const workouts = new Map<string, ParsedWorkout>();
  let parseErrors = 0;
  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const startedAt = parseHevyDate(r.start_time ?? '', timeZone);
    if (!startedAt) {
      parseErrors++;
      addIssue({ kind: 'parse_error', severity: 'error', message: `Fecha no reconocida: "${r.start_time}"`, row: rowNum });
      return;
    }
    const key = `${r.title}|${r.start_time}|${r.end_time}`;
    let w = workouts.get(key);
    if (!w) {
      w = { key, title: r.title || 'Entrenamiento', startedAt, endedAt: parseHevyDate(r.end_time ?? '', timeZone), description: r.description || null, sets: [] };
      workouts.set(key, w);
    }
    w.sets.push({
      row: rowNum,
      exerciseName: (r.exercise_title ?? '').trim(),
      supersetId: r.superset_id || null,
      exerciseNotes: r.exercise_notes || null,
      setIndex: num(r.set_index) ?? w.sets.length,
      setType: SET_TYPES[(r.set_type ?? 'normal').toLowerCase()] ?? 'normal',
      weightKg: num(r.weight_kg),
      reps: num(r.reps),
      distanceKm: num(r.distance_km),
      durationSeconds: num(r.duration_seconds),
      rpe: num(r.rpe),
    });
  });

  const measurements: ParsedMeasurement[] = [];
  if (measurementCsv) {
    csvObjects(measurementCsv).forEach((r, i) => {
      const measuredAt = parseHevyDate(r.date ?? '', timeZone);
      if (!measuredAt) {
        parseErrors++;
        addIssue({ kind: 'parse_error', severity: 'error', message: `Fecha de medición no reconocida: "${r.date}"`, row: i + 2 });
        return;
      }
      const values: Record<string, number> = {};
      for (const [col, field] of Object.entries(MEASUREMENT_MAP)) {
        const v = num(r[col]);
        if (v != null) values[field] = v;
      }
      if (Object.keys(values).length) measurements.push({ row: i + 2, measuredAt, values });
    });
  }

  const wlist = [...workouts.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const allSets = wlist.flatMap((w) => w.sets.map((s) => ({ ...s, workout: w })));

  // Ejercicios: sugerencias y posibles duplicados
  const names = [...new Set(allSets.map((s) => s.exerciseName))].sort();
  const exercises = names.map((n) => {
    const m = matchExercise(ctx, n);
    return { hevyName: n, sets: allSets.filter((s) => s.exerciseName === n).length, suggestedExerciseId: m?.id ?? null, suggestedExerciseName: m?.name ?? null, possibleDuplicates: [] as string[], loadType: m?.loadType ?? null };
  });
  for (const a of exercises) {
    for (const b of exercises) {
      if (a.hevyName >= b.hevyName) continue;
      const sameTarget = a.suggestedExerciseId && a.suggestedExerciseId === b.suggestedExerciseId;
      if (sameTarget || similarity(a.hevyName, b.hevyName) >= 0.66) {
        a.possibleDuplicates.push(b.hevyName);
        b.possibleDuplicates.push(a.hevyName);
        addIssue({
          kind: 'possible_duplicate_exercise', severity: 'info', row: null, exerciseName: a.hevyName,
          message: sameTarget ? `"${a.hevyName}" y "${b.hevyName}" se asociarán al mismo ejercicio` : `"${a.hevyName}" y "${b.hevyName}" podrían ser el mismo ejercicio; asócialos manualmente si corresponde`,
        });
      }
    }
  }

  // Datos atípicos y posibles errores de unidad, por ejercicio y contexto (bloque = ejercicio dentro de un entrenamiento)
  for (const ex of exercises) {
    const sets = allSets.filter((s) => s.exerciseName === ex.hevyName && s.weightKg != null);
    const blocks = new Map<string, typeof sets>();
    for (const s of sets) blocks.set(s.workout.key, [...(blocks.get(s.workout.key) ?? []), s]);
    const machineLike = ex.loadType != null && MACHINE_LIKE.has(ex.loadType);
    const flaggedRows = new Set<number>();
    if (machineLike) {
      const blockList = [...blocks.values()];
      const lbBlocks = blockList.filter((b) => b.every((s) => fitsLbStack(s.weightKg!)));
      const kgBlocks = blockList.filter((b) => !lbBlocks.includes(b));
      if (lbBlocks.length && kgBlocks.length) {
        const kgMed = median(kgBlocks.flat().map((s) => s.weightKg!));
        for (const b of lbBlocks) {
          const bMed = median(b.map((s) => s.weightKg!));
          if (kgMed > 0 && bMed >= kgMed * 1.4) {
            for (const s of b) {
              flaggedRows.add(s.row);
              addIssue({
                kind: 'possible_unit_error', severity: 'warning', row: s.row, exerciseName: ex.hevyName,
                message: `${s.weightKg} registrado como kg en ${s.workout.startedAt.slice(0, 10)} coincide con una escala en libras (≈ ${(s.weightKg! * 0.45359237).toFixed(2)} kg) y supera la mediana habitual (${kgMed} kg). Revisa: accept (kg), as_lb o reject.`,
              });
            }
          }
        }
      } else if (lbBlocks.length && !kgBlocks.length && median(sets.map((s) => s.weightKg!)) >= 70) {
        addIssue({
          kind: 'possible_unit_error', severity: 'warning', row: null, exerciseName: ex.hevyName,
          message: `Todos los valores de "${ex.hevyName}" (${[...new Set(sets.map((s) => s.weightKg))].join(', ')}) coinciden con una escala en libras. Si la máquina usa lb, resuelve como as_lb; si son kg, accept.`,
        });
      }
    }
    for (const s of sets) {
      if (flaggedRows.has(s.row)) continue;
      const others = sets.filter((o) => o.row !== s.row).map((o) => o.weightKg!).filter((v) => v > 0);
      const med = median(others);
      if (med > 0 && s.weightKg! > med * 3) {
        addIssue({ kind: 'suspect_outlier', severity: 'warning', row: s.row, exerciseName: ex.hevyName, message: `${s.weightKg} kg × ${s.reps} en "${ex.hevyName}" (${s.workout.startedAt.slice(0, 10)}) es muy superior a la mediana (${med} kg). Requiere revisión manual.` });
      } else if (s.weightKg === 0 && ex.loadType && !['assisted', 'bodyweight', 'bodyweight_plus', 'time_distance'].includes(ex.loadType) && med > 0) {
        addIssue({ kind: 'suspect_outlier', severity: 'info', row: s.row, exerciseName: ex.hevyName, message: `Serie con 0 kg × ${s.reps} en "${ex.hevyName}" (${s.workout.startedAt.slice(0, 10)}).` });
      }
    }
  }

  // Entrenamientos ya importados o eliminados por el usuario
  const claimed = new Set<string>();
  for (const w of wlist) {
    const found = findExisting(ctx, w, claimed);
    if (!found) continue;
    claimed.add(found.id);
    if (found.state === 'undone') continue;
    addIssue({ kind: 'duplicate_workout', severity: 'info', row: w.sets[0]?.row ?? null, message: `El entrenamiento "${w.title}" del ${w.startedAt} ${found.state === 'present' ? 'ya existe' : 'lo eliminaste antes'}; se omitirá.` });
  }

  return {
    workouts: wlist,
    measurements,
    issues,
    exercises,
    stats: {
      workouts: wlist.length,
      sets: allSets.length,
      reps: allSets.reduce((a, s) => a + (s.reps ?? 0), 0),
      distinctExercises: names.length,
      measurements: measurements.length,
      parseErrors,
    },
  };
}

/** ¿La última eliminación la hizo el usuario (y no «Deshacer importación»)? */
function deletedByUser(ctx: Ctx, entity: string, id: string): boolean {
  const last = get(ctx.db, "SELECT origin FROM change_log WHERE entity = ? AND entity_id = ? AND op = 'delete' ORDER BY seq DESC LIMIT 1", entity, id);
  return last?.origin !== 'import';
}

/**
 * Entrenamiento ya guardado que corresponde a uno del CSV: por identificador estable o, si en Hevy cambió el título
 * o la hora de fin, por la misma hora de inicio. `claimed` evita asociar dos del mismo archivo al mismo registro.
 */
function findExisting(ctx: Ctx, w: ParsedWorkout, claimed: Set<string>): { id: string; state: 'present' | 'deleted_by_user' | 'undone' } | null {
  const rows = all(
    ctx.db,
    `SELECT id, deleted_at FROM workouts WHERE user_id = ?1 AND (id = ?2 OR (started_at = ?3 AND
       (import_id IS NOT NULL OR (deleted_at IS NULL AND (title = ?4 OR source = 'hevy_import')))))
      ORDER BY id = ?2 DESC, deleted_at IS NULL DESC`,
    ctx.userId, stableUuid(`hevy-workout:${ctx.userId}:${w.key}`), w.startedAt, w.title,
  ).filter((r) => !claimed.has(String(r.id)));
  const r = rows.find((x) => !x.deleted_at) ?? rows[0];
  if (!r) return null;
  const id = String(r.id);
  return { id, state: !r.deleted_at ? 'present' : deletedByUser(ctx, 'workouts', id) ? 'deleted_by_user' : 'undone' };
}

function importRow(ctx: Ctx, id: string): Rec {
  const r = get(ctx.db, 'SELECT * FROM imports WHERE id = ? AND user_id = ?', id, ctx.userId);
  if (!r) throw notFound('Importación');
  return r;
}
export function serializeImport(r: Rec, includeExercises = true) {
  const payload = r.payload ? (JSON.parse(String(r.payload)) as Analysis) : null;
  return {
    id: r.id,
    source: r.source,
    fileName: r.file_name,
    status: r.status,
    stats: JSON.parse(String(r.stats)),
    issues: JSON.parse(String(r.issues)),
    mapping: JSON.parse(String(r.mapping)),
    exercises: includeExercises ? payload?.exercises ?? [] : undefined,
    createdAt: r.created_at,
    committedAt: r.committed_at,
    undoneAt: r.undone_at,
  };
}

export function createPreview(ctx: Ctx, input: { workoutCsv: string; measurementCsv?: string; fileName?: string }, timeZone: string) {
  if (!input.workoutCsv?.trim()) throw badRequest('workoutCsv es obligatorio');
  const fileHash = sha256(`${input.workoutCsv}\u0000${input.measurementCsv ?? ''}`);
  const prior = get(ctx.db, "SELECT * FROM imports WHERE user_id = ? AND file_hash = ? AND status IN ('preview','committed') ORDER BY created_at DESC LIMIT 1", ctx.userId, fileHash);
  if (prior?.status === 'committed') throw new AppError(409, 'DUPLICATE_IMPORT', 'Este archivo ya fue importado', [{ importId: prior.id }]);
  if (prior) return { record: serializeImport(prior), reused: true };
  const a = analyze(ctx, input.workoutCsv, input.measurementCsv, timeZone);
  const id = uuid();
  const at = nowIso();
  run(ctx.db, 'INSERT INTO imports (id, user_id, source, file_name, file_hash, status, stats, issues, mapping, payload, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.userId, 'hevy', input.fileName ?? 'workout_data.csv', fileHash, 'preview', JSON.stringify(a.stats), JSON.stringify(a.issues), JSON.stringify({ exerciseMapping: {}, exerciseUnits: {} }), JSON.stringify(a), at, at);
  return { record: serializeImport(importRow(ctx, id)), reused: false };
}

export interface MappingInput {
  exerciseMapping?: Record<string, string>;
  exerciseUnits?: Record<string, 'kg' | 'lb'>;
  issueResolutions?: Record<string, 'accept' | 'reject' | 'pending' | 'as_lb'>;
}
export function setMapping(ctx: Ctx, id: string, input: MappingInput) {
  const r = importRow(ctx, id);
  if (r.status !== 'preview') throw invalidState('Sólo se puede modificar una vista previa');
  const mapping = JSON.parse(String(r.mapping)) as Required<Pick<MappingInput, 'exerciseMapping' | 'exerciseUnits'>>;
  for (const [name, exId] of Object.entries(input.exerciseMapping ?? {})) {
    const ok = get(ctx.db, 'SELECT 1 FROM exercises WHERE id = ? AND deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', exId, ctx.userId);
    if (!ok) throw badRequest(`Ejercicio inexistente para "${name}"`);
    mapping.exerciseMapping[name] = exId;
  }
  Object.assign(mapping.exerciseUnits, input.exerciseUnits ?? {});
  const issues = JSON.parse(String(r.issues)) as Array<ImportIssue & { resolution: string }>;
  for (const [iid, res] of Object.entries(input.issueResolutions ?? {})) {
    const iss = issues.find((i) => i.id === iid);
    if (!iss) throw badRequest(`Problema ${iid} inexistente`);
    if (res === 'as_lb' && iss.kind !== 'possible_unit_error') throw badRequest('as_lb sólo aplica a posibles errores de unidad');
    iss.resolution = res;
  }
  run(ctx.db, 'UPDATE imports SET mapping = ?, issues = ?, updated_at = ? WHERE id = ?', JSON.stringify(mapping), JSON.stringify(issues), nowIso(), id);
  return serializeImport(importRow(ctx, id));
}

export function commitImport(ctx: Ctx, id: string) {
  const r = importRow(ctx, id);
  if (r.status !== 'preview') throw invalidState(`La importación está en estado ${String(r.status)}`);
  const a = JSON.parse(String(r.payload)) as Analysis;
  const mapping = JSON.parse(String(r.mapping)) as { exerciseMapping: Record<string, string>; exerciseUnits: Record<string, 'kg' | 'lb'> };
  const issues = JSON.parse(String(r.issues)) as Array<ImportIssue & { resolution: string }>;
  const rowIssue = new Map<number, ImportIssue & { resolution: string }>();
  const exIssue = new Map<string, ImportIssue & { resolution: string }>();
  for (const i of issues) {
    if (i.kind !== 'suspect_outlier' && i.kind !== 'possible_unit_error') continue;
    if (i.row != null) rowIssue.set(i.row, i);
    else if (i.exerciseName) exIssue.set(i.exerciseName, i);
  }
  const counts = { workouts: 0, skippedDuplicateWorkouts: 0, skippedDeletedWorkouts: 0, sets: 0, suspectSets: 0, unverifiedSets: 0, rejectedSets: 0, createdExercises: 0, measurements: 0 };
  const touched = new Set<string>();
  const ictx: Ctx = { ...ctx };
  transaction(ctx.db, () => {
    // Resolver ejercicios
    const exIds = new Map<string, string>();
    for (const e of a.exercises) {
      let exId = mapping.exerciseMapping[e.hevyName] ?? e.suggestedExerciseId;
      if (!exId) {
        const createdId = stableUuid(`hevy-exercise:${ctx.userId}:${normalizeText(e.hevyName)}`);
        const res = create(ictx, 'exercises', { id: createdId, name: e.hevyName, aliases: [e.hevyName], source: 'hevy_import', contentStatus: 'pending', isCustom: true, loadType: 'unknown' }, { internal: true, origin: 'import' });
        run(ctx.db, 'UPDATE exercises SET search_text = ? WHERE id = ?', normalizeText(e.hevyName), createdId);
        if (res.created) counts.createdExercises++;
        exId = createdId;
      }
      exIds.set(e.hevyName, exId);
    }
    // Mediciones primero: el peso corporal permite calcular cargas asistidas
    for (const m of a.measurements) {
      const mid = stableUuid(`hevy-measure:${ctx.userId}:${m.measuredAt}`);
      const old = get(ctx.db, 'SELECT deleted_at FROM body_measurements WHERE id = ?', mid);
      if (old && (!old.deleted_at || deletedByUser(ctx, 'body-measurements', mid))) continue;
      if (old) update(ictx, 'body-measurements', mid, { ...m.values, deletedAt: null }, { internal: true, origin: 'import' });
      else create(ictx, 'body-measurements', { id: mid, measuredAt: m.measuredAt, ...m.values, source: 'hevy_import', notes: `Importado de Hevy (fila ${m.row})` }, { internal: true, origin: 'import' });
      run(ctx.db, 'UPDATE body_measurements SET import_id = ? WHERE id = ?', id, mid);
      counts.measurements++;
    }
    const claimed = new Set<string>();
    for (const w of a.workouts) {
      const found = findExisting(ctx, w, claimed);
      const workoutId = found?.id ?? stableUuid(`hevy-workout:${ctx.userId}:${w.key}`);
      claimed.add(workoutId);
      if (found && found.state !== 'undone') {
        counts[found.state === 'present' ? 'skippedDuplicateWorkouts' : 'skippedDeletedWorkouts']++;
        continue;
      }
      // Si existía (deshecho anteriormente) se restaura en lugar de duplicar
      if (found) {
        update(ictx, 'workouts', workoutId, { deletedAt: null }, { internal: true, origin: 'import' });
        run(ctx.db, 'UPDATE workouts SET import_id = ? WHERE id = ?', id, workoutId);
        for (const we of all(ctx.db, 'SELECT id FROM workout_exercises WHERE workout_id = ? AND deleted_at IS NOT NULL', workoutId)) {
          update(ictx, 'workout-exercises', String(we.id), { deletedAt: null }, { internal: true, origin: 'import' });
        }
      } else {
        create(ictx, 'workouts', { id: workoutId, title: w.title, status: 'finished', startedAt: w.startedAt, endedAt: w.endedAt, notes: w.description, source: 'hevy_import' }, { internal: true, origin: 'import' });
        run(ctx.db, 'UPDATE workouts SET import_id = ? WHERE id = ?', id, workoutId);
      }
      counts.workouts++;
      const weIds = new Map<string, string>();
      const setIds = new Map<string, string[]>(); // series ya guardadas de cada bloque, en el orden del CSV
      const nth = new Map<string, number>();
      let pos = 0;
      for (const s of w.sets) {
        const exId = exIds.get(s.exerciseName)!;
        touched.add(exId);
        const blockKey = `${s.exerciseName}|${s.supersetId ?? ''}`;
        let weId = weIds.get(blockKey);
        if (!weId) {
          weId = stableUuid(`hevy-we:${workoutId}:${blockKey}`);
          if (!get(ctx.db, 'SELECT 1 FROM workout_exercises WHERE id = ?', weId)) {
            create(ictx, 'workout-exercises', { id: weId, workoutId, exerciseId: exId, position: pos++, supersetGroup: s.supersetId, notes: s.exerciseNotes }, { internal: true, origin: 'import' });
          }
          weIds.set(blockKey, weId);
          // La fila original está en la nota: también reconoce las series cuyo id dependía del número de fila
          setIds.set(blockKey, all(ctx.db, "SELECT id FROM workout_sets WHERE workout_exercise_id = ? AND source = 'hevy_import' ORDER BY CAST(substr(notes, 11) AS INTEGER), position, id", weId).map((r) => String(r.id)));
        }
        // Identificador por posición dentro del bloque, no por fila: un CSV más nuevo desplaza las filas
        const n = nth.get(blockKey) ?? 0;
        nth.set(blockKey, n + 1);
        const setId = setIds.get(blockKey)![n] ?? stableUuid(`hevy-set:${workoutId}:${blockKey}:${n}`);
        const iss = rowIssue.get(s.row) ?? exIssue.get(s.exerciseName);
        let verification = 'verified';
        let unit: 'kg' | 'lb' = mapping.exerciseUnits[s.exerciseName] ?? 'kg';
        if (iss) {
          if (iss.resolution === 'reject') verification = 'rejected';
          else if (iss.resolution === 'as_lb') unit = 'lb';
          else if (iss.resolution === 'accept') verification = 'verified';
          else verification = iss.kind === 'suspect_outlier' ? 'suspect' : 'unverified';
        }
        if (verification === 'suspect') counts.suspectSets++;
        if (verification === 'unverified') counts.unverifiedSets++;
        if (verification === 'rejected') counts.rejectedSets++;
        const exRow = get(ctx.db, 'SELECT load_type FROM exercises WHERE id = ?', exId);
        const isAssisted = exRow?.load_type === 'assisted';
        const existingSet = get(ctx.db, 'SELECT id FROM workout_sets WHERE id = ?', setId);
        const setData = {
          id: setId, workoutExerciseId: weId, position: s.setIndex, setType: s.setType,
          weightValue: s.weightKg, weightUnit: s.weightKg != null ? unit : null,
          assistKg: isAssisted ? s.weightKg : null,
          reps: s.reps, durationSeconds: s.durationSeconds, distanceMeters: s.distanceKm != null ? s.distanceKm * 1000 : null,
          rpe: s.rpe != null && s.rpe >= 1 ? s.rpe : null, completed: true, verificationStatus: verification, source: 'hevy_import',
          notes: `Hevy fila ${s.row}: weight_kg=${s.weightKg ?? ''} reps=${s.reps ?? ''} set_type=${s.setType}`,
        };
        if (existingSet) update(ictx, 'workout-sets', setId, { ...setData, deletedAt: null }, { internal: true, origin: 'import' });
        else create(ictx, 'workout-sets', setData, { internal: true, origin: 'import', at: w.startedAt });
        counts.sets++;
      }
    }
    rebuildRecords(ctx, [...touched]);
    for (const w of all(ctx.db, 'SELECT id FROM workouts WHERE import_id = ? AND deleted_at IS NULL', id)) recalculateWorkout(ctx, String(w.id));
    const stats = { ...JSON.parse(String(r.stats)), committed: counts };
    run(ctx.db, "UPDATE imports SET status = 'committed', committed_at = ?, updated_at = ?, stats = ? WHERE id = ?", nowIso(), nowIso(), JSON.stringify(stats), id);
  });
  return serializeImport(importRow(ctx, id));
}

export function cancelImport(ctx: Ctx, id: string) {
  const r = importRow(ctx, id);
  if (r.status !== 'preview') throw invalidState('Sólo se puede cancelar una vista previa');
  run(ctx.db, "UPDATE imports SET status = 'cancelled', payload = NULL, updated_at = ? WHERE id = ?", nowIso(), id);
  return serializeImport(importRow(ctx, id), false);
}

export interface RowCorrection {
  weightValue: number;
  weightUnit?: 'kg' | 'lb';
  reason?: string;
}
/**
 * Aplica correcciones confirmadas por el usuario a series de una importación ya confirmada
 * (p. ej. un decimal mal puesto en Hevy). El valor original queda en la nota de la serie y en el historial.
 * Idempotente: si la serie ya tiene el valor corregido no se modifica.
 */
export function applyCorrections(ctx: Ctx, importId: string, corrections: Record<string, RowCorrection>) {
  const r = importRow(ctx, importId);
  if (r.status !== 'committed') throw invalidState('Las correcciones se aplican sobre una importación confirmada');
  const applied: Array<{ row: number; setId: string; from: unknown; to: number }> = [];
  transaction(ctx.db, () => {
    const touched = new Set<string>();
    const workouts = new Set<string>();
    for (const [rowStr, c] of Object.entries(corrections)) {
      const row = Number(rowStr);
      if (!Number.isInteger(row) || !(c.weightValue >= 0)) throw badRequest(`Corrección inválida para la fila ${rowStr}`);
      const s = get(
        ctx.db,
        `SELECT s.id, s.weight_value, s.weight_unit, s.notes, we.exercise_id, we.workout_id FROM workout_sets s
           JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
          WHERE w.import_id = ? AND w.user_id = ? AND s.deleted_at IS NULL AND s.notes LIKE ?`,
        importId, ctx.userId, `Hevy fila ${row}:%`,
      );
      if (!s) throw notFound(`Serie de la fila ${row}`);
      const unit = c.weightUnit ?? 'kg';
      if (Number(s.weight_value) === c.weightValue && s.weight_unit === unit) continue;
      const note = `${String(s.notes).split(' | ')[0]} | Corregido por el usuario: ${String(s.weight_value)} ${String(s.weight_unit)} → ${c.weightValue} ${unit}${c.reason ? ` (${c.reason})` : ''}`;
      update(ctx, 'workout-sets', String(s.id), { weightValue: c.weightValue, weightUnit: unit, verificationStatus: 'verified', notes: note }, { internal: true, origin: 'import' });
      touched.add(String(s.exercise_id));
      workouts.add(String(s.workout_id));
      applied.push({ row, setId: String(s.id), from: s.weight_value, to: c.weightValue });
    }
    rebuildRecords(ctx, [...touched]);
    for (const w of workouts) recalculateWorkout(ctx, w);
  });
  return applied;
}

/** Deshace una importación confirmada: eliminación lógica de entrenamientos, series y mediciones importadas. */
export function undoImport(ctx: Ctx, id: string) {
  const r = importRow(ctx, id);
  if (r.status !== 'committed') throw invalidState('Sólo se puede deshacer una importación confirmada');
  transaction(ctx.db, () => {
    const touched = new Set<string>();
    for (const w of all(ctx.db, 'SELECT id FROM workouts WHERE import_id = ? AND user_id = ? AND deleted_at IS NULL', id, ctx.userId)) {
      for (const we of all(ctx.db, 'SELECT id, exercise_id FROM workout_exercises WHERE workout_id = ? AND deleted_at IS NULL', w.id)) {
        touched.add(String(we.exercise_id));
        for (const s of all(ctx.db, 'SELECT id FROM workout_sets WHERE workout_exercise_id = ? AND deleted_at IS NULL', we.id)) softDelete(ctx, 'workout-sets', String(s.id), { origin: 'import' });
        softDelete(ctx, 'workout-exercises', String(we.id), { origin: 'import' });
      }
      softDelete(ctx, 'workouts', String(w.id), { origin: 'import' });
    }
    for (const m of all(ctx.db, 'SELECT id FROM body_measurements WHERE import_id = ? AND user_id = ? AND deleted_at IS NULL', id, ctx.userId)) softDelete(ctx, 'body-measurements', String(m.id), { origin: 'import' });
    rebuildRecords(ctx, [...touched]);
    run(ctx.db, "UPDATE imports SET status = 'undone', undone_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), id);
  });
  return serializeImport(importRow(ctx, id), false);
}
