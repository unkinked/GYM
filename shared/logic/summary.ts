/**
 * Reglas canónicas de clasificación de series, volumen, récords y resumen de entrenamiento (Release 1).
 * Código puro sin dependencias: lo usan backend y frontend para que los cálculos coincidan.
 * Casos verificables: shared/fixtures/summary.cases.json.
 */
import type { SetRole, SetType, VerificationStatus, WarmupKind, WorkoutSummary } from '../types.js';

export const SUMMARY_RULES_VERSION = 2;

export interface SummarySet {
  id: string;
  exerciseId: string;
  setType: SetType;
  warmupKind?: WarmupKind | null;
  reps: number | null;
  weightKg: number | null;
  effectiveLoadKg: number | null;
  completed: boolean;
  verificationStatus: VerificationStatus;
  durationSeconds?: number | null;
  loadType?: string | null;
  restSeconds?: number | null;
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Rol de una serie (SetRole) a partir de setType + warmupKind. */
export function setRole(s: Pick<SummarySet, 'setType' | 'warmupKind'>): SetRole {
  switch (s.setType) {
    case 'skipped':
      return 'skipped';
    case 'failed_attempt':
      return 'failed';
    case 'warmup':
      return s.warmupKind === 'approach' ? 'approach' : 'warmup';
    case 'drop':
      return 'drop';
    default:
      return 'effective'; // normal | failure (al fallo)
  }
}

/** Serie efectiva realizada: completada, rol efectiva o descendente, con repeticiones (o tiempo) > 0. */
export function isEffectiveSet(s: SummarySet): boolean {
  const r = setRole(s);
  return s.completed && (r === 'effective' || r === 'drop') && ((s.reps ?? 0) > 0 || (s.durationSeconds ?? 0) > 0);
}
/** Válida para volumen y récords: efectiva, con repeticiones y verificada. */
export function isValidForStats(s: SummarySet): boolean {
  return isEffectiveSet(s) && (s.reps ?? 0) > 0 && s.verificationStatus === 'verified';
}
export function setVolumeKg(s: SummarySet): number {
  if (!isValidForStats(s) || s.effectiveLoadKg == null || s.effectiveLoadKg <= 0) return 0;
  return s.effectiveLoadKg * (s.reps ?? 0);
}

/** 1RM estimado (Epley) sólo con 1–12 repeticiones. */
export function epley1RM(loadKg: number, reps: number): number | null {
  if (!(loadKg > 0) || !(reps >= 1) || reps > 12) return null;
  return reps === 1 ? loadKg : loadKg * (1 + reps / 30);
}

export type RecordType = 'max_weight' | 'max_reps' | 'max_volume_set' | 'est_1rm';
export interface RecordCandidate {
  exerciseId: string;
  recordType: RecordType;
  value: number;
  setId: string;
}
/**
 * Mejores marcas por ejercicio (sólo series válidas; nunca calentamiento, aproximación, fallidas ni omitidas).
 * max_weight usa el peso registrado (weightKg); en asistidos usa la carga neta (effectiveLoadKg).
 */
export function bestRecords(sets: SummarySet[]): RecordCandidate[] {
  const best = new Map<string, RecordCandidate>();
  const consider = (c: RecordCandidate) => {
    const k = `${c.exerciseId}|${c.recordType}`;
    const prev = best.get(k);
    if (!prev || c.value > prev.value) best.set(k, c);
  };
  for (const s of sets) {
    if (!isValidForStats(s)) continue;
    const reps = s.reps ?? 0;
    const recordWeight = s.loadType === 'assisted' ? s.effectiveLoadKg : s.weightKg;
    if (recordWeight != null && recordWeight > 0) consider({ exerciseId: s.exerciseId, recordType: 'max_weight', value: recordWeight, setId: s.id });
    consider({ exerciseId: s.exerciseId, recordType: 'max_reps', value: reps, setId: s.id });
    if (s.effectiveLoadKg != null && s.effectiveLoadKg > 0) {
      consider({ exerciseId: s.exerciseId, recordType: 'max_volume_set', value: s.effectiveLoadKg * reps, setId: s.id });
      const e = epley1RM(s.effectiveLoadKg, reps);
      if (e != null) consider({ exerciseId: s.exerciseId, recordType: 'est_1rm', value: e, setId: s.id });
    }
  }
  // Se compara con precisión completa y se publica redondeado a 2 decimales (igual en servidor y cliente)
  return [...best.values()].map((c) => ({ ...c, value: round2(c.value) }));
}

export interface SummaryInput {
  startedAt: string;
  endedAt: string;
  pausedSeconds: number;
  sets: SummarySet[];
  /** Series programadas (suma de setsMin de la rutina); null si es libre. */
  plannedSets: number | null;
  previous: { workoutId: string; sets: SummarySet[] } | null;
  feelings: { energy: number | null; fatigue: number | null; difficulty: number | null };
  warmupSeconds?: number | null;
  cooldownSeconds?: number | null;
  newRecords?: WorkoutSummary['newRecords'];
  notes?: string | null;
  discomfort?: boolean;
}

/** Resumen canónico. Redondeo a 2 decimales en kg y cumplimiento. */
export function summarizeWorkout(i: SummaryInput): WorkoutSummary {
  const totalSeconds = Math.max(0, Math.round((Date.parse(i.endedAt) - Date.parse(i.startedAt)) / 1000) - i.pausedSeconds);
  const effective = i.sets.filter(isEffectiveSet);
  const totalReps = effective.reduce((a, s) => a + (s.reps ?? 0), 0);
  const validVolumeKg = i.sets.reduce((a, s) => a + setVolumeKg(s), 0);
  const excluded = effective.filter((s) => !isValidForStats(s) || s.effectiveLoadKg == null || s.effectiveLoadKg <= 0);
  const excludedVolumeKg = excluded.reduce((a, s) => a + (s.effectiveLoadKg != null && s.effectiveLoadKg > 0 ? s.effectiveLoadKg * (s.reps ?? 0) : 0), 0);
  const restKnown = i.sets.filter((s) => s.restSeconds != null);
  const restSeconds = restKnown.length ? restKnown.reduce((a, s) => a + (s.restSeconds ?? 0), 0) : null;
  const warmupSeconds = i.warmupSeconds ?? null;
  const cooldownSeconds = i.cooldownSeconds ?? null;
  const comparison = i.previous
    ? (() => {
        const pv = round2(i.previous.sets.reduce((a, s) => a + setVolumeKg(s), 0));
        const pr = i.previous.sets.filter(isEffectiveSet).reduce((a, s) => a + (s.reps ?? 0), 0);
        return { previousWorkoutId: i.previous.workoutId, previousVolumeKg: pv, volumeDeltaKg: round2(round2(validVolumeKg) - pv), previousReps: pr, repsDelta: totalReps - pr };
      })()
    : null;
  return {
    rulesVersion: SUMMARY_RULES_VERSION,
    durationSeconds: totalSeconds,
    completedSets: effective.length,
    totalReps,
    validVolumeKg: round2(validVolumeKg),
    exercisesCompleted: new Set(effective.map((s) => s.exerciseId)).size,
    failedAttempts: i.sets.filter((s) => setRole(s) === 'failed').length,
    skippedSets: i.sets.filter((s) => setRole(s) === 'skipped').length,
    excludedFromStats: excluded.length,
    newRecords: i.newRecords ?? [],
    comparison,
    routineCompliance: i.plannedSets && i.plannedSets > 0 ? round2(Math.min(1, effective.length / i.plannedSets)) : null,
    feelings: i.feelings,
    timing: {
      totalSeconds,
      warmupSeconds,
      workSeconds: Math.max(0, totalSeconds - (warmupSeconds ?? 0) - (cooldownSeconds ?? 0)),
      restSeconds,
      cooldownSeconds,
      pausedSeconds: i.pausedSeconds,
    },
    effectiveSets: effective.length,
    warmupSets: i.sets.filter((s) => s.completed && setRole(s) === 'warmup').length,
    approachSets: i.sets.filter((s) => s.completed && setRole(s) === 'approach').length,
    dropSets: effective.filter((s) => setRole(s) === 'drop').length,
    excludedVolumeKg: round2(excludedVolumeKg),
    notes: i.notes ?? null,
    discomfort: i.discomfort ?? false,
  };
}
