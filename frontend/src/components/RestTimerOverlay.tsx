import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  SkipForward,
  Timer,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ProgressRing } from '@/design-system/ProgressRing';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { formatDurationSeconds } from '@/utils/dates';

/**
 * Temporizador de descanso circular basado en timestamp real (targetEndMs - Date.now()).
 * Resiste bloqueo de pantalla, cambio de app, llamadas y reinicio del proceso.
 */
export const RestTimerOverlay: React.FC = () => {
  const subView = useAppStore((s) => s.subView);
  const {
    restTimer,
    pauseRestTimer,
    resumeRestTimer,
    adjustRestTimer,
    skipRestTimer,
    toggleMinimizeRestTimer,
    toggleRestSound,
    toggleRestVibration,
    handleRestTimerExpired,
  } = useWorkoutStore();

  const [remainingSec, setRemainingSec] = useState(0);

  useEffect(() => {
    if (!restTimer || !restTimer.active) return;

    const tick = () => {
      if (restTimer.paused) {
        setRemainingSec(Math.ceil((restTimer.pausedRemainingMs ?? 0) / 1000));
        return;
      }
      const diffMs = restTimer.targetEndMs - Date.now();
      if (diffMs <= 0) {
        setRemainingSec(0);
        void handleRestTimerExpired();
      } else {
        setRemainingSec(Math.ceil(diffMs / 1000));
      }
    };

    tick();
    const id = setInterval(tick, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [restTimer, handleRestTimerExpired]);

  if (!restTimer || !restTimer.active) return null;
  if (subView.type === 'cooldown' || subView.type === 'workout-summary') return null;

  const progress = Math.max(0, Math.min(1, remainingSec / Math.max(1, restTimer.totalSeconds)));

  if (restTimer.minimized) {
    return (
      <div className="fixed top-[calc(var(--safe-top)+12px)] right-4 z-50 animate-tg-pop">
        <button
          type="button"
          onClick={() => void toggleMinimizeRestTimer()}
          className="flex items-center gap-2 rounded-full bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] px-3.5 py-2 font-display font-bold text-[14px] tabular-nums shadow-[var(--tg-shadow-accent)] cursor-pointer"
        >
          <Timer className="h-4 w-4" />
          <span>{formatDurationSeconds(remainingSec)}</span>
          {restTimer.paused && <span className="text-[10px] uppercase">Pausa</span>}
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="tg-hide-with-keyboard fixed left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-[456px] rounded-[24px] bg-[var(--tg-surface)]/98 backdrop-blur-md border border-[var(--tg-accent-border)] p-4 shadow-2xl animate-tg-fade"
      style={{ bottom: 'calc(var(--nav-height) + var(--safe-bottom) + 12px)' }}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Timer className="h-4 w-4 text-[var(--tg-accent)] shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--tg-accent)] truncate">
              Descanso · {restTimer.exerciseName}
            </div>
            {restTimer.nextHint && (
              <div className="text-[11px] text-[var(--tg-text-secondary)] truncate">
                Siguiente: {restTimer.nextHint}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleRestSound()}
            aria-label="Alternar sonido"
            className={`h-8 w-8 rounded-[10px] flex items-center justify-center cursor-pointer ${
              restTimer.soundEnabled
                ? 'bg-[var(--tg-surface-2)] text-[var(--tg-accent)]'
                : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-muted)]'
            }`}
          >
            {restTimer.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => void toggleRestVibration()}
            aria-label="Alternar vibración"
            className={`h-8 w-8 rounded-[10px] flex items-center justify-center cursor-pointer ${
              restTimer.vibrationEnabled
                ? 'bg-[var(--tg-surface-2)] text-[var(--tg-accent)]'
                : 'bg-[var(--tg-surface-2)] text-[var(--tg-text-muted)]'
            }`}
          >
            <Vibrate className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void toggleMinimizeRestTimer()}
            aria-label="Minimizar temporizador"
            className="h-8 w-8 rounded-[10px] bg-[var(--tg-surface-2)] text-[var(--tg-text-secondary)] flex items-center justify-center cursor-pointer"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Progreso circular + controles */}
      <div className="flex items-center justify-between gap-4">
        <ProgressRing progress={progress} size={96} strokeWidth={7}>
          <span className="font-display text-[22px] font-bold text-[var(--tg-text)] tabular-nums leading-none">
            {formatDurationSeconds(remainingSec)}
          </span>
          {restTimer.paused && (
            <span className="text-[9px] font-extrabold uppercase text-[#FFAD42] mt-0.5">
              Pausado
            </span>
          )}
        </ProgressRing>

        <div className="flex-1 space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => void adjustRestTimer(-15)}
              className="h-10 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[13px] font-bold text-[var(--tg-text)] tabular-nums active:scale-95 cursor-pointer"
            >
              -15s
            </button>
            <button
              type="button"
              onClick={() => void (restTimer.paused ? resumeRestTimer() : pauseRestTimer())}
              aria-label={restTimer.paused ? 'Reanudar descanso' : 'Pausar descanso'}
              className="h-10 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[var(--tg-text)] flex items-center justify-center active:scale-95 cursor-pointer"
            >
              {restTimer.paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void adjustRestTimer(15)}
              className="h-10 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[13px] font-bold text-[var(--tg-text)] tabular-nums active:scale-95 cursor-pointer"
            >
              +15s
            </button>
          </div>
          <button
            type="button"
            onClick={() => void skipRestTimer()}
            className="w-full h-10 rounded-[12px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] text-[13px] font-extrabold flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
          >
            <SkipForward className="h-4 w-4" />
            <span>Omitir descanso</span>
          </button>
        </div>
      </div>
    </div>
  );
};
