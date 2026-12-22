import type { BodyMeasurement, Workout } from '@/types/api';
import { getMondayIso } from './dates';
import { parseDecimal } from './numbers';

/** Último valor conocido de cada medida (cada registro sólo trae lo que se midió ese día). */
export function latestPerField(measurements: BodyMeasurement[]): BodyMeasurement | null {
  const sorted = [...measurements].sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
  if (!sorted[0]) return null;
  const latest: Record<string, unknown> = { ...sorted[0] };
  for (const m of sorted) {
    for (const [key, value] of Object.entries(m)) {
      if (latest[key] === null || latest[key] === undefined) latest[key] = value;
    }
  }
  return latest as unknown as BodyMeasurement;
}

/** Volumen y repeticiones por semana natural (lunes a domingo, hora local), de la más antigua a la más reciente. */
export function weeklyVolume(
  workouts: Workout[],
  limit = 10,
): Array<{ monday: string; week: string; volume: number; reps: number }> {
  const weeks = new Map<string, { monday: string; week: string; volume: number; reps: number }>();
  for (const w of workouts) {
    const monday = getMondayIso(new Date(w.startedAt));
    const entry = weeks.get(monday) ?? {
      monday,
      week: `${Number(monday.slice(8))}/${Number(monday.slice(5, 7))}`,
      volume: 0,
      reps: 0,
    };
    entry.volume += w.summary?.validVolumeKg ?? 0;
    entry.reps += w.summary?.totalReps ?? 0;
    weeks.set(monday, entry);
  }
  return [...weeks.values()]
    .sort((a, b) => a.monday.localeCompare(b.monday))
    .slice(-limit)
    .map((w) => ({ ...w, volume: Math.round(w.volume) }));
}

export interface NumberField<K extends string> {
  key: K;
  label: string;
  raw: string;
  min: number;
  max: number;
  integer?: boolean;
}

/** Lee un formulario numérico con coma o punto decimal. Exige al menos un valor y avisa del primero que no sirva. */
export function readNumberFields<K extends string>(
  fields: Array<NumberField<K>>,
): { ok: true; values: Partial<Record<K, number>> } | { ok: false; error: string } {
  const values: Partial<Record<K, number>> = {};
  for (const f of fields) {
    if (!f.raw.trim()) continue;
    const n = parseDecimal(f.raw);
    if (n === null || n < f.min || n > f.max || (f.integer && !Number.isInteger(n))) {
      return { ok: false, error: `${f.label}: escribe un número${f.integer ? ' entero' : ''} entre ${f.min} y ${f.max}.` };
    }
    values[f.key] = n;
  }
  if (!Object.keys(values).length) return { ok: false, error: 'Escribe al menos un valor antes de guardar.' };
  return { ok: true, values };
}
