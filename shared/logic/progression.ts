/**
 * Motor de progresión local y explicable (doble progresión). Código puro compartido backend/frontend.
 * Nunca aplica cambios: devuelve una sugerencia que el usuario acepta o rechaza (progression-decisions).
 *
 * Reglas (RULES_VERSION 1), en orden:
 *  1. Desactivado en preferencias → NO_RECOMMENDATION.
 *  2. Carga no medible (banda, tiempo, desconocida, niveles sin escala) → NO_RECOMMENDATION.
 *  3. Sin sesiones EQUIVALENTES (mismo ejercicio + misma máquina + misma clase de intensidad) → INSUFFICIENT_DATA.
 *  4. Molestias declaradas en la última sesión equivalente → NO_RECOMMENDATION (sin diagnóstico).
 *  5. Sin series efectivas verificadas o sin rango objetivo → INSUFFICIENT_DATA.
 *  6. Intento fallido con la carga actual → MAINTAIN_WEIGHT.
 *  7. N sesiones equivalentes seguidas por debajo del mínimo → REVIEW_LOAD (opción: valor inferior disponible).
 *  8. Todas las series objetivo en el máximo del rango + esfuerzo compatible + sin fatiga alta →
 *     siguiente valor DISPONIBLE (INCREASE_WEIGHT). Sin escala → INCREASE_WEIGHT sin peso concreto.
 *     Máximo de la escala alcanzado → INCREASE_REPS. Definición con prioridad de mantenimiento →
 *     MAINTAIN_WEIGHT con la subida como opción. Modo conservador → requiere 2 sesiones en el máximo.
 *  9. Todas las series ≥ mínimo → INCREASE_REPS. 10. Resto → MAINTAIN_WEIGHT.
 */
import { LB_TO_KG, type PhaseType, type ProgressionOutcome, type ProgressionPreferences, type ProgressionSuggestion, type SetType, type VerificationStatus, type WarmupKind, type WeightUnit } from '../types.js';

export const PROGRESSION_RULES_VERSION = 1;

export interface ProgressionSet {
  /** Opcional: identificador de la serie; si llega dos veces (p. ej. sincronización repetida) se cuenta una vez. */
  id?: string | null;
  setType: SetType;
  warmupKind?: WarmupKind | null;
  weightValue: number | null;
  weightUnit: WeightUnit | null;
  weightKg: number | null;
  reps: number | null;
  rir: number | null;
  rpe: number | null;
  completed: boolean;
  verificationStatus: VerificationStatus;
  /**
   * Origen del RIR/RPE (RC6). 'prefilled' = copiado de una serie anterior y no confirmado: NO cuenta como
   * esfuerzo observado. Ausente = introducido por el usuario (compatibilidad con datos anteriores).
   */
  effortSource?: 'user' | 'prefilled' | 'imported' | null;
}
export interface ProgressionSession {
  workoutId: string;
  startedAt: string;
  machineId: string | null;
  intensityClass: 'normal' | 'light';
  discomfort: boolean;
  fatigue: number | null;
  sets: ProgressionSet[];
}
export interface ProgressionInput {
  exerciseId: string;
  routineExerciseId: string | null;
  machineId: string | null;
  intensityClass: 'normal' | 'light';
  loadType: string;
  target: { sets: number | null; repsMin: number | null; repsMax: number | null; rirTarget: number | null };
  /** Historial del ejercicio (cualquier máquina/intensidad), en cualquier orden. */
  history: ProgressionSession[];
  /** Valores disponibles para este ejercicio/máquina (o null si no hay escala registrada). */
  scale: { values: number[]; unit: WeightUnit } | null;
  phaseType: PhaseType | null;
  /** Fatiga declarada hoy (registro de recuperación), 1–10. */
  currentFatigue: number | null;
  prefs: ProgressionPreferences;
}

const UNMEASURABLE = new Set(['band', 'time_distance', 'unknown']);
const kg = (v: number, u: WeightUnit) => (u === 'lb' ? v * LB_TO_KG : v);
const r2 = (n: number) => Math.round(n * 100) / 100;
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

function workingSets(s: ProgressionSession): ProgressionSet[] {
  return s.sets.filter((x) => x.completed && (x.setType === 'normal' || x.setType === 'failure') && (x.reps ?? 0) > 0 && x.verificationStatus === 'verified');
}
/** Carga de trabajo de la sesión = la mayor carga usada en series efectivas. */
function topLoad(sets: ProgressionSet[]): { kg: number | null; value: number | null; unit: WeightUnit | null; sets: ProgressionSet[] } {
  const withLoad = sets.filter((s) => s.weightKg != null);
  if (!withLoad.length) return { kg: null, value: null, unit: null, sets };
  const max = Math.max(...withLoad.map((s) => s.weightKg!));
  const at = withLoad.filter((s) => near(s.weightKg!, max));
  return { kg: max, value: at[0]!.weightValue, unit: at[0]!.weightUnit, sets: at };
}

export function suggestProgression(i: ProgressionInput): ProgressionSuggestion {
  const reasons: string[] = [];
  const base = {
    exerciseId: i.exerciseId, routineExerciseId: i.routineExerciseId, machineId: i.machineId, target: i.target,
    intensityClass: i.intensityClass, requiresAcceptance: true as const, rulesVersion: PROGRESSION_RULES_VERSION,
  };
  const out = (outcome: ProgressionOutcome, extra: Partial<ProgressionSuggestion> = {}): ProgressionSuggestion => ({
    ...base, outcome, reasons, current: null, suggested: null, option: null, basedOnWorkoutIds: [], ...extra,
  });

  if (!i.prefs.enabled) return (reasons.push('La progresión automática está desactivada en tus preferencias.'), out('NO_RECOMMENDATION'));
  if (UNMEASURABLE.has(i.loadType) || (i.loadType === 'machine_level' && !i.scale)) {
    reasons.push('La resistencia de este ejercicio no es medible con los datos registrados.');
    return out('NO_RECOMMENDATION');
  }
  const sorted = [...i.history].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const equivalent = sorted.filter((s) => s.machineId === i.machineId && s.intensityClass === i.intensityClass && workingSets(s).length > 0);
  if (!equivalent.length) {
    const otherMachine = sorted.filter((s) => s.machineId !== i.machineId).length;
    const otherIntensity = sorted.filter((s) => s.machineId === i.machineId && s.intensityClass !== i.intensityClass).length;
    reasons.push('No hay sesiones equivalentes con series efectivas verificadas.');
    if (otherMachine) reasons.push(`${otherMachine} sesión(es) con otra máquina no se comparan: las máquinas distintas no se consideran equivalentes.`);
    if (otherIntensity) reasons.push(`${otherIntensity} sesión(es) de distinta intensidad (ligera/normal) no se comparan.`);
    return out('INSUFFICIENT_DATA');
  }
  const last = equivalent[0]!;
  const basedOn = [last.workoutId];
  if (last.discomfort) {
    reasons.push('Registraste molestias en la última sesión equivalente: no se sugiere progresión. Si persisten, consulta a un profesional de la salud.');
    return out('NO_RECOMMENDATION', { basedOnWorkoutIds: basedOn });
  }
  const top = topLoad(workingSets(last));
  const current = { weightValue: top.value, weightUnit: top.unit, weightKg: top.kg == null ? null : r2(top.kg), repsBySet: top.sets.map((s) => s.reps ?? 0) };
  const { repsMin, repsMax } = i.target;
  if (repsMin == null || repsMax == null) {
    reasons.push('El ejercicio no tiene un rango de repeticiones objetivo.');
    return out('INSUFFICIENT_DATA', { current, basedOnWorkoutIds: basedOn });
  }
  const bodyweightOnly = top.kg == null || i.loadType === 'bodyweight';
  const targetSets = i.target.sets ?? top.sets.length;
  const evaluated = top.sets.slice(0, Math.max(1, targetSets));

  // 6. Intento fallido con la carga actual
  const failed = last.sets.some((s) => s.setType === 'failed_attempt' && (top.kg == null || (s.weightKg != null && s.weightKg >= top.kg - 0.01)));
  if (failed) {
    reasons.push('Hubo intentos fallidos con esta carga en la última sesión equivalente: mantén la carga.');
    return out('MAINTAIN_WEIGHT', { current, basedOnWorkoutIds: basedOn, suggested: top.value != null ? { weightValue: top.value, weightUnit: top.unit, weightKg: current.weightKg, repsTarget: repsMin } : null });
  }

  // 7. Sesiones seguidas por debajo del mínimo con la misma carga
  let below = 0;
  for (const s of equivalent) {
    const t = topLoad(workingSets(s));
    if (top.kg != null && (t.kg == null || !near(t.kg, top.kg))) break;
    if (t.sets.some((x) => (x.reps ?? 0) < repsMin)) {
      below++;
      basedOn.includes(s.workoutId) || basedOn.push(s.workoutId);
    } else break;
  }
  if (below >= i.prefs.reviewAfterSessionsBelowMin) {
    reasons.push(`${below} sesiones equivalentes seguidas con series por debajo de ${repsMin} repeticiones con la misma carga.`);
    let option: ProgressionSuggestion['option'] = null;
    if (i.scale && top.kg != null) {
      const lower = i.scale.values.map((v) => ({ v, k: kg(v, i.scale!.unit) })).filter((o) => o.k < top.kg! - 0.01).sort((a, b) => b.k - a.k)[0];
      if (lower) {
        option = { outcome: 'REVIEW_LOAD', weightValue: lower.v, weightUnit: i.scale.unit, weightKg: r2(lower.k) };
        reasons.push(`Opción: probar ${lower.v} ${i.scale.unit}, el valor disponible inmediatamente inferior.`);
      }
    }
    return out('REVIEW_LOAD', { current, basedOnWorkoutIds: basedOn, option });
  }

  const allTop = top.sets.length >= targetSets && evaluated.every((s) => (s.reps ?? 0) >= repsMax);
  const allMin = evaluated.every((s) => (s.reps ?? 0) >= repsMin);

  // Esfuerzo
  const rirKnown = evaluated.filter((s) => s.rir != null);
  const rpeKnown = evaluated.filter((s) => s.rpe != null);
  let effortOk = true;
  if (rirKnown.length) effortOk = rirKnown.every((s) => s.rir! >= i.prefs.minRirForIncrease);
  else if (rpeKnown.length) effortOk = rpeKnown.every((s) => s.rpe! <= i.prefs.maxRpeForIncrease);
  const fatigue = Math.max(last.fatigue ?? 0, i.currentFatigue ?? 0);
  const fatigueBlock = fatigue >= i.prefs.fatigueBlockThreshold;

  if (allTop) {
    reasons.push(`Completaste ${evaluated.length} serie(s) en el máximo del rango (${repsMax} reps) con ${current.weightValue ?? 'peso corporal'} ${current.weightUnit ?? ''}`.trim() + '.');
    if (!rirKnown.length && !rpeKnown.length) reasons.push('Sin RIR/RPE registrado: la sugerencia tiene menos confianza.');
    if (!effortOk) {
      reasons.push(`El esfuerzo registrado (RIR < ${i.prefs.minRirForIncrease} o RPE > ${i.prefs.maxRpeForIncrease}) indica que estás cerca del límite: mantén la carga.`);
      return out('MAINTAIN_WEIGHT', { current, basedOnWorkoutIds: basedOn });
    }
    if (fatigueBlock) {
      reasons.push(`Fatiga declarada ${fatigue}/10 (umbral ${i.prefs.fatigueBlockThreshold}): no se sugiere subir hoy.`);
      return out('MAINTAIN_WEIGHT', { current, basedOnWorkoutIds: basedOn });
    }
    if (bodyweightOnly) {
      reasons.push('Ejercicio con peso corporal: progresa en repeticiones o añade lastre si lo decides.');
      return out('INCREASE_REPS', { current, basedOnWorkoutIds: basedOn, suggested: { weightValue: null, weightUnit: null, weightKg: null, repsTarget: repsMax + 1 } });
    }
    if (i.prefs.bulkPriority === 'conservative' && i.phaseType !== 'definicion') {
      const prev = equivalent[1];
      const prevTop = prev ? topLoad(workingSets(prev)) : null;
      const confirmed = prevTop && prevTop.kg != null && near(prevTop.kg, top.kg!) && prevTop.sets.length >= targetSets && prevTop.sets.slice(0, targetSets).every((s) => (s.reps ?? 0) >= repsMax);
      if (!confirmed) {
        reasons.push('Modo conservador: confirma el máximo del rango en una segunda sesión antes de subir.');
        return out('MAINTAIN_WEIGHT', { current, basedOnWorkoutIds: basedOn });
      }
      basedOn.push(prev!.workoutId);
    }
    let next: { weightValue: number; weightUnit: WeightUnit; weightKg: number } | null = null;
    if (i.scale) {
      const n = i.scale.values.map((v) => ({ v, k: kg(v, i.scale!.unit) })).filter((o) => o.k > top.kg! + 0.01).sort((a, b) => a.k - b.k)[0];
      if (!n) {
        reasons.push('Ya usas el valor más alto disponible: progresa en repeticiones.');
        return out('INCREASE_REPS', { current, basedOnWorkoutIds: basedOn, suggested: { weightValue: top.value, weightUnit: top.unit, weightKg: current.weightKg, repsTarget: repsMax + 1 } });
      }
      next = { weightValue: n.v, weightUnit: i.scale.unit, weightKg: r2(n.k) };
    } else {
      reasons.push('No hay escala registrada para este equipo: elige el siguiente incremento disponible en el gimnasio.');
    }
    const suggestedIncrease = { weightValue: next?.weightValue ?? null, weightUnit: next?.weightUnit ?? null, weightKg: next?.weightKg ?? null, repsTarget: repsMin };
    if (i.phaseType === 'definicion' && i.prefs.cutPriority === 'maintain_performance') {
      reasons.push('Etapa de definición con prioridad de mantener rendimiento: se sugiere mantener; subir queda como opción.');
      return out('MAINTAIN_WEIGHT', {
        current, basedOnWorkoutIds: basedOn,
        suggested: { weightValue: top.value, weightUnit: top.unit, weightKg: current.weightKg, repsTarget: repsMax },
        option: { outcome: 'INCREASE_WEIGHT', weightValue: suggestedIncrease.weightValue, weightUnit: suggestedIncrease.weightUnit, weightKg: suggestedIncrease.weightKg },
      });
    }
    if (next) reasons.push(`Siguiente valor disponible: ${next.weightValue} ${next.weightUnit}; vuelve a ${repsMin} reps y progresa en repeticiones.`);
    return out('INCREASE_WEIGHT', { current, basedOnWorkoutIds: basedOn, suggested: suggestedIncrease });
  }
  if (allMin) {
    const minReps = Math.min(...evaluated.map((s) => s.reps ?? 0));
    reasons.push(`Todas las series están dentro del rango (${repsMin}–${repsMax}); busca +1 repetición en las series por debajo de ${repsMax}.`);
    return out('INCREASE_REPS', { current, basedOnWorkoutIds: basedOn, suggested: { weightValue: top.value, weightUnit: top.unit, weightKg: current.weightKg, repsTarget: Math.min(repsMax, minReps + 1) } });
  }
  reasons.push(`Alguna serie quedó por debajo de ${repsMin} repeticiones: mantén la carga.`);
  return out('MAINTAIN_WEIGHT', { current, basedOnWorkoutIds: basedOn, suggested: top.value != null ? { weightValue: top.value, weightUnit: top.unit, weightKg: current.weightKg, repsTarget: repsMin } : null });
}

// =====================================================================================================
// RC6 · TRUE Coach: próxima serie y próxima sesión equivalente (COACH_RULES_VERSION 2)
// =====================================================================================================
/**
 * Funciones puras que AÑADEN prudencia sobre suggestProgression (v1) sin cambiar su comportamiento:
 *  - Nunca se aplican solas (`requiresAcceptance: true`, `autoApply: false`).
 *  - Separan el esfuerzo OBSERVADO (RIR/RPE registrado en series hechas) del OBJETIVO (rirTarget de la rutina).
 *  - Sin RIR/RPE fiable en todas las series evaluadas NO se sugiere subir carga (queda como opción).
 *  - La carga reciente por músculo es CONTEXTO opcional, estimado, separado de la fatiga declarada:
 *    nunca se usa como medición física ni como motivo de subida; sólo puede añadir prudencia/incertidumbre.
 *  - Equivalencia = mismo ejercicio + misma máquina + misma clase de intensidad (día ligero aparte).
 *  - Los valores sugeridos usan la escala real disponible y su unidad original (kg o lb); la comparación
 *    interna se hace en kg para no confundir unidades.
 *  - Cada decisión lleva `codes` (CoachCode) estables: son lo único que puede salir hacia un proveedor de IA.
 *
 * Ejemplo (próxima sesión):
 *   planNextSession({ ...progressionInput, recentLoad: [{ slug: 'pecho', hours: 30, sets: 8, level: 'Alta' }], primaryMuscleSlug: 'pecho' })
 *   → { outcome: 'MAINTAIN_WEIGHT', option: { outcome: 'INCREASE_WEIGHT', weightValue: 25, weightUnit: 'kg', … },
 *       codes: ['TOP_OF_RANGE', 'NO_RELIABLE_EFFORT', 'RECENT_LOAD_HIGH'], uncertainty: 'high', … }
 * Ejemplo (próxima serie, durante el entrenamiento):
 *   suggestNextSet({ …, todaySets: [{ setType: 'normal', weightValue: 50, weightUnit: 'lb', reps: 7, … }], target: { repsMin: 8, repsMax: 12 } })
 *   → { action: 'REPEAT', suggested: { weightValue: 50, weightUnit: 'lb', repsTarget: 8 }, codes: ['BELOW_MIN'], … }
 */
export const COACH_RULES_VERSION = 2;

/** Códigos estables de regla. Añadir nuevos es compatible; nunca cambiar el significado de uno existente. */
export const COACH_CODES = [
  'DISABLED', 'UNMEASURABLE_LOAD', 'NO_EQUIVALENT_SESSIONS', 'NO_TARGET_RANGE', 'DISCOMFORT_REPORTED',
  'FAILED_ATTEMPT', 'BELOW_MIN_REPEATED', 'BELOW_MIN', 'WITHIN_RANGE', 'TOP_OF_RANGE', 'ABOVE_RANGE',
  'NO_RELIABLE_EFFORT', 'EFFORT_NEAR_LIMIT', 'EFFORT_ABOVE_TARGET', 'HIGH_DECLARED_FATIGUE',
  'RECENT_LOAD_HIGH', 'RECENT_LOAD_CONTEXT', 'LIGHT_DAY', 'CUT_MAINTAIN', 'CONSERVATIVE_CONFIRM',
  'SCALE_MAX', 'NO_SCALE', 'LOAD_JUMP_LARGE', 'BODYWEIGHT', 'DUPLICATES_IGNORED', 'MIXED_UNITS',
  'NO_SETS_TODAY', 'TARGET_SETS_DONE', 'SINGLE_SESSION',
] as const;
export type CoachCode = (typeof COACH_CODES)[number];
export type CoachUncertainty = 'low' | 'medium' | 'high';

/** Forma de `recentLoad()` en frontend/src/services/recentTraining.ts (indicador descriptivo, no fisiológico). */
export interface RecentMuscleLoad {
  slug: string;
  hours: number;
  sets: number;
  score?: number;
  level: 'Baja' | 'Media' | 'Alta';
}

export interface ObservedEffort {
  /** Menor RIR observado en las series evaluadas (el más cercano al fallo); null si no hay. */
  rir: number | null;
  /** Mayor RPE observado; null si no hay. */
  rpe: number | null;
  source: 'rir' | 'rpe' | 'none';
  setsEvaluated: number;
  setsWithEffort: number;
  /** true sólo si TODAS las series evaluadas tienen RIR o RPE introducido por el usuario. */
  reliable: boolean;
}

export interface CoachLoad { weightValue: number | null; weightUnit: WeightUnit | null; weightKg: number | null; repsTarget: number | null }

export interface CoachSessionInput extends ProgressionInput {
  /** Contexto opcional de carga reciente (estimada). Ausente o null = sin contexto. */
  recentLoad?: RecentMuscleLoad[] | null;
  /** Slug del músculo principal del ejercicio, para cruzarlo con recentLoad. */
  primaryMuscleSlug?: string | null;
  /** Salto máximo entre la carga actual y la siguiente sin tratarlo como «salto grande» (% en kg). Por defecto 10. */
  maxJumpPercent?: number;
}

export interface CoachSessionPlan {
  kind: 'next_session';
  rulesVersion: typeof COACH_RULES_VERSION;
  exerciseId: string;
  routineExerciseId: string | null;
  machineId: string | null;
  intensityClass: 'normal' | 'light';
  outcome: ProgressionOutcome;
  current: ProgressionSuggestion['current'];
  suggested: CoachLoad | null;
  option: ProgressionSuggestion['option'];
  codes: CoachCode[];
  reasons: string[];
  uncertainty: CoachUncertainty;
  uncertaintyReasons: string[];
  effort: { observed: ObservedEffort; target: { rir: number | null } };
  context: {
    /** Fatiga DECLARADA por el usuario (registro de recuperación). null = no registrada (no 0). */
    declaredFatigue: number | null;
    /** Carga reciente ESTIMADA del músculo principal. null = sin dato. */
    recentLoad: RecentMuscleLoad | null;
  };
  basedOnWorkoutIds: string[];
  /** Resultado v1 sin modificar, para trazabilidad. */
  base: ProgressionSuggestion;
  requiresAcceptance: true;
  autoApply: false;
}

const isWorking = (x: ProgressionSet) => x.completed && (x.setType === 'normal' || x.setType === 'failure') && (x.reps ?? 0) > 0 && x.verificationStatus === 'verified';
const effortCounts = (x: ProgressionSet) => x.effortSource !== 'prefilled' && (x.rir != null || x.rpe != null);

export function observedEffort(sets: ProgressionSet[]): ObservedEffort {
  const ev = sets.filter(isWorking);
  const withEffort = ev.filter(effortCounts);
  const rirs = withEffort.filter((x) => x.rir != null).map((x) => x.rir!);
  const rpes = withEffort.filter((x) => x.rpe != null).map((x) => x.rpe!);
  return {
    rir: rirs.length ? Math.min(...rirs) : null,
    rpe: rpes.length ? Math.max(...rpes) : null,
    source: rirs.length ? 'rir' : rpes.length ? 'rpe' : 'none',
    setsEvaluated: ev.length,
    setsWithEffort: withEffort.length,
    reliable: ev.length > 0 && withEffort.length === ev.length,
  };
}

/** Quita sesiones repetidas (mismo workoutId) y series repetidas (mismo id). */
export function dedupeHistory(history: ProgressionSession[]): { history: ProgressionSession[]; removed: number } {
  const seen = new Set<string>();
  let removed = 0;
  const out: ProgressionSession[] = [];
  for (const h of history) {
    if (seen.has(h.workoutId)) { removed++; continue; }
    seen.add(h.workoutId);
    const d = dedupeSets(h.sets);
    removed += d.removed;
    out.push({ ...h, sets: d.sets });
  }
  return { history: out, removed };
}
export function dedupeSets(sets: ProgressionSet[]): { sets: ProgressionSet[]; removed: number } {
  const ids = new Set<string>();
  const out: ProgressionSet[] = [];
  for (const x of sets) {
    if (x.id) { if (ids.has(x.id)) continue; ids.add(x.id); }
    out.push(x);
  }
  return { sets: out, removed: sets.length - out.length };
}

function scaleNeighbour(scale: ProgressionInput['scale'], fromKg: number, dir: 'up' | 'down'): { weightValue: number; weightUnit: WeightUnit; weightKg: number } | null {
  if (!scale) return null;
  const opts = scale.values.map((v) => ({ v, k: kg(v, scale.unit) }));
  const pick = dir === 'up'
    ? opts.filter((o) => o.k > fromKg + 0.01).sort((a, b) => a.k - b.k)[0]
    : opts.filter((o) => o.k < fromKg - 0.01).sort((a, b) => b.k - a.k)[0];
  return pick ? { weightValue: pick.v, weightUnit: scale.unit, weightKg: r2(pick.k) } : null;
}
/** Tolerancia (puntos %) para el redondeo kg↔lb: 100→110 lb es un +10 % exacto, no un salto grande. */
const JUMP_TOLERANCE = 0.1;
const jumpPercent = (fromKg: number | null, toKg: number | null) => (fromKg && toKg && fromKg > 0 ? r2(((toKg - fromKg) / fromKg) * 100) : null);
const uniq = <T,>(a: T[]) => [...new Set(a)];
function levelOf(codes: CoachCode[], extra: CoachUncertainty = 'low'): CoachUncertainty {
  const high: CoachCode[] = ['NO_RELIABLE_EFFORT', 'FAILED_ATTEMPT', 'DISCOMFORT_REPORTED', 'NO_EQUIVALENT_SESSIONS', 'LOAD_JUMP_LARGE', 'NO_TARGET_RANGE'];
  const med: CoachCode[] = ['SINGLE_SESSION', 'RECENT_LOAD_HIGH', 'HIGH_DECLARED_FATIGUE', 'NO_SCALE', 'MIXED_UNITS', 'DUPLICATES_IGNORED', 'BELOW_MIN'];
  if (extra === 'high' || codes.some((c) => high.includes(c))) return 'high';
  if (extra === 'medium' || codes.some((c) => med.includes(c))) return 'medium';
  return 'low';
}

const V1_CODES: Array<[RegExp, CoachCode]> = [
  [/desactivada/, 'DISABLED'], [/no es medible/, 'UNMEASURABLE_LOAD'], [/No hay sesiones equivalentes/, 'NO_EQUIVALENT_SESSIONS'],
  [/molestias/, 'DISCOMFORT_REPORTED'], [/rango de repeticiones objetivo/, 'NO_TARGET_RANGE'], [/intentos fallidos/, 'FAILED_ATTEMPT'],
  [/sesiones equivalentes seguidas/, 'BELOW_MIN_REPEATED'], [/máximo del rango/, 'TOP_OF_RANGE'], [/dentro del rango/, 'WITHIN_RANGE'],
  [/por debajo de \d+ repeticiones: mantén/, 'BELOW_MIN'], [/cerca del límite/, 'EFFORT_NEAR_LIMIT'], [/Fatiga declarada/, 'HIGH_DECLARED_FATIGUE'],
  [/peso corporal/, 'BODYWEIGHT'], [/Modo conservador/, 'CONSERVATIVE_CONFIRM'], [/valor más alto disponible/, 'SCALE_MAX'],
  [/No hay escala registrada/, 'NO_SCALE'], [/definición/, 'CUT_MAINTAIN'],
];

/**
 * Inicio de la próxima sesión equivalente. Aplica suggestProgression (v1) sobre el historial sin duplicados y
 * añade las salvaguardas RC6. Nunca devuelve una subida de carga sin esfuerzo observado fiable.
 */
export function planNextSession(i: CoachSessionInput): CoachSessionPlan {
  const d = dedupeHistory(i.history);
  const base = suggestProgression({ ...i, history: d.history });
  const codes: CoachCode[] = [];
  for (const r of base.reasons) for (const [re, c] of V1_CODES) if (re.test(r)) codes.push(c);
  const reasons = [...base.reasons];
  const uncertaintyReasons: string[] = [];
  let outcome = base.outcome;
  let suggested: CoachLoad | null = base.suggested;
  let option = base.option;

  if (d.removed) {
    codes.push('DUPLICATES_IGNORED');
    reasons.push(`Se ignoraron ${d.removed} registro(s) duplicado(s) del historial.`);
  }
  if (i.intensityClass === 'light') codes.push('LIGHT_DAY');

  const sorted = [...d.history].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const equivalent = sorted.filter((s) => s.machineId === i.machineId && s.intensityClass === i.intensityClass && s.sets.some(isWorking));
  const last = equivalent[0];
  const effort = observedEffort(last ? last.sets : []);
  if (equivalent.length === 1) {
    codes.push('SINGLE_SESSION');
    uncertaintyReasons.push('Sólo hay una sesión equivalente para comparar.');
  }
  if (last) {
    const units = uniq(last.sets.filter(isWorking).map((x) => x.weightUnit).filter(Boolean));
    if (units.length > 1 || (i.scale && units[0] && units[0] !== i.scale.unit)) {
      codes.push('MIXED_UNITS');
      uncertaintyReasons.push(`La sesión anterior usa ${units.join('/')} y la escala está en ${i.scale?.unit ?? units[0]}: se compara en kg y se sugiere en la unidad de la escala.`);
    }
  }

  // Salvaguarda 1: sin esfuerzo observado fiable no se sube carga.
  if (base.outcome === 'INCREASE_WEIGHT' && !effort.reliable) {
    codes.push('NO_RELIABLE_EFFORT');
    reasons.push(effort.setsWithEffort
      ? `Sólo ${effort.setsWithEffort} de ${effort.setsEvaluated} series tienen RIR/RPE registrado: no se sugiere subir. Registra el RIR real de cada serie.`
      : 'Sin RIR/RPE registrado en las series: no se sugiere subir carga. Registra el RIR real (no precargado) para poder sugerirlo.');
    option = { outcome: 'INCREASE_WEIGHT', weightValue: base.suggested?.weightValue ?? null, weightUnit: base.suggested?.weightUnit ?? null, weightKg: base.suggested?.weightKg ?? null };
    outcome = 'MAINTAIN_WEIGHT';
    suggested = base.current ? { weightValue: base.current.weightValue, weightUnit: base.current.weightUnit, weightKg: base.current.weightKg, repsTarget: i.target.repsMax } : null;
  }
  // Salvaguarda 2: salto de carga grande respecto a la actual.
  const maxJump = i.maxJumpPercent ?? 10;
  const jumpTarget = outcome === 'INCREASE_WEIGHT' ? suggested : option?.outcome === 'INCREASE_WEIGHT' ? option : null;
  const jump = jumpPercent(base.current?.weightKg ?? null, jumpTarget?.weightKg ?? null);
  if (jump != null && jump > maxJump + JUMP_TOLERANCE) {
    codes.push('LOAD_JUMP_LARGE');
    reasons.push(`El siguiente valor disponible supone +${jump}% (límite ${maxJump}%): progresa antes en repeticiones o confirma el salto tú.`);
    if (outcome === 'INCREASE_WEIGHT') {
      option = { outcome: 'INCREASE_WEIGHT', weightValue: suggested!.weightValue, weightUnit: suggested!.weightUnit, weightKg: suggested!.weightKg };
      outcome = 'INCREASE_REPS';
      suggested = base.current ? { weightValue: base.current.weightValue, weightUnit: base.current.weightUnit, weightKg: base.current.weightKg, repsTarget: (i.target.repsMax ?? 0) + 1 } : null;
    }
  }
  // Contexto: carga reciente estimada (nunca motivo de subida, nunca medición física).
  const recent = i.primaryMuscleSlug && i.recentLoad ? i.recentLoad.find((r) => r.slug === i.primaryMuscleSlug) ?? null : null;
  if (recent) {
    if (recent.level === 'Alta') {
      codes.push('RECENT_LOAD_HIGH');
      const msg = `Carga reciente estimada alta en este músculo (${recent.sets} series en ${Math.round(recent.hours)} h). Es un indicador aproximado, no una medición de recuperación.`;
      (outcome === 'INCREASE_WEIGHT' ? reasons : uncertaintyReasons).push(outcome === 'INCREASE_WEIGHT' ? `${msg} Decide tú si subir hoy.` : msg);
    } else codes.push('RECENT_LOAD_CONTEXT');
  }
  if (!effort.reliable && outcome !== 'NO_RECOMMENDATION' && outcome !== 'INSUFFICIENT_DATA' && !codes.includes('NO_RELIABLE_EFFORT')) {
    uncertaintyReasons.push('El esfuerzo (RIR/RPE) no está registrado en todas las series.');
  }
  const uncertainty = levelOf(codes, !effort.reliable ? 'medium' : 'low');
  if (codes.includes('NO_RELIABLE_EFFORT')) uncertaintyReasons.unshift('Sin esfuerzo observado fiable.');

  return {
    kind: 'next_session', rulesVersion: COACH_RULES_VERSION,
    exerciseId: i.exerciseId, routineExerciseId: i.routineExerciseId, machineId: i.machineId, intensityClass: i.intensityClass,
    outcome, current: base.current, suggested, option, codes: uniq(codes), reasons, uncertainty, uncertaintyReasons,
    effort: { observed: effort, target: { rir: i.target.rirTarget } },
    context: { declaredFatigue: i.currentFatigue ?? null, recentLoad: recent },
    basedOnWorkoutIds: base.basedOnWorkoutIds, base, requiresAcceptance: true, autoApply: false,
  };
}

// ------------------------------------------------------------------ Próxima serie (durante la sesión)
export type NextSetAction = 'REPEAT' | 'REDUCE_LOAD' | 'TARGET_REACHED' | 'NO_RECOMMENDATION';

export interface NextSetInput {
  exerciseId: string;
  machineId: string | null;
  intensityClass: 'normal' | 'light';
  loadType: string;
  target: ProgressionInput['target'];
  /** Series ya registradas HOY en este ejercicio, en orden. */
  todaySets: ProgressionSet[];
  /** Carga prevista para hoy (p. ej. un plan de sesión aceptado). Sólo se usa si aún no hay series efectivas. */
  plannedLoad?: { weightValue: number; weightUnit: WeightUnit } | null;
  scale: ProgressionInput['scale'];
  /** Molestias declaradas durante ESTE ejercicio. */
  discomfortNow?: boolean;
  currentFatigue: number | null;
  prefs: ProgressionPreferences;
  maxJumpPercent?: number;
}

export interface NextSetSuggestion {
  kind: 'next_set';
  rulesVersion: typeof COACH_RULES_VERSION;
  exerciseId: string;
  machineId: string | null;
  /** Número (1…) de la serie efectiva que se sugiere. */
  setNumber: number;
  action: NextSetAction;
  suggested: CoachLoad | null;
  option: { outcome: ProgressionOutcome; weightValue: number | null; weightUnit: WeightUnit | null; weightKg: number | null } | null;
  codes: CoachCode[];
  reasons: string[];
  uncertainty: CoachUncertainty;
  effort: { observedLastSet: { rir: number | null; rpe: number | null; reliable: boolean }; target: { rir: number | null } };
  requiresAcceptance: true;
  autoApply: false;
}

/**
 * Próxima serie dentro del entrenamiento en curso. Mantiene la carga salvo intento fallido o repeticiones
 * por debajo del mínimo (sugiere el valor disponible inferior). Una subida dentro de la sesión sólo aparece
 * como OPCIÓN y sólo con RIR fiable claramente por encima del objetivo.
 */
export function suggestNextSet(i: NextSetInput): NextSetSuggestion {
  const codes: CoachCode[] = [];
  const reasons: string[] = [];
  const { sets: today, removed } = dedupeSets(i.todaySets);
  if (removed) { codes.push('DUPLICATES_IGNORED'); reasons.push(`Se ignoraron ${removed} serie(s) duplicada(s).`); }
  const working = today.filter(isWorking);
  const lastSet = [...today].reverse().find((x) => x.completed || x.setType === 'failed_attempt') ?? null;
  const lastEff = lastSet && effortCounts(lastSet) ? { rir: lastSet.rir, rpe: lastSet.rpe, reliable: true } : { rir: lastSet?.rir ?? null, rpe: lastSet?.rpe ?? null, reliable: false };
  const out = (action: NextSetAction, extra: Partial<NextSetSuggestion> = {}, extraUnc: CoachUncertainty = 'low'): NextSetSuggestion => ({
    kind: 'next_set', rulesVersion: COACH_RULES_VERSION, exerciseId: i.exerciseId, machineId: i.machineId,
    setNumber: working.length + 1, action, suggested: null, option: null, codes: uniq(codes), reasons,
    uncertainty: levelOf(codes, extraUnc), effort: { observedLastSet: lastEff, target: { rir: i.target.rirTarget } },
    requiresAcceptance: true, autoApply: false, ...extra,
  });
  if (i.intensityClass === 'light') codes.push('LIGHT_DAY');

  if (!i.prefs.enabled) { codes.push('DISABLED'); reasons.push('Las sugerencias están desactivadas en tus preferencias.'); return out('NO_RECOMMENDATION'); }
  if (UNMEASURABLE.has(i.loadType) || (i.loadType === 'machine_level' && !i.scale)) {
    codes.push('UNMEASURABLE_LOAD'); reasons.push('La resistencia de este ejercicio no es medible con los datos registrados.'); return out('NO_RECOMMENDATION');
  }
  if (i.discomfortNow) {
    codes.push('DISCOMFORT_REPORTED');
    reasons.push('Registraste molestias en este ejercicio: no se sugiere carga. Detente si el dolor aumenta y, si persiste, consulta a un profesional de la salud.');
    return out('NO_RECOMMENDATION');
  }
  const { repsMin, repsMax } = i.target;
  if (i.target.sets != null && working.length >= i.target.sets) {
    codes.push('TARGET_SETS_DONE'); reasons.push(`Completaste las ${i.target.sets} series objetivo.`); return out('TARGET_REACHED');
  }
  const lastWorking = working[working.length - 1] ?? null;
  const ref = lastSet?.setType === 'failed_attempt' ? lastSet : lastWorking;
  if (!ref) {
    codes.push('NO_SETS_TODAY');
    if (i.plannedLoad) {
      reasons.push('Primera serie efectiva: usa la carga prevista que aceptaste para hoy.');
      return out('REPEAT', { suggested: { weightValue: i.plannedLoad.weightValue, weightUnit: i.plannedLoad.weightUnit, weightKg: r2(kg(i.plannedLoad.weightValue, i.plannedLoad.weightUnit)), repsTarget: repsMin } });
    }
    reasons.push('Aún no hay series efectivas hoy: elige la carga de inicio (puedes usar la sugerencia de la sesión).');
    return out('NO_RECOMMENDATION', {}, 'high');
  }
  const same = (): CoachLoad => ({ weightValue: ref.weightValue, weightUnit: ref.weightUnit, weightKg: ref.weightKg == null ? null : r2(ref.weightKg), repsTarget: null });
  const units = uniq(working.map((x) => x.weightUnit).filter(Boolean));
  if (units.length > 1 || (i.scale && units[0] && units[0] !== i.scale.unit)) codes.push('MIXED_UNITS');

  if (ref.setType === 'failed_attempt') {
    codes.push('FAILED_ATTEMPT');
    const lower = ref.weightKg != null ? scaleNeighbour(i.scale, ref.weightKg, 'down') : null;
    if (lower) {
      reasons.push(`Intento fallido con ${ref.weightValue} ${ref.weightUnit}: baja al valor disponible inferior (${lower.weightValue} ${lower.weightUnit}).`);
      return out('REDUCE_LOAD', { suggested: { ...lower, repsTarget: repsMin } });
    }
    reasons.push('Intento fallido: mantén o baja la carga según el equipo; no hay un valor inferior registrado.');
    return out('REDUCE_LOAD', { suggested: { ...same(), repsTarget: repsMin } }, 'high');
  }
  if (repsMin == null || repsMax == null) {
    codes.push('NO_TARGET_RANGE'); reasons.push('El ejercicio no tiene rango de repeticiones objetivo: repite la carga.');
    return out('REPEAT', { suggested: { ...same(), repsTarget: ref.reps } });
  }
  const reps = ref.reps ?? 0;
  const fatigueHigh = (i.currentFatigue ?? 0) >= i.prefs.fatigueBlockThreshold;
  if (reps < repsMin) {
    codes.push('BELOW_MIN');
    const nearLimit = lastEff.reliable && ((lastEff.rir != null && lastEff.rir <= 0) || (lastEff.rpe != null && lastEff.rpe >= 10));
    const lower = ref.weightKg != null ? scaleNeighbour(i.scale, ref.weightKg, 'down') : null;
    if ((nearLimit || reps < repsMin - 2) && lower) {
      reasons.push(`${reps} repeticiones (mínimo ${repsMin})${nearLimit ? ' al límite del esfuerzo' : ''}: baja a ${lower.weightValue} ${lower.weightUnit} para mantener el rango.`);
      return out('REDUCE_LOAD', { suggested: { ...lower, repsTarget: repsMin } });
    }
    reasons.push(`${reps} repeticiones (mínimo ${repsMin}): mantén la carga y busca el mínimo.`);
    return out('REPEAT', { suggested: { ...same(), repsTarget: repsMin }, option: lower ? { outcome: 'REVIEW_LOAD', ...lower } : null });
  }
  if (fatigueHigh) { codes.push('HIGH_DECLARED_FATIGUE'); reasons.push(`Fatiga declarada ${i.currentFatigue}/10: mantén la carga.`); }
  if (reps > repsMax) {
    codes.push('ABOVE_RANGE');
    const target = i.target.rirTarget;
    const clearlyEasy = lastEff.reliable && lastEff.rir != null && target != null && lastEff.rir >= target + 2;
    const up = ref.weightKg != null ? scaleNeighbour(i.scale, ref.weightKg, 'up') : null;
    if (!lastEff.reliable) { codes.push('NO_RELIABLE_EFFORT'); reasons.push(`${reps} repeticiones superan el rango, pero sin RIR registrado no se sugiere subir: mantén la carga.`); }
    else if (clearlyEasy && !fatigueHigh) {
      codes.push('EFFORT_ABOVE_TARGET');
      const jump = jumpPercent(ref.weightKg, up?.weightKg ?? null);
      if (up && jump != null && jump > (i.maxJumpPercent ?? 10) + JUMP_TOLERANCE) codes.push('LOAD_JUMP_LARGE');
      reasons.push(`${reps} repeticiones con RIR ${lastEff.rir} (objetivo ${target}): mantén la carga; ${up ? `subir a ${up.weightValue} ${up.weightUnit} queda como opción tuya` : 'no hay un valor superior registrado'}.`);
      return out('REPEAT', { suggested: { ...same(), repsTarget: repsMax }, option: up ? { outcome: 'INCREASE_WEIGHT', ...up } : null });
    } else reasons.push(`${reps} repeticiones por encima del rango: mantén la carga en esta sesión.`);
    return out('REPEAT', { suggested: { ...same(), repsTarget: repsMax } });
  }
  codes.push('WITHIN_RANGE');
  if (!lastEff.reliable) codes.push('NO_RELIABLE_EFFORT');
  else if (i.target.rirTarget != null && lastEff.rir != null && lastEff.rir < i.target.rirTarget) codes.push('EFFORT_NEAR_LIMIT');
  reasons.push(`${reps} repeticiones dentro del rango (${repsMin}–${repsMax}): repite la carga.`);
  return out('REPEAT', { suggested: { ...same(), repsTarget: Math.max(repsMin, Math.min(repsMax, reps)) } });
}

/** Explicación local (sin IA) en español a partir de los códigos. Siempre disponible. */
export const COACH_CODE_TEXT: Record<CoachCode, string> = {
  DISABLED: 'Las sugerencias están desactivadas en tus preferencias.',
  UNMEASURABLE_LOAD: 'La carga de este ejercicio no se puede medir con los datos registrados.',
  NO_EQUIVALENT_SESSIONS: 'No hay sesiones equivalentes (misma máquina e intensidad) para comparar.',
  NO_TARGET_RANGE: 'El ejercicio no tiene rango de repeticiones objetivo.',
  DISCOMFORT_REPORTED: 'Registraste molestias: no se sugiere progresar. Si persisten, consulta a un profesional de la salud.',
  FAILED_ATTEMPT: 'Hubo un intento fallido con esa carga.',
  BELOW_MIN_REPEATED: 'Varias sesiones seguidas quedaron por debajo del mínimo con la misma carga.',
  BELOW_MIN: 'Alguna serie quedó por debajo del mínimo de repeticiones.',
  WITHIN_RANGE: 'Las series están dentro del rango objetivo.',
  TOP_OF_RANGE: 'Llegaste al máximo del rango en las series objetivo.',
  ABOVE_RANGE: 'Superaste el máximo del rango de repeticiones.',
  NO_RELIABLE_EFFORT: 'Falta el RIR/RPE real de las series, así que no se sugiere subir carga.',
  EFFORT_NEAR_LIMIT: 'El esfuerzo registrado está cerca del límite.',
  EFFORT_ABOVE_TARGET: 'El esfuerzo registrado quedó por debajo del objetivo (te sobraron repeticiones).',
  HIGH_DECLARED_FATIGUE: 'Declaraste fatiga alta hoy.',
  RECENT_LOAD_HIGH: 'La carga reciente estimada de este músculo es alta (indicador aproximado, no una medición).',
  RECENT_LOAD_CONTEXT: 'Se tuvo en cuenta la carga reciente estimada como contexto.',
  LIGHT_DAY: 'Día ligero: sólo se compara con otros días ligeros.',
  CUT_MAINTAIN: 'En definición se prioriza mantener el rendimiento.',
  CONSERVATIVE_CONFIRM: 'Modo conservador: hay que confirmar el máximo en una segunda sesión.',
  SCALE_MAX: 'Ya usas el valor más alto disponible del equipo.',
  NO_SCALE: 'No hay escala de pesos registrada para este equipo.',
  LOAD_JUMP_LARGE: 'El siguiente peso disponible es un salto grande respecto al actual.',
  BODYWEIGHT: 'Ejercicio con peso corporal: se progresa en repeticiones.',
  DUPLICATES_IGNORED: 'Se ignoraron registros duplicados.',
  MIXED_UNITS: 'Hay series en kg y lb: se comparan convertidas y se sugiere en la unidad del equipo.',
  NO_SETS_TODAY: 'Todavía no hay series efectivas hoy.',
  TARGET_SETS_DONE: 'Completaste las series objetivo.',
  SINGLE_SESSION: 'Sólo hay una sesión equivalente para comparar.',
};
export function localExplanation(codes: readonly CoachCode[]): string {
  return codes.map((c) => COACH_CODE_TEXT[c]).filter(Boolean).join(' ');
}
