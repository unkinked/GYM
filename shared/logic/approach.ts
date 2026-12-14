/**
 * Series de aproximación (Release 1). Código puro compartido.
 *
 * Esquema por defecto 50 %×8, 70 %×4, 85 %×2 de la carga de trabajo: es una CONVENCIÓN PRÁCTICA,
 * coherente a grandes rasgos con el protocolo de calentamiento de la NSCA para tests de 1RM y con
 * Ribeiro et al. (2020, IJERPH 17:6882), no una prescripción con evidencia firme (Ribeiro et al. 2021
 * concluyen que la carga óptima de calentamiento sigue sin estar clara). Por eso es configurable.
 *
 * Garantías:
 * - Nunca propone una carga ≥ a la de trabajo ni superior al máximo disponible.
 * - Ajusta HACIA ABAJO a valores disponibles (escala de máquina, escala de mancuernas o discos).
 * - Pocas series: máximo prefs.maxSets, reducido si el músculo ya trabajó o la carga es baja.
 */
import { LB_TO_KG, type ApproachPreferences, type ApproachResult, type ApproachSet, type WeightUnit } from '../types.js';

export const APPROACH_RULES_VERSION = 1;

const NO_EXTERNAL_LOAD = new Set(['bodyweight', 'assisted', 'band', 'time_distance', 'unknown', 'machine_level']);

export interface ApproachInput {
  exerciseId: string;
  workingValue: number;
  unit: WeightUnit;
  loadType: string;
  /** Valores disponibles en la unidad indicada (escala de máquina o de mancuernas). */
  scale?: { values: number[]; unit: WeightUnit; source: 'machine_scale' | 'weight_scale' } | null;
  /** Barra (para barbell/smith) y discos disponibles por par. */
  bar?: { value: number; unit: WeightUnit } | null;
  plates?: Array<{ value: number; unit: WeightUnit }>;
  prefs: ApproachPreferences;
  muscleAlreadyWarm?: boolean;
  /** Día ligero: como máximo una aproximación. */
  lightDay?: boolean;
}

const kgOf = (v: number, u: WeightUnit) => (u === 'lb' ? v * LB_TO_KG : v);
const r2 = (n: number) => Math.round(n * 100) / 100;

function pickScheme(scheme: ApproachPreferences['scheme'], n: number) {
  const s = [...scheme].sort((a, b) => a.percent - b.percent);
  if (n <= 0) return [];
  if (n >= s.length) return s;
  if (n === 1) return [s[Math.floor(s.length / 2)]!];
  // n ≥ 2: la más alta siempre, el resto repartido desde abajo
  const out = s.slice(0, n - 1);
  out.push(s[s.length - 1]!);
  return out;
}

export function generateApproachSets(i: ApproachInput): ApproachResult {
  const res = (sets: ApproachSet[], reason: string, scaleSource: ApproachResult['scaleSource']): ApproachResult => ({ exerciseId: i.exerciseId, sets, reason, scaleSource });
  const workingKg = kgOf(i.workingValue, i.unit);
  if (NO_EXTERNAL_LOAD.has(i.loadType)) return res([], 'Ejercicio sin carga externa medible: no se proponen aproximaciones con peso.', 'rounded');
  if (!(workingKg > 0) || workingKg < i.prefs.minWorkingKg) return res([], `Carga de trabajo inferior a ${i.prefs.minWorkingKg} kg: no hacen falta aproximaciones.`, 'rounded');

  let n = Math.min(Math.max(0, Math.floor(i.prefs.maxSets)), i.prefs.scheme.length);
  const notes: string[] = [];
  if (i.prefs.experience === 'principiante') n = Math.min(n, 2);
  if (workingKg < 40) n = Math.min(n, 2);
  if (i.muscleAlreadyWarm && i.prefs.reduceIfMuscleWarm && n > 1) {
    n -= 1;
    notes.push('grupo muscular ya trabajado en la sesión');
  }
  if (i.lightDay) {
    n = Math.min(n, 1);
    notes.push('día ligero');
  }
  if (n === 0) return res([], 'Aproximaciones desactivadas en las preferencias.', 'rounded');

  // Valores disponibles en kg con su representación original
  type Opt = { value: number; unit: WeightUnit; kg: number; available: boolean };
  let options: Opt[] = [];
  let source: ApproachResult['scaleSource'] = 'rounded';
  let minKg = 0;
  if (i.scale && i.scale.values.length) {
    options = i.scale.values.map((v) => ({ value: v, unit: i.scale!.unit, kg: kgOf(v, i.scale!.unit), available: true }));
    source = i.scale.source;
  } else if ((i.loadType === 'barbell' || i.loadType === 'smith') && i.bar && i.plates && i.plates.length) {
    // Totales cargables: barra + pares del disco más pequeño (aproximación conservadora)
    const barKg = kgOf(i.bar.value, i.bar.unit);
    const smallest = [...i.plates].sort((a, b) => kgOf(a.value, a.unit) - kgOf(b.value, b.unit))[0]!;
    const stepKg = 2 * kgOf(smallest.value, smallest.unit);
    minKg = barKg;
    for (let k = 0; barKg + k * stepKg < workingKg - 1e-9 && k < 400; k++) {
      const kg = barKg + k * stepKg;
      options.push({ value: r2(i.unit === 'lb' ? kg / LB_TO_KG : kg), unit: i.unit, kg, available: true });
    }
    source = 'plates';
  }

  const step = i.unit === 'lb' ? 5 : 2.5;
  const sets: ApproachSet[] = [];
  const seen = new Set<number>();
  let idx = 0;
  for (const sch of pickScheme(i.prefs.scheme, n)) {
    const targetKg = Math.max(minKg, (workingKg * sch.percent) / 100);
    let pick: Opt | undefined;
    if (options.length) {
      pick = [...options].sort((a, b) => b.kg - a.kg).find((o) => o.kg <= targetKg + 1e-9 && o.kg < workingKg - 1e-9);
    } else {
      const v = Math.floor((i.unit === 'lb' ? targetKg / LB_TO_KG : targetKg) / step) * step;
      if (v > 0) pick = { value: v, unit: i.unit, kg: kgOf(v, i.unit), available: false };
    }
    if (!pick || !(pick.kg > 0) || pick.kg >= workingKg - 1e-9) continue;
    const key = Math.round(pick.kg * 1000);
    if (seen.has(key)) continue;
    seen.add(key);
    sets.push({ index: idx++, percentOfWorking: Math.round((pick.kg / workingKg) * 100), weightValue: pick.value, weightUnit: pick.unit, weightKg: r2(pick.kg), reps: sch.reps, available: pick.available });
  }
  const why = sets.length
    ? `${sets.length} aproximación(es) hacia ${r2(i.workingValue)} ${i.unit}${notes.length ? ` (${notes.join(', ')})` : ''}${source === 'rounded' ? '; sin escala registrada: valores redondeados hacia abajo, compruébalos en el equipo' : ''}.`
    : 'No hay cargas disponibles por debajo de la de trabajo para aproximar.';
  return res(sets, why, source);
}
