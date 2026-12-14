import { LB_TO_KG } from '@/types/api';
import type { LoadType, WeightEntryMode, WeightUnit, Laterality } from '@/types/api';

export function lbToKg(lb: number): number {
  return lb * LB_TO_KG;
}

export function kgToLb(kg: number): number {
  return kg / LB_TO_KG;
}

export function toKg(value: number, unit: WeightUnit): number {
  return unit === 'lb' ? lbToKg(value) : value;
}

export function fromKg(kg: number, unit: WeightUnit): number {
  return unit === 'lb' ? kgToLb(kg) : kg;
}

export function formatWeight(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals).replace(/\.?0+$/, '');
}

export function formatWeightWithUnit(
  value: number | null | undefined,
  unit: WeightUnit = 'kg',
  decimals = 2,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${formatWeight(value, decimals)} ${unit}`;
}

export interface PlateItem {
  value: number;
  unit: WeightUnit;
}

export interface BarbellCalculation {
  barKg: number;
  leftPlatesKg: number;
  rightPlatesKg: number;
  totalKg: number;
  totalLb: number;
  isSymmetric: boolean;
}

export function calculateBarbellLoad(
  bar: PlateItem | null,
  leftPlates: PlateItem[],
  rightPlates?: PlateItem[],
): BarbellCalculation {
  const barKg = bar ? toKg(bar.value, bar.unit) : 0;
  const leftKg = leftPlates.reduce((sum, p) => sum + toKg(p.value, p.unit), 0);
  const effectiveRight = rightPlates ?? leftPlates;
  const rightKg = effectiveRight.reduce((sum, p) => sum + toKg(p.value, p.unit), 0);
  const totalKg = barKg + leftKg + rightKg;
  return {
    barKg,
    leftPlatesKg: leftKg,
    rightPlatesKg: rightKg,
    totalKg,
    totalLb: kgToLb(totalKg),
    isSymmetric: Math.abs(leftKg - rightKg) < 0.001,
  };
}

export interface EffectiveLoadParams {
  loadType: LoadType;
  weightValue: number | null;
  weightUnit: WeightUnit;
  weightEntryMode: WeightEntryMode;
  laterality?: Laterality;
  bodyweightKg?: number | null;
  assistKg?: number | null;
  addedKg?: number | null;
}

/**
 * Calcula la carga efectiva en kg usada para volumen y progresión.
 * Devuelve null cuando el peso es desconocido (p. ej. nivel numérico de máquina sin calibrar).
 */
export function calculateEffectiveLoadKg(params: EffectiveLoadParams): number | null {
  const {
    loadType,
    weightValue,
    weightUnit,
    weightEntryMode,
    laterality = 'bilateral',
    bodyweightKg,
    assistKg,
    addedKg,
  } = params;

  if (loadType === 'machine_level' || loadType === 'unknown' || loadType === 'time_distance') {
    return null;
  }

  if (loadType === 'bodyweight') {
    return bodyweightKg ?? null;
  }

  if (loadType === 'bodyweight_plus') {
    const extra = addedKg ?? (weightValue !== null ? toKg(weightValue, weightUnit) : 0);
    if (bodyweightKg !== null && bodyweightKg !== undefined) {
      return bodyweightKg + extra;
    }
    return extra > 0 ? extra : null;
  }

  if (loadType === 'assisted') {
    const assist = assistKg ?? (weightValue !== null ? toKg(weightValue, weightUnit) : 0);
    if (bodyweightKg !== null && bodyweightKg !== undefined) {
      return Math.max(0, bodyweightKg - assist);
    }
    return null;
  }

  if (weightValue === null || Number.isNaN(weightValue)) {
    return null;
  }

  const baseKg = toKg(weightValue, weightUnit);

  if (loadType === 'dumbbell' && weightEntryMode === 'per_hand' && laterality === 'bilateral') {
    return baseKg * 2;
  }

  if (weightEntryMode === 'per_side' && laterality === 'bilateral') {
    return baseKg * 2;
  }

  return baseKg;
}

/**
 * Fórmula de Epley para 1RM estimado.
 * Solo fiable en rangos de 1 a 15 repeticiones.
 */
export function estimate1RM(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  if (reps === 1) return weightKg;
  const cappedReps = Math.min(reps, 20);
  return weightKg * (1 + cappedReps / 30);
}

/**
 * Sugiere un valor real disponible en una escala configurada (nunca inventa valores intermedios).
 */
export function suggestScaleWeight(
  targetKg: number,
  values: number[],
  unit: WeightUnit,
  direction: 'nearest' | 'up' | 'down' = 'nearest',
): { value: number; unit: WeightUnit; kg: number } | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const candidates = sorted.map((v) => ({ value: v, unit, kg: toKg(v, unit) }));

  if (direction === 'up') {
    return candidates.find((c) => c.kg >= targetKg - 0.01) ?? candidates[candidates.length - 1];
  }
  if (direction === 'down') {
    const below = candidates.filter((c) => c.kg <= targetKg + 0.01);
    return below.length ? below[below.length - 1] : candidates[0];
  }

  return candidates.reduce((best, curr) =>
    Math.abs(curr.kg - targetKg) < Math.abs(best.kg - targetKg) ? curr : best,
  );
}
