import type { BodyMeasurement, ImportIssue, ImportPreview, SetType } from '@/types/api';
import { generateUUID } from './uuid';
import { normalizeText } from './dates';
import { parseDecimal } from './numbers';

/**
 * Parser CSV respetando comillas escapadas.
 */
export function parseCsv(content: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  // Las hojas de cálculo en español exportan con ";" porque la coma es decimal
  const headerLine = content.split('\n', 1)[0];
  const separator = headerLine.includes(';') && !headerLine.includes(',') ? ';' : ',';

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === separator) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().replace(/^\uFEFF/, ''));

  return rows
    .slice(1)
    .filter((r) => r.some((cell) => cell.trim() !== ''))
    .map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = (r[idx] ?? '').trim();
      });
      return obj;
    });
}

const MONTHS_ES: Record<string, number> = {
  ene: 0,
  feb: 1,
  mar: 2,
  abr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  ago: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dic: 11,
  jan: 0,
  apr: 3,
  aug: 7,
  dec: 11,
};

/** Orden de las fechas numéricas de un archivo: día/mes o mes/día. */
export type DateOrder = 'dmy' | 'mdy';

const NUMERIC_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/;
const TIME = '(?:,?\\s*(\\d{1,2}):(\\d{2})(?::\\d{2})?\\s*([ap])?\\.?\\s?m?\\.?)?';
const NAMED_DATE = new RegExp(`^(\\d{1,2})\\s+(?:de\\s+)?([a-z]+)\\.?,?\\s+(?:de\\s+)?(\\d{4})${TIME}$`);
const NAMED_DATE_US = new RegExp(`^([a-z]+)\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})${TIME}$`);
const NUMERIC_DATE_TIME = new RegExp(`${NUMERIC_DATE.source}${TIME}$`);
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(z|[+-]\d{2}:?\d{2})?)?$/;

function buildLocalDate(
  year: number,
  month: number,
  day: number,
  hour?: string,
  minute?: string,
  meridiem?: string,
): string | null {
  let h = hour ? Number(hour) : 12;
  if (meridiem) h = (h % 12) + (meridiem === 'p' ? 12 : 0);
  const m = minute ? Number(minute) : 0;
  const d = new Date(year, month, day, h, m, 0);
  // Rechaza fechas imposibles (31/02, mes 13, 25:00) en vez de desplazarlas
  if (d.getMonth() !== month || d.getDate() !== day || h > 23 || m > 59) return null;
  return d.toISOString();
}

/**
 * Interpreta fechas de Hevy en hora local: "11 dic 2026, 17:40", "11/12/2026 17:40" o ISO.
 * Devuelve null si no se entiende: nunca se sustituye por la fecha de hoy.
 */
export function parseHevyDate(raw: string, order: DateOrder = 'dmy'): string | null {
  const clean = normalizeText(raw).replace(/\s+/g, ' ');
  let m = clean.match(NAMED_DATE);
  if (m) {
    const month = MONTHS_ES[m[2].slice(0, 3)];
    return month === undefined ? null : buildLocalDate(Number(m[3]), month, Number(m[1]), m[4], m[5], m[6]);
  }
  m = clean.match(NAMED_DATE_US);
  if (m) {
    const month = MONTHS_ES[m[1].slice(0, 3)];
    return month === undefined ? null : buildLocalDate(Number(m[3]), month, Number(m[2]), m[4], m[5], m[6]);
  }
  m = clean.match(NUMERIC_DATE_TIME);
  if (m) {
    const [day, month] = order === 'dmy' ? [m[1], m[2]] : [m[2], m[1]];
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return buildLocalDate(year, Number(month) - 1, Number(day), m[4], m[5], m[6]);
  }
  m = clean.match(ISO_DATE);
  if (m) {
    if (m[6]) {
      const d = new Date(raw.trim());
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    return buildLocalDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m[4], m[5]);
  }
  return null;
}

/**
 * Deduce el orden día/mes mirando TODAS las fechas del archivo: basta una con un número mayor que 12.
 * 'ask' = no se puede saber (o el archivo se contradice) y debe decidirlo la persona.
 */
export function inferDateOrder(dates: string[]): DateOrder | 'ask' {
  let dmy = false;
  let mdy = false;
  let ambiguous = false;
  for (const raw of dates) {
    const m = raw.trim().match(NUMERIC_DATE);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12) dmy = true;
    else if (b > 12) mdy = true;
    else if (a !== b) ambiguous = true;
  }
  if (dmy && mdy) return 'ask';
  if (dmy) return 'dmy';
  if (mdy) return 'mdy';
  return ambiguous ? 'ask' : 'dmy';
}

const DATE_COLUMNS = ['start_time', 'end_time', 'date'];

export function hevyDates(...csvs: Array<string | null>): string[] {
  return csvs.flatMap((csv) =>
    (csv ? parseCsv(csv) : []).flatMap((row) => DATE_COLUMNS.map((c) => row[c] ?? '').filter(Boolean)),
  );
}

/** Reescribe las fechas numéricas en ISO para que el servidor no tenga que adivinar el orden. */
export function withIsoDates(csv: string, order: DateOrder): string {
  const rows = parseCsv(csv);
  if (!rows.length || !hevyDates(csv).some((d) => NUMERIC_DATE.test(d))) return csv;
  const headers = Object.keys(rows[0]);
  const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [
    headers.map(quote).join(','),
    ...rows.map((row) =>
      headers
        .map((h) => quote(DATE_COLUMNS.includes(h) ? (parseHevyDate(row[h], order) ?? row[h]) : row[h]))
        .join(','),
    ),
  ].join('\n');
}

// ------------------------------------------------------------------ Correspondencia de ejercicios
type CatalogEntry = { id: string; name: string; aliases: string[] };

const words = (s: string) => normalizeText(s).split(/[^a-z0-9ñ]+/).filter(Boolean);
const stem = (s: string) => words(s).map((w) => w.replace(/(es|s)$/, '')).join(' ');

/** Coincidencia por nombre o alias completo (ignora tildes, signos y plurales); nunca por trozos del nombre. */
export function matchHevyExercise(hevyName: string, catalog: CatalogEntry[]): string | null {
  const names = (ex: CatalogEntry) => [ex.name, ...(ex.aliases ?? [])];
  const exact = words(hevyName).join(' ');
  if (!exact) return null;
  // El nombre propio manda sobre los alias de otros ejercicios
  const found =
    catalog.find((ex) => words(ex.name).join(' ') === exact) ??
    catalog.find((ex) => names(ex).some((n) => words(n).join(' ') === exact));
  if (found) return found.id;
  const target = stem(hevyName);
  const similar = catalog.filter((ex) => names(ex).some((n) => stem(n) === target));
  return similar.length === 1 ? similar[0].id : null;
}

/** Ejercicios de nombre parecido, para ofrecerlos primero cuando no hay coincidencia segura. */
export function similarExercises(hevyName: string, catalog: CatalogEntry[], limit = 5): string[] {
  const tokens = (s: string) => new Set(stem(s).split(' ').filter((w) => w.length > 2));
  const target = tokens(hevyName);
  return catalog
    .map((ex) => {
      const score = Math.max(
        ...[ex.name, ...(ex.aliases ?? [])].map((n) => {
          const other = tokens(n);
          const shared = [...target].filter((w) => other.has(w)).length;
          return shared / Math.max(1, target.size, other.size);
        }),
      );
      return { id: ex.id, score };
    })
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.id);
}

// ------------------------------------------------------------------ Análisis local
export interface HevySet {
  row: number;
  exerciseName: string;
  supersetId: string | null;
  exerciseNotes: string | null;
  setType: SetType;
  weight: number | null;
  reps: number | null;
  distanceKm: number | null;
  durationSeconds: number | null;
  rpe: number | null;
}
export interface HevySession {
  title: string;
  startedAt: string;
  endedAt: string;
  description: string | null;
  sets: HevySet[];
}
export interface HevyMeasurement {
  measuredAt: string;
  values: Partial<BodyMeasurement>;
}
export interface LocalHevyAnalysis {
  preview: ImportPreview;
  sessions: HevySession[];
  measurements: HevyMeasurement[];
}

const SET_TYPES: Record<string, SetType> = {
  warmup: 'warmup',
  failure: 'failure',
  dropset: 'drop',
  drop: 'drop',
};

const MEASUREMENT_COLUMNS: Record<string, keyof BodyMeasurement> = {
  weight_kg: 'weightKg',
  fat_percent: 'bodyFatPercent',
  neck_cm: 'neckCm',
  shoulder_cm: 'shouldersCm',
  chest_cm: 'chestCm',
  left_bicep_cm: 'armLeftCm',
  right_bicep_cm: 'armRightCm',
  left_forearm_cm: 'forearmLeftCm',
  right_forearm_cm: 'forearmRightCm',
  abdomen_cm: 'abdomenCm',
  waist_cm: 'waistCm',
  hips_cm: 'hipsCm',
  left_thigh_cm: 'thighLeftCm',
  right_thigh_cm: 'thighRightCm',
  left_calf_cm: 'calfLeftCm',
  right_calf_cm: 'calfRightCm',
};

/**
 * Análisis local offline del CSV de Hevy cuando no hay conexión con el backend.
 * Las filas con fecha o ejercicio ilegible no se importan y quedan como 'parse_error';
 * las unidades dudosas y los pesos atípicos se listan todos para revisarlos antes de confirmar.
 */
export function analyzeHevyCsvLocally(
  workoutCsv: string | null,
  measurementCsv: string | null,
  catalogExercises: CatalogEntry[],
  dateOrder: DateOrder = 'dmy',
): LocalHevyAnalysis {
  const sessions = new Map<string, HevySession>();
  const measurements: HevyMeasurement[] = [];
  const exerciseCounts = new Map<string, number>();
  const issues: ImportIssue[] = [];
  let totalSets = 0;
  let totalReps = 0;

  const parseError = (id: string, row: number, message: string) =>
    issues.push({ id, kind: 'parse_error', severity: 'error', message, row, resolution: 'pending' });

  (workoutCsv ? parseCsv(workoutCsv) : []).forEach((row, index) => {
    const rowNum = index + 2;
    const exName = row.exercise_title || '';
    if (!exName) {
      parseError(`parse-${rowNum}`, rowNum, `Fila ${rowNum} sin nombre de ejercicio: no se importará.`);
      return;
    }
    const startedAt = parseHevyDate(row.start_time || '', dateOrder);
    if (!startedAt) {
      parseError(`date-${rowNum}`, rowNum, `Fila ${rowNum}: fecha no reconocida "${row.start_time ?? ''}". No se importará.`);
      return;
    }

    const title = row.title || 'Entrenamiento Hevy';
    const key = `${title}__${startedAt}`;
    let session = sessions.get(key);
    if (!session) {
      session = {
        title,
        startedAt,
        endedAt: parseHevyDate(row.end_time || '', dateOrder) ?? startedAt,
        description: row.description || null,
        sets: [],
      };
      sessions.set(key, session);
    }

    const weight = parseDecimal(row.weight_kg);
    const reps = parseDecimal(row.reps);
    const rpe = parseDecimal(row.rpe);
    session.sets.push({
      row: rowNum,
      exerciseName: exName,
      supersetId: row.superset_id || null,
      exerciseNotes: row.exercise_notes || null,
      setType: SET_TYPES[(row.set_type || '').toLowerCase()] ?? 'normal',
      weight: weight !== null && weight >= 0 ? weight : null,
      reps: reps !== null && reps >= 0 ? Math.round(reps) : null,
      distanceKm: parseDecimal(row.distance_km),
      durationSeconds: parseDecimal(row.duration_seconds),
      rpe: rpe !== null && rpe >= 1 && rpe <= 10 ? rpe : null,
    });
    totalSets += 1;
    totalReps += reps ?? 0;
    exerciseCounts.set(exName, (exerciseCounts.get(exName) ?? 0) + 1);

    if (weight === null && row.weight_kg) {
      parseError(`weight-${rowNum}`, rowNum, `Fila ${rowNum}: peso ilegible "${row.weight_kg}" en "${exName}". Se importará sin peso.`);
    }
    if (weight !== null && (weight > 300 || weight < 0)) {
      issues.push({
        id: `outlier-${rowNum}`,
        kind: 'suspect_outlier',
        severity: 'warning',
        message: `Peso atípico (${weight} kg) en "${exName}" (fila ${rowNum}).`,
        row: rowNum,
        exerciseName: exName,
        resolution: 'pending',
      });
    } else if (
      weight !== null &&
      weight >= 55 &&
      weight % 5 === 0 &&
      /polea|jalon|remo|maquina|pec deck|extension|curl|abduc|aduc/i.test(normalizeText(exName))
    ) {
      issues.push({
        id: `unit-${rowNum}`,
        kind: 'possible_unit_error',
        severity: 'warning',
        message: `"${exName}" tiene ${weight} kg en máquina/polea (fila ${rowNum}). ¿Estaba realmente en libras (lb)?`,
        row: rowNum,
        exerciseName: exName,
        resolution: 'pending',
      });
    }
  });

  (measurementCsv ? parseCsv(measurementCsv) : []).forEach((row, index) => {
    const rowNum = index + 2;
    const measuredAt = parseHevyDate(row.date || '', dateOrder);
    if (!measuredAt) {
      parseError(`mdate-${rowNum}`, rowNum, `Medición de la fila ${rowNum}: fecha no reconocida "${row.date ?? ''}". No se importará.`);
      return;
    }
    const values: Partial<BodyMeasurement> = {};
    for (const [column, field] of Object.entries(MEASUREMENT_COLUMNS)) {
      const n = parseDecimal(row[column]);
      if (n !== null && n > 0) Object.assign(values, { [field]: n });
    }
    if (Object.keys(values).length) measurements.push({ measuredAt, values });
  });

  return {
    sessions: [...sessions.values()],
    measurements,
    preview: {
      id: generateUUID(),
      status: 'preview',
      stats: {
        workouts: sessions.size,
        sets: totalSets,
        reps: totalReps,
        distinctExercises: exerciseCounts.size,
        measurements: measurements.length,
      },
      exercises: Array.from(exerciseCounts.entries()).map(([hevyName, sets]) => ({
        hevyName,
        sets,
        suggestedExerciseId: matchHevyExercise(hevyName, catalogExercises),
        possibleDuplicates: [],
      })),
      issues,
    },
  };
}
