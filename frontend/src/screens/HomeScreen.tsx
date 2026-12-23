import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  Moon,
  Play,
  RefreshCw,
  Scale,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  BodyMeasurement,
  Exercise,
  Muscle,
  PersonalRecord,
  RoutineDay,
  RoutineExercise,
  TrainingPhase,
  Workout,
} from '@/types/api';
import { BrandLogo } from '@/design-system/BrandLogo';
import { Badge } from '@/design-system/Badge';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { ProgressRing } from '@/design-system/ProgressRing';
import {
  AnatomyViewer,
  BodyOrientationSelector,
  MUSCLE_DISPLAY_NAMES,
  pickPreferredOrientation,
  type BodyOrientation,
} from '@/components/anatomy';
import { BottomSheet } from '@/design-system/BottomSheet';
import { SyncBadge } from '@/components/SyncBadge';
import { useAppStore } from '@/state/useAppStore';
import { useWorkoutStore } from '@/state/useWorkoutStore';
import { catalogRepo } from '@/repositories/catalogRepo';
import { profileRepo } from '@/repositories/profileRepo';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import {
  daysUntil,
  formatDurationSeconds,
  formatLongDateEs,
  formatShortDateEs,
  getCurrentWeekDates,
  getGreetingEs,
  getIsoWeekday,
  toIsoDate,
  WEEKDAYS_ES,
} from '@/utils/dates';
import { finishedSessionFor } from '@/services/weekSessions';
import { formatRecordValue, recordLabel } from '@/utils/records';
import { formatWeight, formatWeightWithUnit, fromKg } from '@/utils/weights';

export const HomeScreen: React.FC = () => {
  const { profile, preferences, setTab, pushSubView, dataVersion } = useAppStore();
  const { activeWorkout } = useWorkoutStore();

  const [selectedWeekday, setSelectedWeekday] = useState<number>(getIsoWeekday());
  const [routineFull, setRoutineFull] = useState<RoutineFull | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [phases, setPhases] = useState<TrainingPhase[]>([]);
  const [recentPrs, setRecentPrs] = useState<PersonalRecord[]>([]);
  const [heroOrientation, setHeroOrientation] = useState<BodyOrientation>('front');
  const [anatomyModalOpen, setAnatomyModalOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const [routines, exs, ms, finished, meas, phaseList, prs] = await Promise.all([
        routineRepo.listRoutines(),
        catalogRepo.listExercises(),
        catalogRepo.listMuscles(),
        workoutRepo.listFinishedWorkouts(),
        profileRepo.listMeasurements(),
        profileRepo.listPhases(),
        workoutRepo.listRecentRecords(3),
      ]);
      const full = routines[0] ? await routineRepo.getRoutineFull(routines[0].id) : null;
      if (!mounted) return;
      setRoutineFull(full);
      setExercises(exs);
      setMuscles(ms);
      setWorkouts(finished);
      setMeasurements(meas);
      setPhases(phaseList);
      setRecentPrs(prs);
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [dataVersion, activeWorkout?.workout.id]);

  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const muscleMap = useMemo(() => new Map(muscles.map((m) => [m.id, m])), [muscles]);

  const weekDates = getCurrentWeekDates();
  const todayIso = toIsoDate();
  const todayWeekday = getIsoWeekday();
  const trainedByDate = useMemo(() => {
    const map = new Map<string, Workout>();
    workouts.forEach((w) => {
      const key = toIsoDate(new Date(w.startedAt));
      if (!map.has(key)) map.set(key, w);
    });
    return map;
  }, [workouts]);

  const sessionsThisWeek = weekDates.filter((d) => trainedByDate.has(d.isoDate)).length;
  const weeklyTarget = profile?.weeklyFrequency ?? 5;
  const weeklyProgress = Math.min(1, sessionsThisWeek / Math.max(1, weeklyTarget));

  const selectedDay: (RoutineDay & { exercises: RoutineExercise[] }) | null =
    routineFull?.days.find((d) => d.weekday === selectedWeekday) ?? routineFull?.days[0] ?? null;

  const selectedActiveExercises = useMemo(
    () => (selectedDay?.exercises ?? []).filter((e) => e.isActive),
    [selectedDay],
  );

  const selectedMuscleSlugs = useMemo(() => {
    const slugs = new Set<string>();
    for (const re of selectedActiveExercises) {
      const ex = re.exerciseId ? exMap.get(re.exerciseId) : undefined;
      const m = ex?.primaryMuscleId ? muscleMap.get(ex.primaryMuscleId) : undefined;
      if (m?.slug) slugs.add(m.slug);
    }
    return Array.from(slugs);
  }, [selectedActiveExercises, exMap, muscleMap]);

  const selectedSecondarySlugs = useMemo(() => {
    const prim = new Set(selectedMuscleSlugs);
    const sec = new Set<string>();
    if (prim.has('pecho')) {
      sec.add('deltoide_anterior');
      sec.add('triceps');
    }
    if (prim.has('espalda')) {
      sec.add('biceps');
      sec.add('deltoide_posterior');
      sec.add('antebrazo');
    }
    if (prim.has('cuadriceps') || prim.has('femorales') || prim.has('gluteos')) {
      sec.add('gluteos');
      sec.add('isquiotibiales');
      sec.add('pantorrillas');
      sec.add('abdomen');
    }
    if (prim.has('hombro')) {
      sec.add('triceps');
      sec.add('trapecio');
    }
    return Array.from(sec).filter((s) => !prim.has(s));
  }, [selectedMuscleSlugs]);

  useEffect(() => {
    setHeroOrientation(pickPreferredOrientation(selectedMuscleSlugs));
  }, [selectedWeekday, selectedMuscleSlugs.join(',')]);

  const plannedSetsCount = useMemo(
    () => selectedActiveExercises.reduce((acc, e) => acc + (e.setsMin ?? 3), 0),
    [selectedActiveExercises],
  );

  // Duración estimada SOLO a partir de sesiones reales comparables (nunca inventada)
  const estimatedMinutes = useMemo(() => {
    if (!selectedDay) return null;
    const matching = workouts.filter(
      (w) =>
        w.summary &&
        w.summary.durationSeconds > 120 &&
        (w.routineDayId === selectedDay.id ||
          w.title.toLowerCase() === selectedDay.name.toLowerCase()),
    );
    if (matching.length === 0) return null;
    const avgSec =
      matching.reduce((s, w) => s + (w.summary?.durationSeconds ?? 0), 0) / matching.length;
    return Math.round(avgSec / 60);
  }, [workouts, selectedDay]);

  const isViewingToday = selectedWeekday === todayWeekday;
  const selectedDate = weekDates.find((d) => d.weekday === selectedWeekday)?.isoDate ?? todayIso;
  // Un día ya entrenado no se vuelve a iniciar desde aquí: se ofrece ver lo que se hizo
  const completedWorkout = selectedDay && routineFull && selectedDay.weekday === selectedWeekday
    ? finishedSessionFor(selectedDay, routineFull.days, workouts)
    : trainedByDate.get(selectedDate) ?? null;
  const isRestDay = selectedDay?.intensity === 'rest';
  const isLightDay = selectedDay?.intensity === 'light';
  const isOptionalDay = selectedDay?.intensity === 'optional';

  const latestWeight = measurements.find((m) => m.weightKg !== null)?.weightKg ?? null;
  const prevWeight = measurements.filter((m) => m.weightKg !== null)[1]?.weightKg ?? null;
  const weightTrend =
    latestWeight !== null && prevWeight !== null ? Number((latestWeight - prevWeight).toFixed(2)) : null;

  const activePhase = phases.find(
    (p) => p.startDate <= todayIso && (!p.endDate || p.endDate >= todayIso),
  );
  const upcomingCut = phases.find((p) => p.type === 'definicion' && p.startDate > todayIso);

  const handleLaunchWorkout = () => {
    if (activeWorkout) {
      setTab('train');
      return;
    }
    if (completedWorkout) {
      pushSubView({ type: 'workout-detail', workoutId: completedWorkout.id });
      return;
    }
    pushSubView({
      type: 'pre-workout',
      draft: {
        title: selectedDay?.name ?? 'Entrenamiento libre',
        routineDayId: selectedDay?.id ?? null,
        routineExercises: selectedActiveExercises,
        muscleSlugs: selectedMuscleSlugs,
        estimatedMinutes,
      },
    });
  };

  const unit = preferences?.weightUnit ?? 'kg';
  const displayName = profile?.name ? `, ${profile.name}` : '';
  const selectedDayLabel = WEEKDAYS_ES[selectedWeekday - 1] ?? 'Hoy';

  return (
    <div className="px-4 pt-safe pb-nav space-y-5 animate-tg-fade">
      {/* 1 & 2. Saludo editorial + Fecha + Estado */}
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={36} />
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-[var(--tg-text-secondary)] truncate">
              {formatLongDateEs()}
            </p>
            <h1 className="font-display text-[19px] font-bold text-[var(--tg-text)] leading-tight truncate">
              {getGreetingEs()}
              {displayName}
            </h1>
          </div>
        </div>
        <SyncBadge onClick={() => pushSubView({ type: 'sync-settings' })} />
      </header>

      {/* Etapa y cuenta regresiva (envoltura limpia sin recortar etiquetas) */}
      {(activePhase || upcomingCut) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activePhase && (
            <Badge tone="accent" className="py-1">
              <Flame className="h-3 w-3 shrink-0" />
              <span>{activePhase.name}</span>
            </Badge>
          )}
          {upcomingCut && (
            <Badge tone="info" className="py-1">
              <Calendar className="h-3 w-3 shrink-0" />
              <span>
                {upcomingCut.name} · {Math.max(0, daysUntil(upcomingCut.startDate))}d
              </span>
            </Badge>
          )}
        </div>
      )}

      {/* 3. Calendario semanal interactivo */}
      <section aria-label="Calendario semanal" className="grid grid-cols-7 gap-1.5">
        {weekDates.map((d) => {
          const trained = trainedByDate.has(d.isoDate);
          const isSelected = d.weekday === selectedWeekday;
          const isSun = d.weekday === 7;
          return (
            <button
              key={d.isoDate}
              type="button"
              onClick={() => setSelectedWeekday(d.weekday)}
              className={`flex flex-col items-center py-2.5 rounded-[14px] border transition-all cursor-pointer ${
                isSelected
                  ? 'bg-[var(--tg-accent)] text-[var(--tg-accent-ink)] border-[var(--tg-accent)] shadow-[var(--tg-shadow-accent)]'
                  : d.isToday
                    ? 'bg-[var(--tg-surface-2)] text-[var(--tg-text)] border-[var(--tg-accent-border)]'
                    : trained
                      ? 'bg-[var(--tg-surface)] text-[var(--tg-text)] border-[#91D632]/40'
                      : 'bg-[var(--tg-surface)] text-[var(--tg-text-secondary)] border-[var(--tg-border)]/70'
              }`}
            >
              <span className="text-[10px] font-extrabold uppercase opacity-80">{d.label}</span>
              <span className="font-display text-[15px] font-bold tabular-nums mt-0.5">
                {d.dayNumber}
              </span>
              <span
                className={`h-1.5 w-1.5 rounded-full mt-1 ${
                  isSelected
                    ? 'bg-[#080A0C]'
                    : trained
                      ? 'bg-[#91D632]'
                      : isSun
                        ? 'bg-[#4C8DFF]/60'
                        : 'bg-[var(--tg-border)]'
                }`}
              />
            </button>
          );
        })}
      </section>

      {/* 4 & 5. Tarjeta protagonista editorial de la rutina del día */}
      {isRestDay && !activeWorkout ? (
        <Card padding="lg" className="space-y-4">
          <div className="flex items-center justify-between">
            <Badge tone="info">
              <Moon className="h-3 w-3" />
              {selectedDayLabel.toUpperCase()} · DESCANSO
            </Badge>
            <span className="text-[11px] font-bold text-[var(--tg-text-secondary)]">
              Recuperación
            </span>
          </div>
          <div>
            <h2 className="font-display text-[28px] font-bold leading-[1.05] text-[var(--tg-text)] uppercase">
              Recuperación completa
            </h2>
            <p className="text-[13px] text-[var(--tg-text-secondary)] mt-2 leading-relaxed">
              Sin presión para entrenar hoy. Prioriza sueño, hidratación y movilidad suave si te apetece.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => pushSubView({ type: 'body-log' })}>
              <Activity className="h-4 w-4 text-[var(--tg-accent)]" />
              <span>Bienestar</span>
            </Button>
            <Button variant="outline" onClick={() => setTab('routines')}>
              <span>Explorar rutinas</span>
            </Button>
          </div>
        </Card>
      ) : (
        <Card hero padding="lg" className="relative overflow-hidden">
          <div key={selectedWeekday} className="grid grid-cols-[1.08fr_0.92fr] items-center gap-2 animate-tg-fade">
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[var(--tg-accent)]">
                  {activeWorkout
                    ? 'EN PROGRESO'
                    : isViewingToday && completedWorkout
                      ? 'COMPLETADO HOY'
                      : selectedDayLabel.toUpperCase()}
                </span>
                {isLightDay && !activeWorkout && <Badge tone="warning">Ligero</Badge>}
                {isOptionalDay && !activeWorkout && <Badge tone="info">Opcional</Badge>}
                {completedWorkout && !activeWorkout && (
                  <Badge tone="success">
                    <CheckCircle2 className="h-3 w-3" />
                    Hecho
                  </Badge>
                )}
              </div>

              <h2 className="font-display text-[25px] font-bold uppercase leading-[1.03] text-[var(--tg-text)]">
                {activeWorkout ? activeWorkout.workout.title : selectedDay?.name ?? 'Entrenamiento libre'}
              </h2>

              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--tg-text-secondary)] tabular-nums flex-wrap">
                {selectedActiveExercises.length > 0 ? (
                  <>
                    <span>{selectedActiveExercises.length} ejercicios</span>
                    <span>·</span>
                    <span>{plannedSetsCount} series</span>
                  </>
                ) : (
                  <span>Sesión flexible</span>
                )}
                {estimatedMinutes && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--tg-text)]">
                      <Clock className="h-3 w-3 text-[var(--tg-accent)]" />~{estimatedMinutes} min
                    </span>
                  </>
                )}
              </div>

              {/* Etiquetas musculares sin recorte */}
              {selectedMuscleSlugs.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {selectedMuscleSlugs.slice(0, 4).map((slug) => (
                    <span
                      key={slug}
                      className="px-2 py-0.5 rounded-md bg-[var(--tg-bg)]/70 border border-[var(--tg-border)] text-[10.5px] font-bold text-[var(--tg-text)]"
                    >
                      {MUSCLE_DISPLAY_NAMES[slug] ?? slug}
                    </span>
                  ))}
                </div>
              )}

              {/* Selector rápido Frontal / Posterior sobre la propia tarjeta */}
              <div className="pt-1">
                <BodyOrientationSelector
                  value={heroOrientation}
                  onChange={setHeroOrientation}
                  showSide={false}
                  compact
                />
              </div>
            </div>

            {/* Cuerpo anatómico humano 3D protagonista de la rutina */}
            <div className="relative flex flex-col items-center">
              <AnatomyViewer
                primarySlugs={selectedMuscleSlugs}
                secondarySlugs={selectedSecondarySlugs}
                orientation={heroOrientation}
                onOrientationChange={setHeroOrientation}
                showOrientationToggle={false}
                showSide={false}
                allowZoom={false}
                interactive={false}
                onExpand={() => setAnatomyModalOpen(true)}
                heightClass="h-[222px]"
              />
            </div>
          </div>

          <div className="mt-4">
            <Button size="lg" fullWidth onClick={handleLaunchWorkout}>
              {completedWorkout && !activeWorkout
                ? <CheckCircle2 className="h-4 w-4" />
                : <Play className="h-4 w-4 fill-current" />}
              <span className="tracking-[0.04em] uppercase text-[14px]">
                {activeWorkout
                  ? 'Reanudar entrenamiento'
                  : completedWorkout
                    ? 'Ver entrenamiento'
                    : 'Comenzar entrenamiento'}
              </span>
            </Button>
          </div>

          <BottomSheet
            open={anatomyModalOpen}
            onClose={() => setAnatomyModalOpen(false)}
            title={selectedDay?.name ?? 'Anatomía de la sesión'}
            subtitle="Músculos principales (lima) y secundarios (oliva)"
            tall
          >
            <div className="space-y-3">
              <AnatomyViewer
                primarySlugs={selectedMuscleSlugs}
                secondarySlugs={selectedSecondarySlugs}
                orientation={heroOrientation}
                onOrientationChange={setHeroOrientation}
                showOrientationToggle
                showSide
                allowZoom
                interactive={false}
                heightClass="h-[380px]"
              />
              <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--tg-text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#C4FF43]" />
                  Principal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#799D38]" />
                  Secundario
                </span>
              </div>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setAnatomyModalOpen(false);
                  pushSubView({
                    type: 'muscle-map',
                    initialMuscleSlug: selectedMuscleSlugs[0] ?? 'pecho',
                  });
                }}
              >
                Explorar mapa muscular interactivo
              </Button>
            </div>
          </BottomSheet>
        </Card>
      )}

      {/* 6 & 7. Progreso semanal con anillo + Peso corporal y tendencia */}
      <div className="grid grid-cols-2 gap-3">
        <Card
          interactive
          onClick={() => pushSubView({ type: 'muscle-map' })}
          className="flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              Semana
            </span>
            <ProgressRing progress={weeklyProgress} size={40} strokeWidth={4.5}>
              <span className="font-display text-[11px] font-bold text-[var(--tg-text)] tabular-nums">
                {sessionsThisWeek}/{weeklyTarget}
              </span>
            </ProgressRing>
          </div>
          <div>
            <div className="font-display text-[19px] font-bold text-[var(--tg-text)] leading-tight tabular-nums">
              {sessionsThisWeek === 0 ? 'Sin sesiones' : `${sessionsThisWeek} ${sessionsThisWeek === 1 ? 'hecha' : 'hechas'}`}
            </div>
            <span className="text-[11px] font-semibold text-[var(--tg-accent)] mt-0.5 block">
              Ver mapa muscular →
            </span>
          </div>
        </Card>

        <Card interactive onClick={() => pushSubView({ type: 'body-log' })}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              Peso corporal
            </span>
            <Scale className="h-4 w-4 text-[var(--tg-accent)]" />
          </div>
          <div className="font-display text-[23px] font-bold text-[var(--tg-text)] tabular-nums mt-1.5">
            {latestWeight !== null ? formatWeightWithUnit(fromKg(latestWeight, unit), unit, 1) : 'Sin registro'}
          </div>
          <div className="text-[11px] font-semibold mt-1 flex items-center gap-1 tabular-nums">
            {weightTrend !== null ? (
              <>
                {weightTrend <= 0 ? (
                  <TrendingDown className="h-3.5 w-3.5 text-[#4C8DFF]" />
                ) : (
                  <TrendingUp className="h-3.5 w-3.5 text-[#91D632]" />
                )}
                <span className="text-[var(--tg-text-secondary)]">
                  {weightTrend > 0 ? '+' : ''}
                  {formatWeight(fromKg(weightTrend, unit), 1)} {unit} vs ant.
                </span>
              </>
            ) : (
              <span className="text-[var(--tg-text-secondary)]">
                {latestWeight !== null ? 'Registra tu evolución' : 'Registra tu peso real'}
              </span>
            )}
          </div>
        </Card>
      </div>

      {/* Accesos directos de alto valor */}
      <div className="grid grid-cols-3 gap-2">
        {[
          {
            label: 'Mapa muscular',
            icon: <Activity className="h-4 w-4 text-[var(--tg-accent)]" />,
            action: () => pushSubView({ type: 'muscle-map' }),
          },
          {
            label: 'Mi gimnasio',
            icon: <Building2 className="h-4 w-4 text-[#4C8DFF]" />,
            action: () => pushSubView({ type: 'my-gym' }),
          },
          {
            label: 'Rotación 4s',
            icon: <RefreshCw className="h-4 w-4 text-[#9B7BFF]" />,
            action: () => pushSubView({ type: 'rotation' }),
          },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.action}
            className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-[15px] bg-[var(--tg-surface)] border border-[var(--tg-border)] active:scale-[0.97] transition-transform cursor-pointer"
          >
            {item.icon}
            <span className="text-[11.5px] font-bold text-[var(--tg-text)]">{item.label}</span>
          </button>
        ))}
      </div>

      {/* 8. Actividad reciente */}
      {workouts.length > 0 && (
        <Card
          interactive
          onClick={() => pushSubView({ type: 'workout-detail', workoutId: workouts[0].id })}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--tg-text-secondary)]">
              Actividad reciente
            </span>
            <Sparkles className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-display text-[16px] font-bold text-[var(--tg-text)] truncate">
                {workouts[0].title}
              </div>
              <div className="text-[12px] text-[var(--tg-text-secondary)] tabular-nums mt-0.5">
                {formatShortDateEs(workouts[0].startedAt)} ·{' '}
                {workouts[0].summary ? formatDurationSeconds(workouts[0].summary.durationSeconds) : '—'} ·{' '}
                {workouts[0].summary?.completedSets ?? 0} series ·{' '}
                {Math.round(workouts[0].summary?.validVolumeKg ?? 0)} kg
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--tg-text-secondary)] shrink-0" />
          </div>
        </Card>
      )}

      {/* 9. Récords relevantes */}
      <Card>
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[var(--tg-accent)]" />
            <span className="font-display text-[15px] font-bold text-[var(--tg-text)]">
              Récords personales
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('progress')}
            className="text-[12px] font-bold text-[var(--tg-accent)] flex items-center gap-0.5 cursor-pointer"
          >
            <span>Ver progreso</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {recentPrs.length === 0 ? (
          <p className="text-[12.5px] text-[var(--tg-text-secondary)] leading-relaxed">
            Tus marcas verificadas aparecerán aquí automáticamente conforme registres series reales o importes tu historial de Hevy.
          </p>
        ) : (
          <div className="space-y-2">
            {recentPrs.map((pr) => (
              <div
                key={pr.id}
                className="flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[var(--tg-text)] truncate">
                    {exMap.get(pr.exerciseId)?.name ?? 'Ejercicio'}
                  </div>
                  <div className="text-[11px] text-[var(--tg-text-secondary)]">
                    {recordLabel(pr.recordType)} · {formatShortDateEs(pr.achievedAt)}
                  </div>
                </div>
                <span className="font-display text-[15px] font-bold text-[var(--tg-accent)] tabular-nums shrink-0 ml-2">
                  {formatRecordValue(pr.recordType, pr.value)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
