import type { WeightUnit, WorkoutSet } from '@/types/api';
import { formatWeight, toKg } from './weights';

/** Estado de una serie en el detalle: que esté guardada no significa que se hiciera. */
export function setStatus(s: Pick<WorkoutSet, 'completed' | 'setType'>): { label: string; done: boolean } {
  if (s.setType === 'skipped') return { label: 'Omitida', done: false };
  if (s.setType === 'failed_attempt') return { label: 'Intento fallido', done: false };
  return s.completed ? { label: 'Hecha', done: true } : { label: 'Sin hacer', done: false };
}

export function setLoadText(s: WorkoutSet): string {
  if (s.machineLevel !== null) return `Nivel ${s.machineLevel}`;
  if (s.weightValue === null) return ['bodyweight', 'bodyweight_plus'].includes(s.loadType) ? 'Peso corporal' : '—';
  const weight = `${formatWeight(s.weightValue)} ${s.weightUnit ?? 'kg'}`;
  if (s.loadType === 'assisted') return `Ayuda ${weight}`;
  if (s.loadType === 'bodyweight_plus') return `+${weight}`;
  if (s.weightEntryMode === 'per_hand') return `${weight} por mano`;
  if (s.weightEntryMode === 'per_side') return `${weight} por lado`;
  return weight;
}

/** Cambios para corregir una serie ya terminada, sin perder la unidad ni la forma de anotar el peso. */
export function setCorrection(
  s: WorkoutSet,
  input: { load: number | null; unit: WeightUnit; reps: number | null; rir: number | null; done: boolean },
): Partial<WorkoutSet> {
  const isLevel = s.machineLevel !== null;
  const loadKg = input.load !== null ? toKg(input.load, input.unit) : null;
  return {
    ...(isLevel ? { machineLevel: input.load } : { weightValue: input.load, weightUnit: input.unit }),
    ...(s.loadType === 'assisted' ? { assistKg: loadKg } : {}),
    ...(s.loadType === 'bodyweight_plus' ? { addedKg: loadKg } : {}),
    reps: input.reps,
    rir: input.rir,
    completed: input.done,
    ...(input.done && ['skipped', 'failed_attempt'].includes(s.setType) ? { setType: 'normal' as const } : {}),
    // La persona acaba de revisar el valor
    verificationStatus: 'verified',
  };
}
