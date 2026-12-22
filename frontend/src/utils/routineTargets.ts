import type { RoutineExercise } from '@/types/api';

type Targets = Pick<
  RoutineExercise,
  'setsMin' | 'setsMax' | 'repsMin' | 'repsMax' | 'restSeconds' | 'rirTarget'
>;

const LIMITS: Array<[keyof Targets, string, number, number]> = [
  ['setsMin', 'Las series mínimas', 1, 50],
  ['setsMax', 'Las series máximas', 1, 50],
  ['repsMin', 'Las repeticiones mínimas', 1, 1000],
  ['repsMax', 'Las repeticiones máximas', 1, 1000],
  ['rirTarget', 'El RIR objetivo', 0, 10],
  ['restSeconds', 'El descanso', 0, 3600],
];

/** Primer problema de los objetivos de un ejercicio de rutina, o null si se pueden guardar. Vacío = sin objetivo. */
export function routineTargetsError(t: Targets): string | null {
  for (const [key, label, min, max] of LIMITS) {
    const v = t[key];
    if (v === null || v === undefined) continue;
    if (!Number.isInteger(v) || v < min || v > max) {
      return `${label} debe ser un número entero entre ${min} y ${max}.`.replace(/^(Las .*) debe ser/, '$1 deben ser');
    }
  }
  if (t.setsMin !== null && t.setsMax !== null && t.setsMin > t.setsMax) {
    return 'Las series mínimas no pueden superar a las máximas.';
  }
  if (t.repsMin !== null && t.repsMax !== null && t.repsMin > t.repsMax) {
    return 'Las repeticiones mínimas no pueden superar a las máximas.';
  }
  return null;
}
