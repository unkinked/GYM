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
