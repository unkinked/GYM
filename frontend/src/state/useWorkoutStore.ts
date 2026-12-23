import { create } from 'zustand';
import type { RoutineExercise, WorkoutSet, WorkoutSummary } from '@/types/api';
import type { RestTimerState } from '@/types/app';
import { workoutRepo, type WorkoutFull } from '@/repositories/workoutRepo';
import { storageService } from '@/services/storageService';
import { cancelRestEndNotification, playRestCompleteBeep, scheduleRestEndNotification } from '@/utils/notifications';
import { hapticLight, hapticMedium, hapticSuccess, hapticTimerDone } from '@/utils/haptics';

interface UndoSnapshot {
  label: string;
  undo: () => Promise<void>;
}

interface WorkoutStoreState {
  activeWorkout: WorkoutFull | null;
  currentExerciseIndex: number;
  restTimer: RestTimerState | null;
  lastUndo: UndoSnapshot | null;
  prepDurationSeconds: number;
  restAccumulatedSeconds: number;
  loading: boolean;

  hydrateActiveSession: () => Promise<void>;
  startFromRoutineDay: (
    title: string,
    routineDayId: string | null,
    routineExercises: RoutineExercise[],
    prepSeconds?: number,
  ) => Promise<void>;
  startEmptyWorkout: (title?: string, prepSeconds?: number) => Promise<void>;
  reloadActiveWorkout: () => Promise<void>;
  setCurrentExerciseIndex: (idx: number) => void;

  updateSet: (setId: string, patch: Partial<WorkoutSet>, undoLabel?: string) => Promise<void>;
  toggleCompleteSet: (
    setId: string,
    exerciseName: string,
    restSeconds: number,
    shouldStartTimer: boolean,
    nextHint?: string,
  ) => Promise<void>;
  addSet: (workoutExerciseId: string) => Promise<void>;
  duplicateSet: (workoutExerciseId: string, setId: string) => Promise<void>;
  markFailedAttempt: (setId: string) => Promise<void>;
  deleteSet: (setId: string) => Promise<void>;
  addExercise: (exerciseId: string) => Promise<void>;
  replaceExercise: (workoutExerciseId: string, newExerciseId: string, note?: string) => Promise<void>;
  removeExercise: (workoutExerciseId: string) => Promise<void>;
  /** Molestia: se para el ejercicio, pero las series ya hechas se conservan. */
  stopExerciseForDiscomfort: (workoutExerciseId: string) => Promise<void>;
  updateExerciseNotes: (workoutExerciseId: string, notes: string) => Promise<void>;
  undoLastAction: () => Promise<boolean>;

  pauseWorkout: () => Promise<void>;
  resumeWorkout: () => Promise<void>;
  discardWorkout: () => Promise<void>;
  finishWorkout: (feelings: {
    energy: number | null;
    fatigue: number | null;
    difficulty: number | null;
    notes: string | null;
  }) => Promise<{ workoutId: string; summary: WorkoutSummary } | null>;

  // Temporizador basado en timestamp con soporte de pausa
  startRestTimer: (seconds: number, exerciseName: string, nextHint?: string, setId?: string) => Promise<void>;
  pauseRestTimer: () => Promise<void>;
  resumeRestTimer: () => Promise<void>;
  adjustRestTimer: (deltaSeconds: number) => Promise<void>;
  skipRestTimer: () => Promise<void>;
  toggleMinimizeRestTimer: () => Promise<void>;
  toggleRestSound: () => Promise<void>;
  toggleRestVibration: () => Promise<void>;
  handleRestTimerExpired: () => Promise<void>;
}

const scheduleRestAlert = (t: RestTimerState) =>
  scheduleRestEndNotification(t.targetEndMs, t.exerciseName, { sound: t.soundEnabled, vibration: t.vibrationEnabled });

export const useWorkoutStore = create<WorkoutStoreState>((set, get) => ({
  activeWorkout: null,
  currentExerciseIndex: 0,
  restTimer: null,
  lastUndo: null,
  prepDurationSeconds: 0,
  restAccumulatedSeconds: 0,
  loading: false,

  hydrateActiveSession: async () => {
    const [active, savedTimer] = await Promise.all([
      workoutRepo.getActiveWorkout(),
      storageService.getRestTimer(),
    ]);
    let validTimer: RestTimerState | null = null;
    if (savedTimer && savedTimer.active) {
      if (savedTimer.paused && (savedTimer.pausedRemainingMs ?? 0) > 0) {
        validTimer = savedTimer;
      } else if (savedTimer.targetEndMs > Date.now()) {
        validTimer = { ...savedTimer, paused: false, pausedRemainingMs: null };
      } else {
        await storageService.saveRestTimer(null);
      }
    }
    set({ activeWorkout: active, restTimer: validTimer });
  },

  startFromRoutineDay: async (title, routineDayId, routineExercises, prepSeconds = 0) => {
    if (get().loading) return;
    set({ loading: true });
    const created = await workoutRepo
      .startWorkout({ title, routineDayId, routineExercises })
      .finally(() => set({ loading: false }));
    await hapticMedium();
    set({
      activeWorkout: created,
      currentExerciseIndex: 0,
      loading: false,
      lastUndo: null,
      prepDurationSeconds: prepSeconds,
      restAccumulatedSeconds: 0,
    });
  },

  startEmptyWorkout: async (title = 'Entrenamiento libre', prepSeconds = 0) => {
    if (get().loading) return;
    set({ loading: true });
    const created = await workoutRepo.startWorkout({ title }).finally(() => set({ loading: false }));
    await hapticMedium();
    set({
      activeWorkout: created,
      currentExerciseIndex: 0,
      loading: false,
      lastUndo: null,
      prepDurationSeconds: prepSeconds,
      restAccumulatedSeconds: 0,
    });
  },

  reloadActiveWorkout: async () => {
    const current = get().activeWorkout;
    if (!current) {
      const found = await workoutRepo.getActiveWorkout();
      set({ activeWorkout: found });
      return;
    }
    const fresh = await workoutRepo.getWorkoutFull(current.workout.id);
    set({ activeWorkout: fresh });
  },

  setCurrentExerciseIndex: (idx) => {
    const len = get().activeWorkout?.exercises.length ?? 0;
    const bounded = Math.max(0, Math.min(idx, Math.max(0, len - 1)));
    set({ currentExerciseIndex: bounded });
  },

  updateSet: async (setId, patch, undoLabel) => {
    const active = get().activeWorkout;
    let previous: WorkoutSet | undefined;
    if (active) {
      for (const ex of active.exercises) {
        const found = ex.sets.find((s) => s.id === setId);
        if (found) {
          previous = { ...found };
          break;
        }
      }
    }

    await workoutRepo.updateSet(setId, patch);
    await get().reloadActiveWorkout();

    if (previous && undoLabel) {
      const snap = previous;
      set({
        lastUndo: {
          label: undoLabel,
          undo: async () => {
            // Sólo lo que cambió esta acción: lo escrito después se conserva
            const before = Object.fromEntries(
              (Object.keys(patch) as Array<keyof WorkoutSet>).map((k) => [k, snap[k]]),
            ) as Partial<WorkoutSet>;
            await workoutRepo.updateSet(snap.id, before);
            await get().reloadActiveWorkout();
          },
        },
      });
    }
  },

  toggleCompleteSet: async (setId, exerciseName, restSeconds, shouldStartTimer, nextHint) => {
    const active = get().activeWorkout;
    if (!active) return;

    let target: WorkoutSet | undefined;
    for (const ex of active.exercises) {
      const found = ex.sets.find((s) => s.id === setId);
      if (found) {
        target = { ...found };
        break;
      }
    }
    if (!target) return;

    const nextCompleted = !target.completed;
    await workoutRepo.updateSet(setId, { completed: nextCompleted });
    await get().reloadActiveWorkout();

    const prevCompleted = target.completed;
    set({
      lastUndo: {
        label: nextCompleted ? 'Serie completada' : 'Serie desmarcada',
        undo: async () => {
          await workoutRepo.updateSet(setId, { completed: prevCompleted });
          await get().reloadActiveWorkout();
        },
      },
    });

    if (nextCompleted) {
      await hapticSuccess();
      const settings = await storageService.getSettings();
      if (shouldStartTimer && settings.autoStartRestTimer && restSeconds > 0) {
        await get().startRestTimer(restSeconds, exerciseName, nextHint, setId);
      }
    } else {
      if (get().restTimer?.setId === setId) await get().skipRestTimer();
      await hapticLight();
    }
  },

  addSet: async (workoutExerciseId) => {
    const active = get().activeWorkout;
    const we = active?.exercises.find((e) => e.id === workoutExerciseId);
    const lastSet = we?.sets[we.sets.length - 1];
    const created = await workoutRepo.addSet(workoutExerciseId, lastSet && { ...lastSet, setType: 'normal' });
    await hapticLight();
    await get().reloadActiveWorkout();
    set({
      lastUndo: {
        label: 'Serie añadida',
        undo: async () => {
          await workoutRepo.deleteSet(created.id);
          await get().reloadActiveWorkout();
        },
      },
    });
  },

  duplicateSet: async (workoutExerciseId, setId) => {
    const active = get().activeWorkout;
    const we = active?.exercises.find((e) => e.id === workoutExerciseId);
    const source = we?.sets.find((s) => s.id === setId);
    const created = await workoutRepo.addSet(workoutExerciseId, source);
    await hapticLight();
    await get().reloadActiveWorkout();
    set({
      lastUndo: {
        label: 'Serie duplicada',
        undo: async () => {
          await workoutRepo.deleteSet(created.id);
          await get().reloadActiveWorkout();
        },
      },
    });
  },

  markFailedAttempt: async (setId) => {
    await get().updateSet(
      setId,
      { setType: 'failed_attempt', completed: false },
      'Intento fallido registrado',
    );
    await hapticMedium();
  },

  deleteSet: async (setId) => {
    const active = get().activeWorkout;
    let deletedSnap: WorkoutSet | undefined;
    if (active) {
      for (const ex of active.exercises) {
        const found = ex.sets.find((s) => s.id === setId);
        if (found) {
          deletedSnap = { ...found };
          break;
        }
      }
    }
    await workoutRepo.deleteSet(setId);
    await hapticLight();
    await get().reloadActiveWorkout();

    if (deletedSnap) {
      const snap = deletedSnap;
      set({
        lastUndo: {
          label: 'Serie eliminada',
          undo: async () => {
            await workoutRepo.updateSet(snap.id, { deletedAt: null } as unknown as Partial<WorkoutSet>);
            await get().reloadActiveWorkout();
          },
        },
      });
    }
  },

  addExercise: async (exerciseId) => {
    const active = get().activeWorkout;
    if (!active) return;
    const pos = active.exercises.length;
    await workoutRepo.addExerciseToWorkout(active.workout.id, exerciseId, pos);
    await get().reloadActiveWorkout();
    set({ currentExerciseIndex: pos });
  },

  replaceExercise: async (workoutExerciseId, newExerciseId, note) => {
    const active = get().activeWorkout;
    const prev = active?.exercises.find((e) => e.id === workoutExerciseId);
    await workoutRepo.replaceWorkoutExercise(workoutExerciseId, newExerciseId, note);
    await get().reloadActiveWorkout();
    if (prev) {
      const oldId = prev.exerciseId;
      const oldNote = prev.notes ?? '';
      set({
        lastUndo: {
          label: 'Ejercicio sustituido',
          undo: async () => {
            await workoutRepo.replaceWorkoutExercise(workoutExerciseId, oldId, oldNote);
            await get().reloadActiveWorkout();
          },
        },
      });
    }
  },

  removeExercise: async (workoutExerciseId) => {
    await workoutRepo.removeWorkoutExercise(workoutExerciseId);
    await get().reloadActiveWorkout();
    const len = get().activeWorkout?.exercises.length ?? 0;
    set((s) => ({
      currentExerciseIndex: Math.min(s.currentExerciseIndex, Math.max(0, len - 1)),
      lastUndo: {
        label: 'Ejercicio quitado',
        undo: async () => {
          await workoutRepo.restoreWorkoutExercise(workoutExerciseId);
          await get().reloadActiveWorkout();
        },
      },
    }));
  },

  stopExerciseForDiscomfort: async (workoutExerciseId) => {
    const we = get().activeWorkout?.exercises.find((e) => e.id === workoutExerciseId);
    if (!we) return;
    if (!we.sets.some((s) => s.completed)) {
      await get().removeExercise(workoutExerciseId);
      return;
    }
    const pending = we.sets.filter((s) => !s.completed);
    await workoutRepo.updateCoachEntry(workoutExerciseId, { discomfort: true });
    for (const s of pending) await workoutRepo.deleteSet(s.id);
    await get().reloadActiveWorkout();
    set({
      lastUndo: {
        label: 'Ejercicio detenido',
        undo: async () => {
          await workoutRepo.updateCoachEntry(workoutExerciseId, { discomfort: we.discomfort ?? false });
          for (const s of pending) {
            await workoutRepo.updateSet(s.id, { deletedAt: null } as unknown as Partial<WorkoutSet>);
          }
          await get().reloadActiveWorkout();
        },
      },
    });
  },

  updateExerciseNotes: async (workoutExerciseId, notes) => {
    await workoutRepo.updateWorkoutExerciseNotes(workoutExerciseId, notes);
    await get().reloadActiveWorkout();
  },

  undoLastAction: async () => {
    const snap = get().lastUndo;
    if (!snap) return false;
    await snap.undo();
    set({ lastUndo: null });
    await hapticLight();
    return true;
  },

  pauseWorkout: async () => {
    const active = get().activeWorkout;
    if (!active) return;
    await workoutRepo.pauseWorkout(active.workout.id);
    await get().reloadActiveWorkout();
  },

  resumeWorkout: async () => {
    const active = get().activeWorkout;
    if (!active) return;
    await workoutRepo.resumeWorkout(active.workout.id);
    await get().reloadActiveWorkout();
  },

  discardWorkout: async () => {
    const active = get().activeWorkout;
    if (!active) return;
    await get().skipRestTimer();
    await workoutRepo.discardWorkout(active.workout.id);
    set({
      activeWorkout: null,
      currentExerciseIndex: 0,
      lastUndo: null,
      prepDurationSeconds: 0,
      restAccumulatedSeconds: 0,
    });
  },

  finishWorkout: async (feelings) => {
    const active = get().activeWorkout;
    if (!active || get().loading) return null;
    set({ loading: true });
    try {
    await get().skipRestTimer();
    const res = await workoutRepo.finishWorkout(active.workout.id, feelings);
    if (!res) return null;
    // Guardar metadata de preparación y descansos en localStorage para el resumen detallado
    try {
      localStorage.setItem(
        `tg_workout_timing_${res.workout.id}`,
        JSON.stringify({
          prepDurationSeconds: get().prepDurationSeconds,
          restAccumulatedSeconds: get().restAccumulatedSeconds,
        }),
      );
    } catch {
      // noop
    }
    await hapticSuccess();
    set({
      activeWorkout: null,
      currentExerciseIndex: 0,
      lastUndo: null,
      prepDurationSeconds: 0,
      restAccumulatedSeconds: 0,
    });
    return { workoutId: res.workout.id, summary: res.summary };
    } finally {
      set({ loading: false });
    }
  },

  startRestTimer: async (seconds, exerciseName, nextHint, setId) => {
    const settings = await storageService.getSettings();
    const now = Date.now();
    const targetEndMs = now + seconds * 1000;
    const timer: RestTimerState = {
      active: true,
      minimized: false,
      paused: false,
      pausedRemainingMs: null,
      startedAtMs: now,
      targetEndMs,
      totalSeconds: seconds,
      exerciseName,
      nextHint,
      setId,
      soundEnabled: settings.soundEnabled,
      vibrationEnabled: settings.vibrationEnabled,
    };
    set({ restTimer: timer });
    await storageService.saveRestTimer(timer);
    await scheduleRestAlert(timer);
  },

  pauseRestTimer: async () => {
    const current = get().restTimer;
    if (!current || !current.active || current.paused) return;
    const remaining = Math.max(1000, current.targetEndMs - Date.now());
    const updated: RestTimerState = {
      ...current,
      paused: true,
      pausedRemainingMs: remaining,
    };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
    await cancelRestEndNotification();
    await hapticLight();
  },

  resumeRestTimer: async () => {
    const current = get().restTimer;
    if (!current || !current.active || !current.paused) return;
    const remaining = current.pausedRemainingMs ?? 30000;
    const nextEnd = Date.now() + remaining;
    const updated: RestTimerState = {
      ...current,
      paused: false,
      pausedRemainingMs: null,
      targetEndMs: nextEnd,
    };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
    await scheduleRestAlert(updated);
    await hapticLight();
  },

  adjustRestTimer: async (deltaSeconds) => {
    const current = get().restTimer;
    if (!current || !current.active) return;
    const now = Date.now();
    if (current.paused) {
      const nextRem = Math.max(1000, (current.pausedRemainingMs ?? 15000) + deltaSeconds * 1000);
      const updated: RestTimerState = {
        ...current,
        pausedRemainingMs: nextRem,
        totalSeconds: Math.max(5, current.totalSeconds + deltaSeconds),
      };
      set({ restTimer: updated });
      await storageService.saveRestTimer(updated);
      await hapticLight();
      return;
    }
    const nextEnd = Math.max(now + 1000, current.targetEndMs + deltaSeconds * 1000);
    const nextTotal = Math.max(5, current.totalSeconds + deltaSeconds);
    const updated: RestTimerState = {
      ...current,
      targetEndMs: nextEnd,
      totalSeconds: nextTotal,
    };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
    await scheduleRestAlert(updated);
    await hapticLight();
  },

  skipRestTimer: async () => {
    const current = get().restTimer;
    if (current) {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - current.startedAtMs) / 1000));
      set((s) => ({
        restTimer: null,
        restAccumulatedSeconds: s.restAccumulatedSeconds + Math.min(elapsedSec, current.totalSeconds),
      }));
    } else {
      set({ restTimer: null });
    }
    await storageService.saveRestTimer(null);
    await cancelRestEndNotification();
  },

  toggleMinimizeRestTimer: async () => {
    const current = get().restTimer;
    if (!current) return;
    const updated = { ...current, minimized: !current.minimized };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
  },

  toggleRestSound: async () => {
    const current = get().restTimer;
    if (!current) return;
    const updated = { ...current, soundEnabled: !current.soundEnabled };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
    await storageService.saveSettings({ soundEnabled: updated.soundEnabled });
    if (!updated.paused) await scheduleRestAlert(updated);
  },

  toggleRestVibration: async () => {
    const current = get().restTimer;
    if (!current) return;
    const updated = { ...current, vibrationEnabled: !current.vibrationEnabled };
    set({ restTimer: updated });
    await storageService.saveRestTimer(updated);
    await storageService.saveSettings({ vibrationEnabled: updated.vibrationEnabled });
    if (!updated.paused) await scheduleRestAlert(updated);
  },

  handleRestTimerExpired: async () => {
    const current = get().restTimer;
    if (!current) return;
    // Con la app fuera de pantalla avisa la notificación; quitarla aquí la callaría
    const hidden = document.visibilityState === 'hidden';
    const late = Date.now() - current.targetEndMs > 3000;
    if (!hidden && !late) {
      if (current.soundEnabled) playRestCompleteBeep();
      if (current.vibrationEnabled) await hapticTimerDone();
    }
    set((s) => ({
      restTimer: null,
      restAccumulatedSeconds: s.restAccumulatedSeconds + current.totalSeconds,
    }));
    await storageService.saveRestTimer(null);
    if (!hidden) await cancelRestEndNotification();
  },
}));
