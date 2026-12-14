/**
 * Sistema de pesos de TRUE Gym.
 * Reglas: nunca se redondea durante los cálculos; sólo al presentar (formatWeight).
 * Se conserva siempre el valor y unidad originales; `weightKg` es la normalización exacta.
 */
import type { LoadType, Laterality, WeightEntryMode, WeightUnit } from '../../../shared/types.js';

export const LB_TO_KG = 0.45359237;

export function toKg(value: number, unit: WeightUnit): number {
  return unit === 'kg' ? value : value * LB_TO_KG;
}
export function fromKg(kg: number, unit: WeightUnit): number {
  return unit === 'kg' ? kg : kg / LB_TO_KG;
}
export function convert(value: number, from: WeightUnit, to: WeightUnit): number {
  return from === to ? value : fromKg(toKg(value, from), to);
}
/** Redondeo SÓLO para mostrar. */
export function formatWeight(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * f) / f;
}

export interface WeightQty {
  value: number;
  unit: WeightUnit;
}

export interface BarbellResult {
  barKg: number;
  perSideKg: number;
  platesKg: number;
  totalKg: number;
  plateCount: number;
}
/** Carga total de barra + discos (los discos se indican POR LADO). */
export function barbellTotal(bar: WeightQty, platesPerSide: WeightQty[]): BarbellResult {
  const barKg = toKg(bar.value, bar.unit);
  const perSideKg = platesPerSide.reduce((acc, p) => acc + toKg(p.value, p.unit), 0);
  return { barKg, perSideKg, platesKg: perSideKg * 2, totalKg: barKg + perSideKg * 2, plateCount: platesPerSide.length * 2 };
}

/**
 * Descompone un peso objetivo en discos por lado usando sólo los discos disponibles (greedy por tamaño).
 * Devuelve null si no se puede formar exactamente.
 */
export function platesForTarget(targetKg: number, bar: WeightQty, available: Array<WeightQty & { pairs: number }>): WeightQty[] | null {
  let remainingPerSide = (targetKg - toKg(bar.value, bar.unit)) / 2;
  if (remainingPerSide < -1e-9) return null;
  const sorted = [...available].sort((a, b) => toKg(b.value, b.unit) - toKg(a.value, a.unit));
  const used: WeightQty[] = [];
  for (const p of sorted) {
    const kg = toKg(p.value, p.unit);
    let n = 0;
    while (n < p.pairs && remainingPerSide - kg > -1e-9) {
      remainingPerSide -= kg;
      used.push({ value: p.value, unit: p.unit });
      n++;
    }
  }
  return Math.abs(remainingPerSide) < 1e-6 ? used : null;
}

export interface LoadInput {
  loadType: LoadType;
  weightValue?: number | null;
  weightUnit?: WeightUnit | null;
  weightEntryMode?: WeightEntryMode | null;
  laterality?: Laterality | null;
  bodyweightKg?: number | null;
  assistKg?: number | null;
  addedKg?: number | null;
  machineLevel?: number | null;
}
export interface LoadResult {
  /** Valor introducido normalizado a kg, tal cual (p. ej. peso de UNA mancuerna). */
  weightKg: number | null;
  /** Carga efectiva por repetición usada para volumen; null si no se conoce. */
  effectiveLoadKg: number | null;
  known: boolean;
  explanation: string;
}

/**
 * Calcula la carga efectiva de una serie.
 * - Mancuernas registradas por mano en ejercicio bilateral simultáneo: carga combinada = 2 × mano.
 * - Mancuernas alternas o unilaterales: cada repetición mueve una mancuerna → carga = 1 × mano.
 * - Asistido: peso corporal − asistencia (requiere peso corporal conocido).
 * - Lastre: peso corporal + lastre.
 * - Niveles de máquina sin peso conocido y ejercicios de tiempo/distancia: carga desconocida (null).
 * - Máquinas: se usa el peso INDICADO; no se asume que coincide con la resistencia mecánica real.
 */
export function computeLoad(i: LoadInput): LoadResult {
  const unit: WeightUnit = i.weightUnit ?? 'kg';
  const weightKg = i.weightValue != null ? toKg(i.weightValue, unit) : null;
  const mode = i.weightEntryMode ?? 'total';
  const lat = i.laterality ?? 'bilateral';
  const bw = i.bodyweightKg ?? null;

  switch (i.loadType) {
    case 'machine_level':
      return { weightKg: null, effectiveLoadKg: null, known: false, explanation: 'Nivel numérico sin peso conocido: no suma volumen en kg' };
    case 'time_distance':
      return { weightKg, effectiveLoadKg: null, known: false, explanation: 'Ejercicio de tiempo/distancia' };
    case 'bodyweight':
      return bw != null
        ? { weightKg, effectiveLoadKg: bw, known: true, explanation: 'Peso corporal' }
        : { weightKg, effectiveLoadKg: null, known: false, explanation: 'Peso corporal desconocido' };
    case 'bodyweight_plus': {
      const added = i.addedKg ?? weightKg ?? 0;
      return bw != null
        ? { weightKg, effectiveLoadKg: bw + added, known: true, explanation: 'Peso corporal + lastre' }
        : { weightKg, effectiveLoadKg: null, known: false, explanation: 'Peso corporal desconocido; lastre registrado' };
    }
    case 'assisted': {
      const assist = i.assistKg ?? weightKg ?? 0;
      return bw != null
        ? { weightKg, effectiveLoadKg: Math.max(0, bw - assist), known: true, explanation: 'Peso corporal − asistencia' }
        : { weightKg, effectiveLoadKg: null, known: false, explanation: 'Asistencia registrada; falta peso corporal para calcular carga' };
    }
    default: {
      if (weightKg == null) return { weightKg: null, effectiveLoadKg: null, known: false, explanation: 'Sin peso registrado' };
      if (mode === 'per_hand') {
        if (lat === 'bilateral') return { weightKg, effectiveLoadKg: weightKg * 2, known: true, explanation: 'Peso por mano × 2 (bilateral simultáneo)' };
        return { weightKg, effectiveLoadKg: weightKg, known: true, explanation: 'Peso por mano (alterno/unilateral)' };
      }
      if (mode === 'per_side') return { weightKg, effectiveLoadKg: weightKg, known: true, explanation: 'Peso por lado (unilateral)' };
      const label = i.loadType === 'machine_weight' || i.loadType === 'cable' ? 'Peso indicado en la máquina' : 'Peso total';
      return { weightKg, effectiveLoadKg: weightKg, known: true, explanation: label };
    }
  }
}

export interface ScaleSuggestion {
  value: number;
  unit: WeightUnit;
  kg: number;
  index: number;
  exact: boolean;
}
/** Sugiere un valor DISPONIBLE de la escala (nunca inventa valores intermedios). */
export function snapToScale(targetKg: number, values: number[], unit: WeightUnit, direction: 'nearest' | 'up' | 'down' = 'nearest'): ScaleSuggestion | null {
  if (!values.length) return null;
  const opts = values.map((v, index) => ({ value: v, kg: toKg(v, unit), index })).sort((a, b) => a.kg - b.kg);
  let pick: (typeof opts)[number] | undefined;
  if (direction === 'up') pick = opts.find((o) => o.kg >= targetKg - 1e-9) ?? opts[opts.length - 1];
  else if (direction === 'down') pick = [...opts].reverse().find((o) => o.kg <= targetKg + 1e-9) ?? opts[0];
  else pick = opts.reduce((best, o) => (Math.abs(o.kg - targetKg) < Math.abs(best.kg - targetKg) ? o : best));
  if (!pick) return null;
  return { value: pick.value, unit, kg: pick.kg, index: pick.index, exact: Math.abs(pick.kg - targetKg) < 1e-9 };
}

/** Siguiente peso disponible por encima del actual (progresión) usando sólo la escala. */
export function nextInScale(currentKg: number, values: number[], unit: WeightUnit): ScaleSuggestion | null {
  const opts = values.map((v, index) => ({ value: v, kg: toKg(v, unit), index })).sort((a, b) => a.kg - b.kg);
  const n = opts.find((o) => o.kg > currentKg + 1e-9);
  return n ? { value: n.value, unit, kg: n.kg, index: n.index, exact: true } : null;
}

/** En máquinas de doble escala, obtiene el valor equivalente impreso en la otra escala por posición. */
export function dualScaleCounterpart(value: number, primary: number[], secondary: number[]): number | null {
  const i = primary.indexOf(value);
  return i >= 0 && i < secondary.length ? secondary[i]! : null;
}

/** 1RM estimado (Epley). Sólo aplicable con carga conocida y 1–12 repeticiones. */
export function epley1RM(loadKg: number, reps: number): number | null {
  if (!(loadKg > 0) || !(reps >= 1) || reps > 12) return null;
  return reps === 1 ? loadKg : loadKg * (1 + reps / 30);
}
