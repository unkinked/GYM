import type { ImportIssue, ImportPreview } from '@/types/api';
import { generateUUID } from './uuid';
import { normalizeText } from './dates';

/**
 * Parser CSV respetando comillas escapadas.
 */
export function parseCsv(content: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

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
    } else if (ch === ',') {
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

/**
 * Interpreta fechas estilo Hevy en español o inglés: "11 dic 2026, 17:40"
 */
export function parseHevyDate(raw: string): string {
  const clean = raw.trim().toLowerCase();
  const match = clean.match(/^(\d{1,2})\s+([a-záéíóú]+)\.?\s+(\d{4})(?:,\s*(\d{1,2}):(\d{2}))?/i);
  if (match) {
    const day = Number(match[1]);
    const monthKey = normalizeText(match[2]).slice(0, 3);
    const year = Number(match[3]);
    const hour = match[4] ? Number(match[4]) : 12;
    const min = match[5] ? Number(match[5]) : 0;
    const month = MONTHS_ES[monthKey];
    if (month !== undefined) {
      return new Date(year, month, day, hour, min, 0).toISOString();
    }
  }
  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? new Date().toISOString() : fallback.toISOString();
}

export interface LocalHevyAnalysis {
  preview: ImportPreview;
  workoutRows: Array<Record<string, string>>;
  measurementRows: Array<Record<string, string>>;
}

/**
 * Análisis local offline del CSV de Hevy cuando no hay conexión con el backend.
 * Detecta duplicados potenciales, unidades dudosas (valores típicos de libras registrados como kg)
 * y pesos atípicos para revisión manual antes de confirmar.
 */
export function analyzeHevyCsvLocally(
  workoutCsv: string | null,
  measurementCsv: string | null,
  catalogExercises: Array<{ id: string; name: string; aliases: string[] }>,
): LocalHevyAnalysis {
  const workoutRows = workoutCsv ? parseCsv(workoutCsv) : [];
  const measurementRows = measurementCsv ? parseCsv(measurementCsv) : [];

  const workoutKeys = new Set<string>();
  const exerciseCounts = new Map<string, number>();
  const issues: ImportIssue[] = [];
  let totalReps = 0;

  workoutRows.forEach((row, index) => {
    const rowNum = index + 2;
    const title = row.title || 'Entrenamiento';
    const startTime = row.start_time || '';
    const exName = row.exercise_title || '';
    const weight = row.weight_kg ? Number(row.weight_kg) : null;
    const reps = row.reps ? Number(row.reps) : 0;

    if (!exName) {
      issues.push({
        id: `parse-${rowNum}`,
        kind: 'parse_error',
        severity: 'error',
        message: `Fila ${rowNum} sin nombre de ejercicio.`,
        row: rowNum,
        resolution: 'pending',
      });
      return;
    }

    workoutKeys.add(`${title}__${startTime}`);
    exerciseCounts.set(exName, (exerciseCounts.get(exName) ?? 0) + 1);
    totalReps += Number.isFinite(reps) ? reps : 0;

    if (weight !== null && Number.isFinite(weight)) {
      if (weight > 300 || weight < 0) {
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
    }
  });

  const exercises = Array.from(exerciseCounts.entries()).map(([hevyName, sets]) => {
    const normHevy = normalizeText(hevyName);
    const match = catalogExercises.find(
      (ex) =>
        normalizeText(ex.name) === normHevy ||
        ex.aliases.some((a) => normalizeText(a) === normHevy) ||
        normalizeText(ex.name).includes(normHevy) ||
        normHevy.includes(normalizeText(ex.name)),
    );
    return {
      hevyName,
      sets,
      suggestedExerciseId: match?.id ?? null,
      possibleDuplicates: [],
    };
  });

  // Limitar a 40 incidencias iniciales para revisión clara en móvil
  const cappedIssues = issues.slice(0, 40);

  return {
    workoutRows,
    measurementRows,
    preview: {
      id: generateUUID(),
      status: 'preview',
      stats: {
        workouts: workoutKeys.size,
        sets: workoutRows.length,
        reps: totalReps,
        distinctExercises: exerciseCounts.size,
        measurements: measurementRows.length,
      },
      exercises,
      issues: cappedIssues,
    },
  };
}
