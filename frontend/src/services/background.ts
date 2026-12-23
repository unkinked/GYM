import { registerPlugin } from '@capacitor/core';
import { isNativeAndroid } from '@/services/nativeSecurity';
import type { RestTimerState } from '@/types/app';
import type { Workout } from '@/types/api';

export interface BackgroundStatus {
  notifications: boolean;
  exactAlarms: boolean;
  /** El usuario o el sistema puso la app en "Restringida". */
  restricted: boolean;
  /** "Sin restricciones" en los ajustes de batería. */
  unrestrictedBattery: boolean;
}

export interface TrainingNotice { title: string; startedAtMs: number; restEndMs: number; paused: boolean }

interface TrueGymBackgroundPlugin {
  status(): Promise<BackgroundStatus>;
  requestUnrestrictedBattery(): Promise<void>;
  openAppSettings(): Promise<void>;
  restChannel(opts: { sound: boolean; vibration: boolean }): Promise<{ id: string }>;
  updateTraining(opts: TrainingNotice): Promise<void>;
  stopTraining(): Promise<void>;
}

export const TrueGymBackground = registerPlugin<TrueGymBackgroundPlugin>('TrueGymBackground');

/** Un entrenamiento olvidado abierto no debe mantener la app despierta indefinidamente. */
const MAX_SESSION_MS = 6 * 3600 * 1000;

/** Lo que debe mostrar la notificación fija, o null si no hay nada que mantener en segundo plano. */
export function trainingNotice(
  workout: Pick<Workout, 'title' | 'startedAt' | 'status' | 'pausedSeconds'> | null,
  rest: RestTimerState | null,
  now: number = Date.now(),
): TrainingNotice | null {
  if (!workout || (workout.status !== 'in_progress' && workout.status !== 'paused')) return null;
  const started = Date.parse(workout.startedAt);
  if (!Number.isFinite(started) || now - started > MAX_SESSION_MS) return null;
  const resting = rest?.active && !rest.paused && rest.targetEndMs > now;
  return {
    title: workout.title,
    startedAtMs: started + workout.pausedSeconds * 1000,
    restEndMs: resting ? rest.targetEndMs : 0,
    paused: workout.status === 'paused',
  };
}

let shown = '';

/** Arranca, actualiza o detiene el servicio de Android. `force` lo reintenta aunque nada haya cambiado. */
export async function syncTrainingService(notice: TrainingNotice | null, force = false): Promise<void> {
  if (!isNativeAndroid()) return;
  const next = JSON.stringify(notice);
  if (next === shown && !force) return;
  shown = next;
  try {
    if (notice) await TrueGymBackground.updateTraining(notice);
    else await TrueGymBackground.stopTraining();
  } catch {
    shown = ''; // Android lo impidió (p. ej. la app ya no estaba en pantalla): se reintenta al volver
  }
}
