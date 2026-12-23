import React, { useEffect, useState } from 'react';
import { ChevronRight, Pause, Play } from 'lucide-react';
import { db } from '@/persistence/db';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { formatDurationSeconds } from '@/utils/dates';

/**
 * Minirreproductor flotante de sesión activa (estilo reproductor deportivo).
 * Permite navegar por cualquier otra sección sin perder la sesión en curso.
 */
export const ActiveWorkoutBanner: React.FC = () => {
  const { activeTab, subView, setTab } = useAppStore();
  const { activeWorkout, currentExerciseIndex, pauseWorkout, resumeWorkout } = useWorkoutStore();
  const [nowMs, setNowMs] = useState(Date.now());
  const [currentExName, setCurrentExName] = useState<string>('');

  useEffect(() => {
    if (!activeWorkout) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeWorkout]);

  useEffect(() => {
    const cur = activeWorkout?.exercises[currentExerciseIndex];
    if (!cur) {
      setCurrentExName('');
      return;
    }
    void db.exercises.get(cur.exerciseId).then((ex) => {
      setCurrentExName(ex?.name ?? '');
    });
  }, [activeWorkout, currentExerciseIndex]);

  if (!activeWorkout) return null;
  if (activeTab === 'train' && subView.type === 'none') return null;
  if (
    subView.type === 'cooldown' ||
    subView.type === 'warmup' ||
    subView.type === 'pre-workout' ||
    subView.type === 'workout-summary'
  ) {
    return null;
  }

  const w = activeWorkout.workout;
  const pausedExtra = w.pausedAt
    ? Math.max(0, Math.floor((nowMs - new Date(w.pausedAt).getTime()) / 1000))
    : 0;
  const elapsed = Math.max(
    0,
    Math.floor((nowMs - new Date(w.startedAt).getTime()) / 1000) - w.pausedSeconds - pausedExtra,
  );
  const completedSets = activeWorkout.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
    0,
  );
  const totalSets = Math.max(
    1,
    activeWorkout.exercises.reduce((sum, ex) => sum + ex.sets.length, 0),
  );
  const pct = Math.min(100, Math.round((completedSets / totalSets) * 100));

  return (
    <div
      className="tg-hide-with-keyboard fixed left-1/2 -translate-x-1/2 z-30 w-[calc(100%-24px)] max-w-[456px] rounded-[18px] bg-[var(--tg-surface-2)]/96 backdrop-blur-md border border-[var(--tg-accent-border)] shadow-2xl overflow-hidden animate-tg-fade"
      style={{ bottom: 'calc(var(--nav-height) + var(--safe-bottom) + 10px)' }}
    >
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void (w.status === 'paused' ? resumeWorkout() : pauseWorkout());
          }}
          aria-label={w.status === 'paused' ? 'Reanudar sesión' : 'Pausar sesión'}
          className="h-9 w-9 rounded-[12px] bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] flex items-center justify-center shrink-0 cursor-pointer active:scale-95"
        >
          {w.status === 'paused' ? (
            <Play className="h-4 w-4 fill-current" />
          ) : (
            <Pause className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('train')}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <div className="flex items-center gap-1.5">
            <span className="text-[13px] font-extrabold text-[var(--tg-text)] truncate">
              {currentExName || w.title}
            </span>
          </div>
          <div className="text-[11px] font-semibold text-[var(--tg-text-secondary)] tabular-nums truncate">
            {w.title} · <span className="text-[var(--tg-accent)]">{formatDurationSeconds(elapsed)}</span> ·{' '}
            {completedSets}/{totalSets} ser
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('train')}
          className="flex items-center gap-0.5 text-[12px] font-extrabold text-[var(--tg-accent)] shrink-0 cursor-pointer pl-1"
        >
          <span>Abrir</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      {/* Barra de progreso del minirreproductor */}
      <div className="h-[3px] w-full bg-[var(--tg-surface-3)]">
        <div
          className="h-full bg-[var(--tg-accent)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
