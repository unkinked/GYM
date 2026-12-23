import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cancel = vi.hoisted(() => vi.fn(async () => {}));
const beep = vi.hoisted(() => vi.fn());
const schedule = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/utils/notifications', () => ({
  cancelRestEndNotification: cancel, playRestCompleteBeep: beep, scheduleRestEndNotification: schedule,
}));

import { trainingNotice } from '@/services/background';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import type { RestTimerState } from '@/types/app';

const NOW = Date.parse('2026-12-23T22:00:00Z');
const workout = { title: 'Pierna', startedAt: '2026-12-23T21:00:00Z', status: 'in_progress' as const, pausedSeconds: 60 };
const rest = (targetEndMs: number, extra: Partial<RestTimerState> = {}): RestTimerState => ({
  active: true, minimized: false, paused: false, pausedRemainingMs: null, startedAtMs: targetEndMs - 90000, targetEndMs,
  totalSeconds: 90, exerciseName: 'Prensa', soundEnabled: true, vibrationEnabled: false, ...extra,
} as RestTimerState);

describe('Notificación fija del entrenamiento', () => {
  it('muestra el descanso solo mientras corre y descuenta las pausas del tiempo de sesión', () => {
    expect(trainingNotice(workout, rest(NOW + 5000), NOW)).toEqual({
      title: 'Pierna', startedAtMs: Date.parse('2026-12-23T21:01:00Z'), restEndMs: NOW + 5000, paused: false,
    });
    expect(trainingNotice(workout, rest(NOW + 5000, { paused: true }), NOW)?.restEndMs).toBe(0);
    expect(trainingNotice(workout, rest(NOW - 1), NOW)?.restEndMs).toBe(0);
  });

  it('se retira al terminar y no mantiene viva una sesión olvidada', () => {
    expect(trainingNotice(null, null, NOW)).toBeNull();
    expect(trainingNotice({ ...workout, status: 'finished' }, null, NOW)).toBeNull();
    expect(trainingNotice(workout, null, NOW + 6 * 3600 * 1000)).toBeNull();
  });
});

describe('Fin del descanso', () => {
  const visibility = (v: string) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => { visibility('visible'); useWorkoutStore.setState({ restTimer: null }); });

  it('en pantalla suena la app y quita la notificación', async () => {
    useWorkoutStore.setState({ restTimer: rest(Date.now()) });
    await useWorkoutStore.getState().handleRestTimerExpired();
    expect(beep).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('fuera de pantalla deja que avise la notificación', async () => {
    visibility('hidden');
    useWorkoutStore.setState({ restTimer: rest(Date.now()) });
    await useWorkoutStore.getState().handleRestTimerExpired();
    expect(beep).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(useWorkoutStore.getState().restTimer).toBeNull();
  });

  it('silenciar durante el descanso reprograma el aviso', async () => {
    const t = rest(Date.now() + 60000);
    useWorkoutStore.setState({ restTimer: t });
    await useWorkoutStore.getState().toggleRestSound();
    expect(schedule).toHaveBeenCalledWith(t.targetEndMs, 'Prensa', { sound: false, vibration: false });
  });
});
