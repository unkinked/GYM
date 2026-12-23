import { LiveCoach } from '@/components/TrueCoach';
import { SensationSheet } from '@/components/SensationSheet';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Dumbbell,
  Focus,
  Info,
  Link2,
  List,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Timer,
  Trash2,
  Undo2,
  X,
  CheckCircle2,
} from 'lucide-react';
import type { Equipment, Exercise, Muscle, RoutineExercise, SetType, Workout, WorkoutSet } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { BottomSheet } from '@/design-system/BottomSheet';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ConfirmDialog } from '@/design-system/ConfirmDialog';
import { ExerciseIllustration } from '@/design-system/ExerciseIllustration';
import { Input } from '@/design-system/Input';
import { ExerciseSwapSheet } from '@/components/ExerciseSwapSheet';
import { ExerciseMediaPlayer } from '@/components/exercise-media/ExerciseMediaPlayer';
import { TechniqueGuideSheet } from '@/components/TechniqueGuideSheet';
import { SetNumberInput } from '@/components/SetNumberInput';
import { WeightPickerSheet, type WeightSelectionResult } from '@/components/WeightPickerSheet';
import { catalogRepo } from '@/repositories/catalogRepo';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { finishedSessionFor } from '@/services/weekSessions';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { useDraft } from '@/utils/useDraft';
import { formatDurationSeconds, getIsoWeekday, normalizeText, WEEKDAYS_ES } from '@/utils/dates';
import { pendingWrites } from '@/utils/serial';
import { formatWeight, kgToLb, lbToKg } from '@/utils/weights';

const SET_TYPE_META: Record<SetType, { short: string; label: string; color: string }> = {
  normal: { short: '', label: 'Normal', color: 'text-[var(--tg-text)]' },
  warmup: { short: 'C', label: 'Aproximación', color: 'text-[#4C8DFF]' },
  failure: { short: 'F', label: 'Al fallo', color: 'text-[#FFAD42]' },
  drop: { short: 'D', label: 'Drop set', color: 'text-[var(--tg-accent)]' },
  failed_attempt: { short: 'X', label: 'Intento fallido', color: 'text-[#FF5C65]' },
  skipped: { short: '—', label: 'Omitida', color: 'text-[var(--tg-text-muted)]' },
};

const SET_TYPE_ORDER: SetType[] = [
  'normal',
  'warmup',
  'failure',
  'drop',
  'failed_attempt',
  'skipped',
];

/** Cargas que no necesitan un peso escrito para tener sentido. */
const LOAD_WITHOUT_WEIGHT = new Set(['bodyweight', 'bodyweight_plus', 'machine_level', 'time_distance', 'band', 'unknown']);
const isTimed = (ex: Exercise | null) => ['time', 'time_distance', 'weight_time'].includes(ex?.trackingMode ?? '');

const ExerciseNoteInput: React.FC<{ notes: string; onSave: (notes: string) => void }> = ({ notes, onSave }) => {
  const draft = useDraft(notes, (text) => {
    if (text !== notes) onSave(text);
    return true;
  });
  return <Input placeholder="Nota rápida para este ejercicio hoy..." {...draft} />;
};

export const WorkoutScreen: React.FC = () => {
  const { preferences, settings, updateSettings, pushSubView, showToast, bumpDataVersion } =
    useAppStore();
  const {
    activeWorkout,
    currentExerciseIndex,
    lastUndo,
    restTimer,
    loading: starting,
    startFromRoutineDay,
    startEmptyWorkout,
    setCurrentExerciseIndex,
    updateSet,
    toggleCompleteSet,
    addSet,
    duplicateSet,
    markFailedAttempt,
    deleteSet,
    addExercise,
    replaceExercise,
    stopExerciseForDiscomfort,
    updateExerciseNotes,
    undoLastAction,
    pauseWorkout,
    resumeWorkout,
    discardWorkout,
    finishWorkout,
    startRestTimer,
  } = useWorkoutStore();

  const [nowMs, setNowMs] = useState(Date.now());
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [routineFull, setRoutineFull] = useState<RoutineFull | null>(null);
  const [routineExMap, setRoutineExMap] = useState<Map<string, RoutineExercise>>(new Map());
  const [prevSetsMap, setPrevSetsMap] = useState<Map<string, WorkoutSet[]>>(new Map());
  const [machineSetupHint, setMachineSetupHint] = useState<string>('');
  const [finished, setFinished] = useState<Workout[]>([]);
  const dataVersion = useAppStore((s) => s.dataVersion);

  useEffect(() => {
    let mounted = true;
    void workoutRepo.listFinishedWorkouts().then((list) => { if (mounted) setFinished(list); });
    return () => { mounted = false; };
  }, [dataVersion, activeWorkout?.workout.id]);

  // Sheets y diálogos
  const [weightPickerCtx, setWeightPickerCtx] = useState<{ set: WorkoutSet; ex: Exercise } | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);
  const [sensationFor, setSensationFor] = useState<string | null>(null);
  const [tipsEx, setTipsEx] = useState<Exercise | null>(null);
  const [inlineDemoOpen, setInlineDemoOpen] = useState(false);
  const [addExOpen, setAddExOpen] = useState(false);
  const [addExSearch, setAddExSearch] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [expandedSetActionsId, setExpandedSetActionsId] = useState<string | null>(null);

  // Sensaciones al finalizar
  const [energy, setEnergy] = useState<number | null>(null);
  const [fatigue, setFatigue] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<number | null>(null);
  const [workoutNotes, setWorkoutNotes] = useState('');
  useEffect(() => {
    setEnergy(null);
    setFatigue(null);
    setDifficulty(null);
  }, [activeWorkout?.workout.id]);
  const [finishing, setFinishing] = useState(false);
  const [incompleteSet, setIncompleteSet] = useState<{ weId: string; ex: Exercise; set: WorkoutSet; missing: 'weight' | 'reps' } | null>(null);

  // Gestos táctiles (swipe horizontal para cambiar de ejercicio en Modo Enfoque)
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Mantener pantalla encendida solo durante entrenamientos activos cuando el dispositivo lo permite
  useEffect(() => {
    if (!activeWorkout || activeWorkout.workout.status !== 'in_progress' || !settings.keepScreenAwake) {
      return;
    }
    let sentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      void nav.wakeLock
        .request('screen')
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
    }
    return () => {
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [activeWorkout?.workout.id, activeWorkout?.workout.status, settings.keepScreenAwake]);

  useEffect(() => {
    const load = async () => {
      const [exList, mList, eqList, routines] = await Promise.all([
        catalogRepo.listExercises(),
        catalogRepo.listMuscles(),
        catalogRepo.listEquipment(),
        routineRepo.listRoutines(),
      ]);
      setExercises(exList);
      setMuscles(mList);
      setEquipment(eqList);
      if (routines[0]) {
        const rf = await routineRepo.getRoutineFull(routines[0].id);
        setRoutineFull(rf);
        if (rf) {
          const reMap = new Map<string, RoutineExercise>();
          rf.days.forEach((d) => d.exercises.forEach((e) => reMap.set(e.id, e)));
          setRoutineExMap(reMap);
        }
      }
    };
    void load();
  }, [activeWorkout?.workout.id]);

  const exercisesKey = activeWorkout?.exercises.map((e) => `${e.id}:${e.exerciseId}:${e.machineId}`).join(',') ?? '';

  useEffect(() => {
    if (!activeWorkout) return;
    const loadPrev = async () => {
      const nextMap = new Map<string, WorkoutSet[]>();
      for (const we of activeWorkout.exercises) {
        const prev = await workoutRepo.getPreviousExerciseSets(
          we.exerciseId,
          activeWorkout.workout.id,
          we.machineId,
        );
        nextMap.set(we.id, prev);
      }
      setPrevSetsMap(nextMap);
    };
    void loadPrev();
  }, [activeWorkout?.workout.id, exercisesKey]);

  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const muscleMap = useMemo(() => new Map(muscles.map((m) => [m.id, m])), [muscles]);
  const equipMap = useMemo(() => new Map(equipment.map((e) => [e.id, e])), [equipment]);

  const currentWe = activeWorkout?.exercises[currentExerciseIndex] ?? null;
  const currentExercise = currentWe ? exMap.get(currentWe.exerciseId) ?? null : null;
  const currentRoutineEx = currentWe?.routineExerciseId
    ? routineExMap.get(currentWe.routineExerciseId) ?? null
    : null;

  useEffect(() => {
    if (!currentExercise) {
      setMachineSetupHint('');
      return;
    }
    void catalogRepo.getNote(currentExercise.id).then((n) => {
      setMachineSetupHint(n?.machineSetup ?? n?.personalNote ?? '');
    });
  }, [currentExercise?.id]);

  // ------------------------------------------------------------------
  // MODO LANZADOR (sin entrenamiento activo)
  // ------------------------------------------------------------------
  if (!activeWorkout) {
    const todayWeekday = getIsoWeekday();
    const todayDay = routineFull?.days.find((d) => d.weekday === todayWeekday) ?? null;

    const doneFor = (day: { id: string; weekday: number | null }) =>
      finishedSessionFor(day, routineFull?.days ?? [], finished);
    const todayDone = todayDay ? doneFor(todayDay) : null;

    const launchWithPrep = (
      title: string,
      routineDayId: string | null,
      routineExercises: RoutineExercise[],
    ) => {
      const activeExs = routineExercises.filter((e) => e.isActive);
      const slugs = Array.from(
        new Set(
          activeExs
            .map((re) => {
              const ex = re.exerciseId ? exMap.get(re.exerciseId) : undefined;
              return ex?.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId)?.slug : null;
            })
            .filter((s): s is string => Boolean(s)),
        ),
      );
      pushSubView({
        type: 'pre-workout',
        draft: {
          title,
          routineDayId,
          routineExercises: activeExs,
          muscleSlugs: slugs,
          estimatedMinutes: null,
        },
      });
    };

    return (
      <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
        <header className="pt-1">
          <h1 className="font-display text-[26px] font-bold text-[var(--tg-text)]">Entrenar</h1>
          <p className="text-[12.5px] text-[var(--tg-text-secondary)]">
            Preparación guiada, calentamiento o acceso directo 100% sin conexión
          </p>
        </header>

        {todayDay && todayDay.intensity !== 'rest' && (
          <Card hero padding="lg">
            <Badge tone={todayDone ? 'success' : 'accent'}>
              {todayDone ? 'Hecho' : 'Recomendado hoy'} · {WEEKDAYS_ES[todayWeekday - 1]}
            </Badge>
            <h2 className="font-display text-[23px] font-bold uppercase text-[var(--tg-text)] mt-2">
              {todayDay.name}
            </h2>
            <p className="text-[12px] text-[var(--tg-text-secondary)] mt-1">
              {todayDay.exercises.filter((e) => e.isActive).length} ejercicios activos programados
            </p>
            {todayDone ? (
              <Button
                size="lg"
                fullWidth
                className="mt-4"
                onClick={() => pushSubView({ type: 'workout-detail', workoutId: todayDone.id })}
              >
                <span>Ver entrenamiento</span>
              </Button>
            ) : (
            <div className="grid grid-cols-1 gap-2 mt-4">
              <Button
                size="lg"
                fullWidth
                loading={starting}
                onClick={() =>
                  void startFromRoutineDay(
                    todayDay.name,
                    todayDay.id,
                    todayDay.exercises.filter((e) => e.isActive),
                  )
                }
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Comenzar {todayDay.name}</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => launchWithPrep(todayDay.name, todayDay.id, todayDay.exercises)}
              >
                <span>Con calentamiento guiado (5–10 min)</span>
              </Button>
            </div>
            )}
          </Card>
        )}

        <Button
          variant="secondary"
          size="lg"
          fullWidth
          disabled={starting}
          onClick={() => void startEmptyWorkout('Entrenamiento libre')}
        >
          <Plus className="h-5 w-5 text-[var(--tg-accent)]" />
          <span>Iniciar entrenamiento libre</span>
        </Button>

        {routineFull && (
          <div className="space-y-2.5">
            <h3 className="text-[12px] font-extrabold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              Días de {routineFull.routine.name}
            </h3>
            {routineFull.days
              .filter((d) => d.intensity !== 'rest')
              .map((day) => {
                const count = day.exercises.filter((e) => e.isActive).length;
                const done = doneFor(day);
                return (
                  <Card
                    key={day.id}
                    interactive
                    padding="sm"
                    onClick={() => done
                      ? pushSubView({ type: 'workout-detail', workoutId: done.id })
                      : launchWithPrep(day.name, day.id, day.exercises)}
                    className="flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="text-[10.5px] font-extrabold text-[var(--tg-accent)] uppercase">
                        {day.weekday ? WEEKDAYS_ES[day.weekday - 1] : 'Día'}
                      </span>
                      <div className="font-display text-[15px] font-bold text-[var(--tg-text)] truncate">
                        {day.name}
                      </div>
                      <div className="text-[11px] text-[var(--tg-text-secondary)]">
                        {done ? 'Hecho esta semana · Ver entrenamiento' : `${count} ejercicios activos`}
                      </div>
                    </div>
                    <div className="h-9 w-9 rounded-[11px] bg-[var(--tg-accent-soft)] text-[var(--tg-accent)] flex items-center justify-center shrink-0">
                      {done ? <CheckCircle2 className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                    </div>
                  </Card>
                );
              })}
          </div>
        )}
      </div>
    );
  }

  // ------------------------------------------------------------------
  // MODO SESIÓN ACTIVA (MODO ENFOQUE + MODO LISTA)
  // ------------------------------------------------------------------
  const w = activeWorkout.workout;
  const viewMode = settings.workoutViewMode;
  const pausedExtra = w.pausedAt
    ? Math.max(0, Math.floor((nowMs - new Date(w.pausedAt).getTime()) / 1000))
    : 0;
  const elapsedSeconds = Math.max(
    0,
    Math.floor((nowMs - new Date(w.startedAt).getTime()) / 1000) - w.pausedSeconds - pausedExtra,
  );

  const totalCompletedSets = activeWorkout.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.completed).length,
    0,
  );
  const totalPlannedSets = activeWorkout.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  const globalPct = Math.round((totalCompletedSets / Math.max(1, totalPlannedSets)) * 100);

  const getRestSecondsFor = (weId: string, ex: Exercise | null) => {
    const we = activeWorkout.exercises.find((e) => e.id === weId);
    const re = we?.routineExerciseId ? routineExMap.get(we.routineExerciseId) : undefined;
    return (
      re?.restSeconds ??
      (ex?.loadType === 'barbell'
        ? (preferences?.restHeavySeconds ?? 150)
        : (preferences?.restNormalSeconds ?? 90))
    );
  };

  const defaultRestSeconds = currentWe ? getRestSecondsFor(currentWe.id, currentExercise) : 90;

  const supersetPeers = currentWe?.supersetGroup
    ? activeWorkout.exercises
        .map((e, i) => ({ e, i }))
        .filter((x) => x.e.supersetGroup === currentWe.supersetGroup)
    : [];
  const isFirstOfSuperset = supersetPeers.length > 1 && supersetPeers[0].e.id === currentWe?.id;
  const nextSupersetPeerIdx = isFirstOfSuperset ? supersetPeers[1].i : null;

  const handleToggleSet = async (weId: string, ex: Exercise | null, set: WorkoutSet, confirmed = false) => {
    if (!set.completed && ex && !confirmed) {
      // Lo recién escrito puede estar guardándose todavía
      await pendingWrites();
      const fresh = useWorkoutStore.getState().activeWorkout?.exercises
        .find((e) => e.id === weId)?.sets.find((s) => s.id === set.id) ?? set;
      const missing = fresh.weightValue === null && !LOAD_WITHOUT_WEIGHT.has(fresh.loadType)
        ? 'weight' as const
        : !fresh.reps && !isTimed(ex) ? 'reps' as const : null;
      if (missing) {
        setIncompleteSet({ weId, ex, set: fresh, missing });
        return;
      }
    }
    const exName = ex?.name ?? 'Ejercicio';
    const restSec = getRestSecondsFor(weId, ex);
    const completing = !set.completed;
    const isThisFirstSuperset = weId === currentWe?.id && isFirstOfSuperset;
    const shouldStartTimer = completing && !isThisFirstSuperset && restSec > 0;

    const we = activeWorkout.exercises.find((e) => e.id === weId);
    const nextUnfinishedIdx = we?.sets.findIndex((s) => s.id !== set.id && !s.completed) ?? -1;
    const nextHint =
      nextUnfinishedIdx >= 0
        ? `Serie ${nextUnfinishedIdx + 1} · ${exName}`
        : activeWorkout.exercises[currentExerciseIndex + 1]
          ? exMap.get(activeWorkout.exercises[currentExerciseIndex + 1].exerciseId)?.name
          : 'Última serie';

    await toggleCompleteSet(set.id, exName, restSec, shouldStartTimer, nextHint);

    // Al cerrar la última serie, el avatar pregunta qué músculos se sintieron
    if (completing && nextUnfinishedIdx < 0) setSensationFor(weId);

    if (completing && isThisFirstSuperset && nextSupersetPeerIdx !== null) {
      setCurrentExerciseIndex(nextSupersetPeerIdx);
      showToast('Biserie: pasa al ejercicio compañero y descansa al completar ambos.', 'info');
    }
  };

  const handleApplyWeight = async (res: WeightSelectionResult) => {
    if (!weightPickerCtx) return;
    await updateSet(
      weightPickerCtx.set.id,
      {
        weightValue: res.weightValue,
        weightUnit: res.weightUnit,
        weightKg: res.weightKg,
        loadType: res.loadType,
        weightEntryMode: res.weightEntryMode,
        machineLevel: res.machineLevel,
        bodyweightKg: res.bodyweightKg,
        assistKg: res.assistKg,
        addedKg: res.addedKg,
      },
      'Peso actualizado',
    );
  };

  const handleFinishConfirm = async () => {
    const meta = {
      energy,
      fatigue,
      difficulty,
      notes: workoutNotes.trim() || null,
    };

    if (settings.cooldownEnabled) {
      const workedSlugs = Array.from(
        new Set(
          activeWorkout.exercises
            .map((we) => {
              const ex = exMap.get(we.exerciseId);
              return ex?.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId)?.slug : null;
            })
            .filter((s): s is string => Boolean(s)),
        ),
      );
      setFinishOpen(false);
      pushSubView({
        type: 'cooldown',
        workoutTitle: w.title,
        muscleSlugs: workedSlugs,
        onFinishMeta: meta,
      });
      return;
    }

    setFinishing(true);
    try {
      const res = await finishWorkout(meta);
      setFinishOpen(false);
      if (res) {
        bumpDataVersion();
        pushSubView({ type: 'workout-summary', workoutId: res.workoutId });
      }
    } finally {
      setFinishing(false);
    }
  };

  const formatSetWeightLabel = (s: WorkoutSet): { main: string; sub?: string } => {
    if (s.loadType === 'machine_level' && s.machineLevel !== null) {
      return { main: `Niv. ${s.machineLevel}` };
    }
    if (s.loadType === 'bodyweight') return { main: 'Corp.' };
    if (s.loadType === 'bodyweight_plus') {
      return { main: `+${formatWeight(s.weightValue ?? 0, 2)} ${s.weightUnit ?? 'kg'}` };
    }
    if (s.loadType === 'assisted') {
      return { main: `-${formatWeight(s.weightValue ?? 0, 2)} ${s.weightUnit ?? 'kg'}` };
    }
    if (s.loadType === 'unknown') return { main: 'Desc.' };
    if (s.weightValue === null) return { main: 'Peso' };
    const unit = s.weightUnit ?? 'kg';
    const sub = settings.showDualUnits
      ? unit === 'lb'
        ? `${formatWeight(lbToKg(s.weightValue), 1)} kg`
        : `${formatWeight(kgToLb(s.weightValue), 0)} lb`
      : undefined;
    return { main: `${formatWeight(s.weightValue, 2)} ${unit}`, sub };
  };

  const renderSetRow = (
    weId: string,
    ex: Exercise,
    s: WorkoutSet,
    idx: number,
    prev?: WorkoutSet,
  ) => {
    const prevText =
      prev && prev.weightValue !== null && prev.reps !== null
        ? `${formatWeight(prev.weightValue, 2)}×${prev.reps}`
        : '—';
    const typeMeta = SET_TYPE_META[s.setType];
    const wLabel = formatSetWeightLabel(s);
    const actionsOpen = expandedSetActionsId === s.id;

    return (
      <div key={s.id} className="space-y-1">
        <div
          className={`grid grid-cols-[30px_46px_minmax(66px,1fr)_48px_40px_40px] items-center gap-1 rounded-[14px] p-1.5 border transition-colors ${
            s.completed
              ? 'bg-[var(--tg-accent-soft)] border-[var(--tg-accent-border)]'
              : s.setType === 'failed_attempt'
                ? 'bg-[#FF5C65]/10 border-[#FF5C65]/35'
                : 'bg-[var(--tg-surface-2)] border-[var(--tg-border)]/80'
          }`}
        >
          {/* Número y tipo de serie (toca para acciones rápidas de serie) */}
          <button
            type="button"
            onClick={() => setExpandedSetActionsId(actionsOpen ? null : s.id)}
            className={`h-10 rounded-[10px] bg-[var(--tg-surface)] font-display font-bold text-[13px] tabular-nums flex items-center justify-center cursor-pointer ${typeMeta.color}`}
            title="Acciones de serie (tipo, duplicar, fallo, borrar)"
          >
            {typeMeta.short || idx + 1}
          </button>

          {/* Anterior (toca para copiar) */}
          <button
            type="button"
            onClick={() => {
              if (prev && prev.weightValue !== null) {
                void updateSet(
                  s.id,
                  {
                    weightValue: prev.weightValue,
                    weightUnit: prev.weightUnit ?? 'kg',
                    reps: prev.reps,
                  },
                  'Copiado rendimiento anterior',
                );
              }
            }}
            className="text-[11px] font-semibold text-[var(--tg-text-secondary)] tabular-nums text-left truncate px-0.5 cursor-pointer"
          >
            {prevText}
          </button>

          {/* Selector de peso */}
          <button
            type="button"
            onClick={() => setWeightPickerCtx({ set: s, ex })}
            className="h-10 rounded-[10px] bg-[var(--tg-surface)] border border-[var(--tg-border)] px-1.5 flex flex-col items-center justify-center leading-tight cursor-pointer active:border-[var(--tg-accent)]"
          >
            <span className="text-[13px] font-extrabold text-[var(--tg-text)] tabular-nums truncate max-w-full">
              {wLabel.main}
            </span>
            {wLabel.sub && (
              <span className="text-[9px] font-semibold text-[var(--tg-text-muted)] tabular-nums">
                {wLabel.sub}
              </span>
            )}
          </button>

          {/* Reps */}
          <SetNumberInput
            key={isTimed(ex) ? 'min' : 'reps'}
            label={`${isTimed(ex) ? 'Minutos' : 'Repeticiones'} serie ${idx + 1}`}
            value={isTimed(ex) ? (s.durationSeconds === null ? null : Number((s.durationSeconds / 60).toFixed(2))) : s.reps}
            max={isTimed(ex) ? 600 : 500}
            integer={!isTimed(ex)}
            placeholder={isTimed(ex) ? 'min' : '0'}
            onSave={(n) => void updateSet(s.id, isTimed(ex) ? { durationSeconds: n === null ? null : Math.round(n * 60) } : { reps: n })}
            className="h-10 w-full rounded-[10px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-center font-display text-[15px] font-bold text-[var(--tg-text)] tabular-nums focus:outline-none focus:border-[var(--tg-accent)]"
          />

          {/* RIR */}
          <SetNumberInput
            label={`RIR serie ${idx + 1}`}
            value={s.rir}
            max={10}
            placeholder="—"
            onSave={(n) => void updateSet(s.id, { rir: n })}
            className="h-10 w-full rounded-[10px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-center text-[13px] font-bold text-[var(--tg-text-secondary)] tabular-nums focus:outline-none focus:border-[var(--tg-accent)]"
          />

          {/* Completar serie */}
          <button
            type="button"
            onClick={() => void handleToggleSet(weId, ex, s)}
            aria-label={`Completar serie ${idx + 1}`}
            className={`h-10 w-full rounded-[10px] flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
              s.completed
                ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)]'
                : 'bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[var(--tg-text-secondary)]'
            }`}
          >
            <Check className="h-5 w-5 stroke-[2.8]" />
          </button>
        </div>

        {/* Acciones rápidas de la serie (Duplicar, Intento fallido, Cambiar tipo, Eliminar) */}
        {actionsOpen && (
          <div className="flex items-center gap-1.5 px-1.5 py-1.5 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] animate-tg-fade">
            <button
              type="button"
              onClick={() => {
                const nextIdx = (SET_TYPE_ORDER.indexOf(s.setType) + 1) % SET_TYPE_ORDER.length;
                void updateSet(s.id, { setType: SET_TYPE_ORDER[nextIdx] });
              }}
              className="flex-1 py-1.5 px-2 rounded-lg bg-[var(--tg-surface-2)] text-[11px] font-bold text-[var(--tg-text)] cursor-pointer"
            >
              Tipo: {typeMeta.label}
            </button>
            <button
              type="button"
              onClick={() => {
                void duplicateSet(weId, s.id);
                setExpandedSetActionsId(null);
              }}
              className="py-1.5 px-2.5 rounded-lg bg-[var(--tg-surface-2)] text-[11px] font-bold text-[var(--tg-accent)] inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              Duplicar
            </button>
            <button
              type="button"
              onClick={() => {
                void markFailedAttempt(s.id);
                setExpandedSetActionsId(null);
                showToast('Intento fallido registrado (excluido del volumen efectivo).', 'warning');
              }}
              className="py-1.5 px-2.5 rounded-lg bg-[#FF5C65]/15 text-[11px] font-bold text-[#FF5C65] inline-flex items-center gap-1 cursor-pointer"
            >
              <AlertOctagon className="h-3 w-3" />
              Fallido
            </button>
            <button
              type="button"
              onClick={() => {
                void deleteSet(s.id);
                setExpandedSetActionsId(null);
              }}
              className="p-1.5 rounded-lg text-[#FF5C65] cursor-pointer"
              aria-label="Borrar serie"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const prevSets = currentWe ? (prevSetsMap.get(currentWe.id) ?? []) : [];
  const nextPendingSet = currentWe?.sets.find((s) => !s.completed && s.setType !== 'skipped') ?? null;
  const currentTechLevel = currentExercise
    ? (settings.exerciseTechniqueLevels[currentExercise.id] ?? settings.defaultTechniqueLevel)
    : 'summary';

  return (
    <div
      // Con el temporizador abierto se deja sitio para poder subir la botonera por encima
      className={`px-4 pt-safe space-y-3.5 animate-tg-fade ${restTimer && !restTimer.minimized ? 'pb-[340px]' : 'pb-[160px]'}`}
      onTouchStart={(e) => {
        // Las hojas abiertas son portales: sus toques llegan aquí, pero no están dentro de esta pantalla
        const target = e.target as HTMLElement;
        const usable = e.currentTarget.contains(target) && !target.closest('input, select, .overflow-x-auto');
        touchStart.current = usable && e.touches[0] ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      }}
      onTouchEnd={(e) => {
        const from = touchStart.current;
        const to = e.changedTouches[0];
        touchStart.current = null;
        if (viewMode !== 'focus' || !from || !to) return;
        const delta = to.clientX - from.x;
        if (Math.abs(delta) > 75 && Math.abs(delta) > 1.5 * Math.abs(to.clientY - from.y)) {
          if (delta < 0 && currentExerciseIndex < activeWorkout.exercises.length - 1) {
            setCurrentExerciseIndex(currentExerciseIndex + 1);
          } else if (delta > 0 && currentExerciseIndex > 0) {
            setCurrentExerciseIndex(currentExerciseIndex - 1);
          }
        }
      }}
    >
      {/* Cabecera pegajosa con progreso global y cambio Enfoque/Lista */}
      <header className="sticky top-0 z-20 -mx-4 px-4 pt-2 pb-2.5 bg-[var(--tg-bg)]/95 backdrop-blur-md border-b border-[var(--tg-border)]/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-[15px] font-bold text-[var(--tg-text)] truncate">
                {w.title}
              </span>
              {w.status === 'paused' && <Badge tone="warning">Pausa</Badge>}
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--tg-text-secondary)] tabular-nums mt-0.5">
              <span className="inline-flex items-center gap-1 text-[var(--tg-accent)] font-bold">
                <Clock className="h-3.5 w-3.5" />
                {formatDurationSeconds(elapsedSeconds)}
              </span>
              <span>
                {totalCompletedSets}/{totalPlannedSets} ser ({globalPct}%)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Selector Modo Enfoque / Modo Lista */}
            <button
              type="button"
              onClick={() =>
                void updateSettings({
                  workoutViewMode: viewMode === 'focus' ? 'list' : 'focus',
                })
              }
              aria-label={viewMode === 'focus' ? 'Cambiar a modo lista' : 'Cambiar a modo enfoque'}
              title={viewMode === 'focus' ? 'Modo Lista' : 'Modo Enfoque'}
              className="h-9 px-2.5 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[11px] font-bold text-[var(--tg-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              {viewMode === 'focus' ? (
                <>
                  <List className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>Lista</span>
                </>
              ) : (
                <>
                  <Focus className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>Enfoque</span>
                </>
              )}
            </button>

            {lastUndo && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await undoLastAction();
                  if (ok) showToast(`Deshecho: ${lastUndo.label}`, 'info');
                }}
                aria-label="Deshacer última acción"
                className="h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[var(--tg-accent)] flex items-center justify-center cursor-pointer"
              >
                <Undo2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void (w.status === 'paused' ? resumeWorkout() : pauseWorkout())}
              aria-label={w.status === 'paused' ? 'Reanudar' : 'Pausar'}
              className="h-9 w-9 rounded-[11px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[var(--tg-text)] flex items-center justify-center cursor-pointer"
            >
              {w.status === 'paused' ? (
                <Play className="h-4 w-4 fill-current" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
            </button>

            <Button size="sm" onClick={() => setFinishOpen(true)}>
              Finalizar
            </Button>
          </div>
        </div>

        {/* Barra de progreso global */}
        <div className="h-1 w-full rounded-full bg-[var(--tg-surface-3)] overflow-hidden">
          <div
            className="h-full bg-[var(--tg-accent)] transition-all duration-300"
            style={{ width: `${globalPct}%` }}
          />
        </div>

        {/* Strip limpio de ejercicios en Modo Enfoque (sin truncar nombres a mitad de palabra) */}
        {viewMode === 'focus' && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            {activeWorkout.exercises.map((we, idx) => {
              const done = we.sets.length > 0 && we.sets.every((s) => s.completed);
              const active = idx === currentExerciseIndex;
              const exName = exMap.get(we.exerciseId)?.name ?? `Ejercicio ${idx + 1}`;
              return (
                <button
                  key={we.id}
                  type="button"
                  title={exName}
                  aria-label={`${idx + 1}. ${exName}`}
                  onClick={() => {
                    setCurrentExerciseIndex(idx);
                    setInlineDemoOpen(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-bold border whitespace-nowrap flex items-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)] max-w-[210px]'
                      : done
                        ? 'bg-[#91D632]/15 text-[#91D632] border-[#91D632]/35'
                        : 'bg-[var(--tg-surface)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]'
                  }`}
                >
                  {we.supersetGroup && <span>[{we.supersetGroup}]</span>}
                  {done && <Check className="h-3 w-3 stroke-[3] shrink-0" />}
                  {active ? (
                    <span className="truncate">
                      {idx + 1}. {exName}
                    </span>
                  ) : (
                    <span className="tabular-nums">Ej {idx + 1}</span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setAddExOpen(true)}
              className="px-2.5 py-1.5 rounded-[10px] text-[11px] font-bold border border-dashed border-[var(--tg-border)] text-[var(--tg-accent)] whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir</span>
            </button>
          </div>
        )}
      </header>

      {/* Si no hay ejercicios aún */}
      {activeWorkout.exercises.length === 0 ? (
        <Card className="py-10 text-center space-y-3">
          <Dumbbell className="h-10 w-10 text-[var(--tg-accent)] mx-auto" />
          <h2 className="font-display text-[19px] font-bold text-[var(--tg-text)]">
            Añade tu primer ejercicio
          </h2>
          <p className="text-[13px] text-[var(--tg-text-secondary)]">
            Elige desde tu biblioteca offline para registrar series en un toque.
          </p>
          <Button onClick={() => setAddExOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Elegir ejercicio</span>
          </Button>
        </Card>
      ) : viewMode === 'list' ? (
        /* ---------------- MODO LISTA (vista global de toda la rutina) ---------------- */
        <div className="space-y-3.5">
          {activeWorkout.exercises.map((we, idx) => {
            const ex = exMap.get(we.exerciseId);
            if (!ex) return null;
            const pSets = prevSetsMap.get(we.id) ?? [];
            const doneCount = we.sets.filter((s) => s.completed).length;

            return (
              <Card key={we.id} padding="sm" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentExerciseIndex(idx);
                      void updateSettings({ workoutViewMode: 'focus' });
                    }}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    <ExerciseIllustration
                      exerciseId={ex.id}
                      muscleSlug={ex.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId)?.slug : null}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {we.supersetGroup && <Badge tone="accent">{we.supersetGroup}</Badge>}
                        <span className="font-display text-[15px] font-bold text-[var(--tg-text)] truncate">
                          {idx + 1}. {ex.name}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--tg-text-secondary)] tabular-nums">
                        {doneCount}/{we.sets.length} series completadas
                      </span>
                      {we.rotation && (
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10.5px] font-semibold text-[var(--tg-accent)]">
                            {we.rotation.kind === 'rotated'
                              ? `Rotación semana ${we.rotation.week} · sustituye a ${
                                  exMap.get(we.rotation.originalExerciseId)?.name ?? 'original'
                                }`
                              : `Rotación semana ${we.rotation.week} · combinado (${
                                  we.rotation.plannedSets ?? we.sets.length
                                } ser)`}
                          </span>
                          {we.exerciseId !== we.rotation.originalExerciseId && (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                const origName =
                                  exMap.get(we.rotation!.originalExerciseId)?.name ?? 'original';
                                void replaceExercise(
                                  we.id,
                                  we.rotation!.originalExerciseId,
                                  `Vuelto a ${origName} solo para esta sesión`,
                                ).then(() => {
                                  showToast(`Vuelto a ${origName} solo para hoy.`, 'info');
                                });
                              }}
                              className="text-[10px] font-bold underline text-[var(--tg-text-secondary)] hover:text-[var(--tg-text)] cursor-pointer"
                            >
                              Volver al original
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                  <Button variant="ghost" size="icon" onClick={() => setTipsEx(ex)} aria-label="Técnica">
                    <Info className="h-4 w-4 text-[#4C8DFF]" />
                  </Button>
                </div>

                <div className="space-y-1.5">
                  {we.sets.map((s, sIdx) => renderSetRow(we.id, ex, s, sIdx, pSets[sIdx]))}
                </div>

                <Button variant="secondary" size="sm" fullWidth onClick={() => void addSet(we.id)}>
                  <Plus className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>Añadir serie</span>
                </Button>
              </Card>
            );
          })}

          <Button variant="outline" fullWidth onClick={() => setAddExOpen(true)}>
            <Plus className="h-4 w-4 text-[var(--tg-accent)]" />
            <span>Añadir ejercicio a la sesión</span>
          </Button>
        </div>
      ) : (
        /* ---------------- MODO ENFOQUE (protagonista, una mano) ---------------- */
        currentWe &&
        currentExercise && (
          <>
            <Card padding="md" className="space-y-3">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setInlineDemoOpen((v) => !v)}
                  aria-label="Mostrar u ocultar demostración visual"
                  className="shrink-0 cursor-pointer active:scale-95 transition-transform"
                >
                  <ExerciseIllustration
                    exerciseId={currentExercise.id}
                    muscleSlug={
                      currentExercise.primaryMuscleId
                        ? muscleMap.get(currentExercise.primaryMuscleId)?.slug
                        : null
                    }
                    size="md"
                  />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge tone="neutral">
                      Ej. {currentExerciseIndex + 1}/{activeWorkout.exercises.length}
                    </Badge>
                    {currentWe.supersetGroup && (
                      <Badge tone="accent">
                        <Link2 className="h-3 w-3" />
                        Biserie {currentWe.supersetGroup}
                      </Badge>
                    )}
                    {currentRoutineEx?.repsMin && (
                      <Badge tone="info">
                        {currentRoutineEx.setsMin}×{currentRoutineEx.repsMin}-{currentRoutineEx.repsMax}
                      </Badge>
                    )}
                    {currentRoutineEx?.rirTarget !== null &&
                      currentRoutineEx?.rirTarget !== undefined && (
                        <Badge tone="violet">RIR {currentRoutineEx.rirTarget}</Badge>
                      )}
                  </div>
                  <h2 className="font-display text-[19px] font-bold text-[var(--tg-text)] leading-snug mt-1">
                    {currentExercise.name}
                  </h2>
                  {currentWe.rotation && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[10px] bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-[var(--tg-accent)] leading-tight">
                        {currentWe.rotation.kind === 'rotated'
                          ? `Rotación semana ${currentWe.rotation.week} · sustituye a ${
                              exMap.get(currentWe.rotation.originalExerciseId)?.name ?? 'original'
                            }`
                          : `Rotación semana ${currentWe.rotation.week} · combinado (${
                              currentWe.rotation.plannedSets ?? currentWe.sets.length
                            } ser · ${
                              exMap.get(currentWe.rotation.originalExerciseId)?.name ?? 'original'
                            })`}
                      </span>
                      {currentWe.exerciseId !== currentWe.rotation.originalExerciseId && (
                        <button
                          type="button"
                          onClick={async () => {
                            const origId = currentWe.rotation!.originalExerciseId;
                            const origName = exMap.get(origId)?.name ?? 'ejercicio original';
                            await replaceExercise(
                              currentWe.id,
                              origId,
                              `Vuelto a ${origName} solo para esta sesión`,
                            );
                            showToast(`Vuelto a ${origName} solo para esta sesión.`, 'info');
                          }}
                          className="shrink-0 px-2 py-1 rounded-[8px] bg-[var(--tg-surface)] border border-[var(--tg-border)] text-[10.5px] font-bold text-[var(--tg-text)] cursor-pointer active:scale-95"
                        >
                          Volver al original
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Reproductor interactivo desplegable sin salir del entrenamiento */}
              {inlineDemoOpen && (
                <ExerciseMediaPlayer
                  exercise={currentExercise}
                  primaryMuscleSlug={
                    currentExercise.primaryMuscleId
                      ? muscleMap.get(currentExercise.primaryMuscleId)?.slug ?? null
                      : null
                  }
                  showPhaseInstructions={false}
                  compact
                  minimizable
                  onMinimize={() => setInlineDemoOpen(false)}
                />
              )}

              {/* Acciones del ejercicio */}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" onClick={() => setTipsEx(currentExercise)}>
                  <Info className="h-3.5 w-3.5 text-[#4C8DFF]" />
                  <span>Demo/Guía</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void startRestTimer(defaultRestSeconds, currentExercise.name)}
                >
                  <Timer className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>{defaultRestSeconds}s</span>
                </Button>
                <Button variant="secondary" size="sm" className="col-span-2" onClick={() => setSwapOpen(true)}>
                  <RefreshCw className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                  <span>Cambiar ejercicio</span>
                </Button>
              </div>

              {/* Recomendación inline antes del ejercicio según preferencia (Completo / Resumido / Bajo demanda) */}
              {currentTechLevel !== 'on_demand' && (
                <button
                  type="button"
                  onClick={() => setTipsEx(currentExercise)}
                  className="w-full text-left rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3 py-2.5 space-y-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-[var(--tg-accent)]">
                    <span>
                      Guía rápida ({currentTechLevel === 'full' ? 'Completa' : 'Resumida'})
                    </span>
                    <span className="text-[var(--tg-text-muted)]">Ver todo →</span>
                  </div>
                  <p className="text-[12px] text-[var(--tg-text-secondary)] leading-snug">
                    {currentExercise.instructions.preparation[0]}{' '}
                    {currentTechLevel === 'full' && currentExercise.instructions.execution[0]}
                  </p>
                  {machineSetupHint && (
                    <p className="text-[11.5px] text-[var(--tg-text)] font-semibold">
                      Ajuste personal: {machineSetupHint}
                    </p>
                  )}
                </button>
              )}
            </Card>

            {preferences?.progression?.enabled !== false && <LiveCoach
              key={[currentWe.id,currentWe.exerciseId,currentWe.machineId,currentWe.discomfort].join(':')}
              w={w} entry={currentWe} exerciseName={currentExercise.name} />}
            {/* Tabla editable de series */}
            <Card padding="sm" className="space-y-2">
              <div className="grid grid-cols-[30px_46px_minmax(66px,1fr)_48px_40px_40px] gap-1 px-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--tg-text-secondary)]">
                <span className="text-center">Ser</span>
                <span>Ant.</span>
                <span className="text-center">Peso</span>
                <span className="text-center">{isTimed(currentExercise) ? 'Min' : 'Reps'}</span>
                <span className="text-center">RIR</span>
                <span className="text-center">Ok</span>
              </div>

              <div className="space-y-1.5">
                {currentWe.sets.map((s, idx) =>
                  renderSetRow(currentWe.id, currentExercise, s, idx, prevSets[idx]),
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={() => void addSet(currentWe.id)}
                >
                  <Plus className="h-4 w-4 text-[var(--tg-accent)]" />
                  <span>Añadir serie</span>
                </Button>
                {currentWe.sets.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void duplicateSet(currentWe.id, currentWe.sets[currentWe.sets.length - 1].id)
                    }
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                    <span>Duplicar</span>
                  </Button>
                )}
              </div>
            </Card>

            {currentWe.sets.some((s) => s.completed) && (
              <Button variant="secondary" fullWidth onClick={() => setSensationFor(currentWe.id)}>
                <span>¿Qué músculos sentiste?</span>
              </Button>
            )}

            <ExerciseNoteInput
              key={currentWe.id}
              notes={currentWe.notes ?? ''}
              onSave={(notes) => void updateExerciseNotes(currentWe.id, notes)}
            />

            {/* Botonera principal ergonómica para una sola mano */}
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="icon"
                disabled={currentExerciseIndex === 0}
                onClick={() => setCurrentExerciseIndex(currentExerciseIndex - 1)}
                aria-label="Ejercicio anterior"
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>

              {nextPendingSet ? (
                <Button
                  size="lg"
                  fullWidth
                  onClick={() => void handleToggleSet(currentWe.id, currentExercise, nextPendingSet)}
                >
                  <Check className="h-5 w-5 stroke-[3]" />
                  <span>
                    Completar serie{' '}
                    {currentWe.sets.findIndex((s) => s.id === nextPendingSet.id) + 1}
                  </span>
                </Button>
              ) : currentExerciseIndex < activeWorkout.exercises.length - 1 ? (
                <Button
                  size="lg"
                  fullWidth
                  onClick={() => setCurrentExerciseIndex(currentExerciseIndex + 1)}
                >
                  <span>Siguiente ejercicio</span>
                  <ChevronRight className="h-5 w-5" />
                </Button>
              ) : (
                <Button size="lg" fullWidth onClick={() => setFinishOpen(true)}>
                  <Check className="h-5 w-5" />
                  <span>Finalizar entrenamiento</span>
                </Button>
              )}

              <Button
                variant="secondary"
                size="icon"
                disabled={currentExerciseIndex >= activeWorkout.exercises.length - 1}
                onClick={() => setCurrentExerciseIndex(currentExerciseIndex + 1)}
                aria-label="Siguiente ejercicio"
              >
                <ChevronRight className="h-5 w-5" />
              </Button>
            </div>
          </>
        )
      )}

      {/* Descartar discretamente */}
      <div className="pt-1 flex justify-center">
        <button
          type="button"
          onClick={() => setDiscardOpen(true)}
          className="text-[12px] font-semibold text-[var(--tg-text-muted)] hover:text-[#FF5C65] flex items-center gap-1 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          <span>Descartar entrenamiento</span>
        </button>
      </div>

      {/* Selector de peso interactivo */}
      {weightPickerCtx && (
        <WeightPickerSheet
          open={Boolean(weightPickerCtx)}
          onClose={() => setWeightPickerCtx(null)}
          exerciseName={weightPickerCtx.ex.name}
          initialValue={weightPickerCtx.set.weightValue}
          initialUnit={weightPickerCtx.set.weightUnit ?? preferences?.weightUnit ?? 'kg'}
          initialLoadType={weightPickerCtx.set.loadType}
          initialEntryMode={weightPickerCtx.set.weightEntryMode}
          laterality={weightPickerCtx.ex.laterality}
          exerciseId={weightPickerCtx.ex.id}
          machineId={activeWorkout.exercises.find((e) => e.id === weightPickerCtx.set.workoutExerciseId)?.machineId ?? null}
          initialMachineLevel={weightPickerCtx.set.machineLevel}
          onConfirm={(res) => void handleApplyWeight(res)}
        />
      )}

      {(() => {
        const entry = activeWorkout.exercises.find((e) => e.id === sensationFor);
        const ex = entry ? exMap.get(entry.exerciseId) : undefined;
        return entry && ex && (
          <SensationSheet
            key={entry.id}
            entry={entry}
            exerciseName={ex.name}
            workoutId={w.id}
            primarySlug={ex.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId)?.slug ?? null : null}
            onClose={() => setSensationFor(null)}
            onSaved={(discomfort) => {
              setSensationFor(null);
              void useWorkoutStore.getState().reloadActiveWorkout();
              showToast(discomfort ? 'Guardado. No te propondré más peso en este ejercicio hoy.' : 'Sensaciones guardadas.', discomfort ? 'warning' : 'success');
            }}
          />
        );
      })()}

      {/* Sustitución segura en sesión */}
      {currentWe && currentExercise && (
        <ExerciseSwapSheet
          open={swapOpen}
          onClose={() => setSwapOpen(false)}
          exerciseId={currentExercise.id}
          exerciseName={currentExercise.name}
          onSelectSubstitute={(newEx, note) => {
            void replaceExercise(
              currentWe.id,
              newEx.id,
              note,
            );
            showToast(`Cambiado a ${newEx.name}.`, 'success');
          }}
          onStopForDiscomfort={(note) => {
            void stopExerciseForDiscomfort(currentWe.id);
            showToast(`Ejercicio detenido; tus series hechas se conservan. ${note}`, 'warning');
          }}
        />
      )}

      {/* Ficha técnica multinivel */}
      <TechniqueGuideSheet
        open={Boolean(tipsEx)}
        onClose={() => setTipsEx(null)}
        exercise={tipsEx}
        muscleSlug={tipsEx?.primaryMuscleId ? muscleMap.get(tipsEx.primaryMuscleId)?.slug : null}
        equipmentSlug={tipsEx?.equipmentId ? equipMap.get(tipsEx.equipmentId)?.slug : null}
      />

      {/* Añadir ejercicio */}
      <BottomSheet
        open={addExOpen}
        onClose={() => setAddExOpen(false)}
        title="Añadir ejercicio a la sesión"
        tall
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-[var(--tg-text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={addExSearch}
              onChange={(e) => setAddExSearch(e.target.value)}
              placeholder="Buscar ejercicio..."
              className="w-full h-11 pl-10 pr-4 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-[14px] text-[var(--tg-text)] focus:outline-none focus:border-[var(--tg-accent)]"
            />
          </div>
          <div className="space-y-1.5">
            {exercises
              .filter(
                (e) =>
                  !addExSearch.trim() ||
                  normalizeText(e.name).includes(normalizeText(addExSearch)),
              )
              .map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={async () => {
                    await addExercise(ex.id);
                    setAddExOpen(false);
                    setAddExSearch('');
                    showToast(`${ex.name} añadido.`, 'success');
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-3 rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] text-left cursor-pointer"
                >
                  <span className="text-[14px] font-semibold text-[var(--tg-text)]">{ex.name}</span>
                  <Plus className="h-4 w-4 text-[var(--tg-accent)]" />
                </button>
              ))}
          </div>
        </div>
      </BottomSheet>

      {/* Confirmación de finalización + sensaciones */}
      <BottomSheet
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        title="Finalizar entrenamiento"
        subtitle={`${totalCompletedSets} de ${totalPlannedSets} series · ${formatDurationSeconds(elapsedSeconds)}`}
        footer={
          totalCompletedSets === 0 ? (
            <Button
              variant="danger"
              fullWidth
              size="lg"
              onClick={() => {
                setFinishOpen(false);
                setDiscardOpen(true);
              }}
            >
              <span>Descartar sesión vacía</span>
            </Button>
          ) : (
            <Button fullWidth size="lg" loading={finishing} onClick={() => void handleFinishConfirm()}>
              <Check className="h-5 w-5" />
              <span>
                {settings.cooldownEnabled ? 'Continuar a Vuelta a la calma' : 'Guardar entrenamiento'}
              </span>
            </Button>
          )
        }
      >
        <div className="space-y-4">
          {totalCompletedSets === 0 ? (
            <p className="text-[13px] text-[#FFAD42]">
              No has marcado ninguna serie. Cierra esta ventana y pulsa ✓ en las que hiciste: sin series no hay nada que guardar.
            </p>
          ) : totalCompletedSets < totalPlannedSets && (
            <p className="text-[13px] text-[var(--tg-text-secondary)]">
              Quedan {totalPlannedSets - totalCompletedSets} series sin marcar; no contarán en tu historial.
            </p>
          )}
          {[
            { label: 'Energía', val: energy, set: setEnergy },
            { label: 'Fatiga', val: fatigue, set: setFatigue },
            { label: 'Dificultad percibida', val: difficulty, set: setDifficulty },
          ].map((item) => (
            <div key={item.label} className="space-y-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="font-semibold text-[var(--tg-text)]">{item.label}</span>
                <span className="font-display font-bold text-[var(--tg-accent)] tabular-nums">
                  {item.val == null ? 'Sin dato' : item.val + '/10'}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={item.val ?? 0}
                onChange={(e) => item.set(Number(e.target.value) || null)}
                className="w-full accent-[var(--tg-accent)]"
              />
            </div>
          ))}
          <Input
            label="Notas de la sesión (opcional)"
            placeholder="Sensaciones, técnica, recordatorios..."
            value={workoutNotes}
            onChange={(e) => setWorkoutNotes(e.target.value)}
          />
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={incompleteSet !== null}
        title={incompleteSet?.missing === 'weight' ? '¿Serie sin peso?' : '¿Serie sin repeticiones?'}
        description={
          incompleteSet?.missing === 'weight'
            ? 'No has indicado el peso. Sin él, esta serie no contará en el volumen ni en tus récords.'
            : 'No has indicado cuántas repeticiones hiciste. Sin ellas, esta serie no contará en el volumen.'
        }
        confirmLabel="Marcar así"
        cancelLabel={incompleteSet?.missing === 'weight' ? 'Poner peso' : 'Corregir'}
        onConfirm={() => {
          const p = incompleteSet;
          setIncompleteSet(null);
          if (p) void handleToggleSet(p.weId, p.ex, p.set, true);
        }}
        onCancel={() => {
          const p = incompleteSet;
          setIncompleteSet(null);
          if (p?.missing === 'weight') setWeightPickerCtx({ set: p.set, ex: p.ex });
        }}
      />

      <ConfirmDialog
        open={discardOpen}
        title="Descartar entrenamiento"
        description="Se descartará esta sesión en curso y no contará en tu historial ni estadísticas."
        confirmLabel="Descartar"
        danger
        onConfirm={async () => {
          setDiscardOpen(false);
          await discardWorkout();
          showToast('Entrenamiento descartado.', 'info');
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </div>
  );
};
