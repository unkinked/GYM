/**
 * Peso y repeticiones para la próxima serie y para empezar la semana siguiente. Código puro (app y servidor).
 *
 * Calcula tres cargas posibles (bajar, mantener, subir) y elige una con reglas sencillas. Groq sólo puede elegir
 * entre las opciones permitidas aquí: nunca inventa un peso. Nada se aplica sin que el usuario lo acepte.
 */
import { LB_TO_KG, type WeightUnit } from '../types.js';

export type LoadMove = 'bajar' | 'mantener' | 'subir';
export interface AdvisorSet { weightValue: number; weightUnit: WeightUnit; reps: number; rir: number | null; failed?: boolean }
export interface AdvisorInput {
  loadType: string;
  target: { sets: number | null; repsMin: number | null; repsMax: number | null; rirTarget: number | null };
  /** Series de trabajo de hoy, en orden. Vacío = se recomienda con qué empezar. */
  today: AdvisorSet[];
  /** Sesiones anteriores equivalentes, la más reciente primero. */
  previous: Array<{ daysAgo: number; sets: AdvisorSet[] }>;
  scale: { values: number[]; unit: WeightUnit } | null;
  /** Fatiga declarada hoy (1–10). */
  fatigue: number | null;
  lightDay: boolean;
}
export interface LoadOption { move: LoadMove; weightValue: number; weightUnit: WeightUnit }
export interface LoadAdvice extends LoadOption { reps: number; reason: string; approx: boolean }
export interface LoadPlan { stage: 'start' | 'next'; options: LoadOption[]; advice: LoadAdvice; repsRange: [number, number] }

const LOADED = new Set(['barbell', 'smith', 'dumbbell', 'machine_weight', 'cable', 'external', 'bodyweight_plus']);
const HIGH_FATIGUE = 8;
const LONG_BREAK_DAYS = 21;
const kg = (v: number, u: WeightUnit) => (u === 'lb' ? v * LB_TO_KG : v);
const round = (n: number) => Math.round(n * 100) / 100;

/** Escalón habitual cuando no hay una escala registrada para el equipo. */
function usualStep(loadType: string, value: number, unit: WeightUnit): number {
  const lb = unit === 'lb';
  if (loadType === 'dumbbell') return lb ? 5 : 2;
  if (loadType === 'machine_weight') return kg(value, unit) >= 100 ? (lb ? 20 : 10) : lb ? 10 : 5;
  return lb ? 5 : 2.5;
}

function neighbour(i: AdvisorInput, from: AdvisorSet, dir: 1 | -1): number | null {
  if (i.scale?.values.length) {
    const here = kg(from.weightValue, from.weightUnit);
    const all = [...new Set(i.scale.values)].sort((a, b) => a - b);
    const next = dir === 1 ? all.find((v) => kg(v, i.scale!.unit) > here + 0.05) : all.reverse().find((v) => kg(v, i.scale!.unit) < here - 0.05);
    return next != null && next > 0 ? next : null;
  }
  const next = round(from.weightValue + dir * usualStep(i.loadType, from.weightValue, from.weightUnit));
  return next > 0 ? next : null;
}

const label = (o: { weightValue: number; weightUnit: string }) => `${String(o.weightValue).replace('.', ',')} ${o.weightUnit}`;

/** Primera serie de trabajo: descarta las de calentamiento marcadas como normales (menos del 60 % de la mayor). */
export function firstWorkingSet(sets: AdvisorSet[]): AdvisorSet | null {
  const top = Math.max(0, ...sets.map((s) => kg(s.weightValue, s.weightUnit)));
  return sets.find((s) => !s.failed && kg(s.weightValue, s.weightUnit) >= top * 0.6) ?? null;
}

export function planLoad(i: AdvisorInput): LoadPlan | null {
  if (!LOADED.has(i.loadType)) return null;
  const clean = (sets: AdvisorSet[]) => sets.filter((s) => s.weightValue > 0 && (s.failed || s.reps > 0));
  const today = clean(i.today);
  const last = i.previous.map((p) => ({ ...p, sets: clean(p.sets) })).find((p) => p.sets.length);
  // Subir de 20 a 60 kg al empezar es calentar: hasta acercarse al peso habitual vale el punto de partida de la última vez
  const usual = Math.max(0, ...(last?.sets ?? []).map((s) => kg(s.weightValue, s.weightUnit)));
  const warmingUp = today.every((s) => !s.failed && kg(s.weightValue, s.weightUnit) < usual * 0.6);
  const stage = today.length && !warmingUp ? 'next' : 'start';
  const ref = stage === 'next' ? today[today.length - 1]! : last ? firstWorkingSet(last.sets) : null;
  if (!ref) return null;

  const min = i.target.repsMin ?? 8;
  const max = Math.max(min, i.target.repsMax ?? 12);
  const targetRir = i.target.rirTarget ?? 2;
  const tired = (i.fatigue ?? 0) >= HIGH_FATIGUE;
  let move: LoadMove = 'mantener';
  let why: string;
  let canRaise = !tired && !i.lightDay;

  if (stage === 'next') {
    const rir = ref.rir;
    const rirText = rir == null ? '' : ` y te quedaban ${rir}`;
    if (ref.failed) {
      move = 'bajar'; canRaise = false; why = `No completaste el intento con ${label(ref)}.`;
    } else if (ref.reps < min) {
      canRaise = false;
      move = rir === 0 || ref.reps <= min - 3 ? 'bajar' : 'mantener';
      why = `Hiciste ${ref.reps} repeticiones${rirText}; el mínimo es ${min}.`;
    } else if (rir === 0) {
      canRaise = false;
      move = ref.reps === min ? 'bajar' : 'mantener';
      why = `Llegaste al límite con ${ref.reps} repeticiones.`;
    } else if (ref.reps >= max || (rir != null && rir >= targetRir + 2)) {
      move = 'subir'; why = `Hiciste ${ref.reps} repeticiones${rirText}: tienes margen.`;
    } else why = `Hiciste ${ref.reps} repeticiones${rirText}, dentro de tu rango de ${min} a ${max}.`;
  } else {
    const work = last!.sets.filter((s) => kg(s.weightValue, s.weightUnit) >= usual * 0.6);
    const low = work.filter((s) => s.failed || s.reps < min).length;
    const atLimit = work.some((s) => s.failed || s.rir === 0);
    const best = work.reduce((a, b) => (kg(b.weightValue, b.weightUnit) > kg(a.weightValue, a.weightUnit) ? b : a));
    const before = `La última vez empezaste con ${label(ref)} × ${ref.reps} y llegaste a ${label(best)} × ${best.reps}.`;
    if (last!.daysAgo >= LONG_BREAK_DAYS) {
      move = 'bajar'; canRaise = false; why = `${before} Pasaron ${last!.daysAgo} días: retoma con algo menos.`;
    } else if (low * 2 > work.length) {
      move = 'bajar'; canRaise = false; why = `${before} La mayoría de las series quedó por debajo de ${min} repeticiones.`;
    } else if (low || atLimit) {
      canRaise = false; why = `${before} Alguna serie quedó al límite: repite el peso y busca completar el rango.`;
    } else if (work.every((s) => s.reps >= max)) {
      move = 'subir'; why = `${before} Completaste ${max} o más repeticiones en todas las series.`;
    } else why = `${before} Repite el peso y suma repeticiones; al llegar a ${max} en todas, toca subir.`;
  }
  if (move === 'subir' && !canRaise) {
    move = 'mantener';
    why += tired ? ` Declaraste fatiga ${i.fatigue}/10: hoy no conviene subir.` : ' Hoy es un día ligero: no conviene subir.';
  }

  const options: LoadOption[] = [{ move: 'mantener', weightValue: ref.weightValue, weightUnit: ref.weightUnit }];
  const down = neighbour(i, ref, -1);
  const up = canRaise ? neighbour(i, ref, 1) : null;
  const unit = i.scale?.values.length ? i.scale.unit : ref.weightUnit;
  if (down != null) options.unshift({ move: 'bajar', weightValue: down, weightUnit: unit });
  if (up != null) options.push({ move: 'subir', weightValue: up, weightUnit: unit });
  let chosen = options.find((o) => o.move === move);
  if (!chosen) {
    why += move === 'subir' ? ' No hay un peso mayor registrado: suma repeticiones.' : ' No hay un peso menor registrado: haz menos repeticiones.';
    chosen = options.find((o) => o.move === 'mantener')!;
  }
  const reps = chosen.move === 'mantener' ? Math.min(max, Math.max(min, ref.reps + (stage === 'start' ? 1 : 0))) : min;
  return {
    stage, options, repsRange: [min, max],
    advice: { ...chosen, reps, reason: why, approx: !i.scale?.values.length && chosen.move !== 'mantener' },
  };
}

export const describeLoad = (a: { weightValue: number; weightUnit: string; reps: number }): string => `${label(a)} × ${a.reps}`;
