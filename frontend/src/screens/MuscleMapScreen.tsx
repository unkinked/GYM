import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Calendar, ChevronRight, Clock, Dumbbell, Star, X } from 'lucide-react';
import type { Exercise, ExerciseClassification, Muscle } from '@/types/api';
import { Badge } from '@/design-system/Badge';
import { Card } from '@/design-system/Card';
import {
  ANATOMY_REGION_BY_ID,
  MuscleInformationSheet,
  MuscleMap,
  pickPreferredOrientation,
  regionToCatalogSlugs,
  resolveSlugsToRegions,
  type AnatomyRegionId,
  type BodyOrientation,
  type MuscleRegionStats,
} from '@/components/anatomy';
import { db } from '@/persistence/db';
import { catalogRepo } from '@/repositories/catalogRepo';
import { routineRepo, type RoutineFull } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { useAppStore } from '@/state/useAppStore';
import { formatShortDateEs, WEEKDAYS_ES } from '@/utils/dates';

interface MuscleMapScreenProps {
  initialMuscleSlug?: string;
  /** Selección que se recupera al volver de la ficha de un ejercicio. */
  initialRegions?: string[];
}

export const MuscleMapScreen: React.FC<MuscleMapScreenProps> = ({
  initialMuscleSlug,
  initialRegions,
}) => {
  const { popSubView, pushSubView } = useAppStore();

  const [selectedRegions, setSelectedRegions] = useState<AnatomyRegionId[]>(() => {
    if (initialRegions) return initialRegions.filter((r): r is AnatomyRegionId => ANATOMY_REGION_BY_ID.has(r as AnatomyRegionId));
    return initialMuscleSlug ? resolveSlugsToRegions([initialMuscleSlug]).slice(0, 1) : [];
  });
  const [orientation, setOrientation] = useState<BodyOrientation>(() =>
    pickPreferredOrientation(initialRegions?.slice(-1) ?? [initialMuscleSlug ?? 'pecho']),
  );
  const [sheetOpen, setSheetOpen] = useState(false);

  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [routineFull, setRoutineFull] = useState<RoutineFull | null>(null);
  const [prefMap, setPrefMap] = useState<Map<string, ExerciseClassification>>(new Map());
  const [statsBySlug, setStatsBySlug] = useState<
    Map<string, { weeklySets: number; lastMs: number; sessions: Set<string> }>
  >(new Map());

  useEffect(() => {
    const load = async () => {
      const [mList, exList, prefs, workouts, routines] = await Promise.all([
        catalogRepo.listMuscles(),
        catalogRepo.listExercises(),
        catalogRepo.listPreferences(),
        workoutRepo.listFinishedWorkouts(),
        routineRepo.listRoutines(),
      ]);
      setMuscles(mList);
      setExercises(exList);
      setPrefMap(new Map(prefs.map((p) => [p.exerciseId, p.classification])));
      if (routines[0]) {
        setRoutineFull(await routineRepo.getRoutineFull(routines[0].id));
      }

      const mMap = new Map(mList.map((m) => [m.id, m.slug]));
      const exMap = new Map(exList.map((e) => [e.id, e]));
      const wMap = new Map(workouts.map((w) => [w.id, w]));

      const allWe = (await db.workoutExercises.toArray()).filter(
        (e) => !e.deletedAt && wMap.has(e.workoutId),
      );
      const allSets = (await db.workoutSets.toArray()).filter(
        (s) => !s.deletedAt && s.completed && s.setType !== 'warmup' && s.setType !== 'failed_attempt',
      );
      const weMap = new Map(allWe.map((e) => [e.id, e]));
      const sevenDaysAgo = Date.now() - 7 * 86400 * 1000;

      const agg = new Map<string, { weeklySets: number; lastMs: number; sessions: Set<string> }>();
      for (const s of allSets) {
        const we = weMap.get(s.workoutExerciseId);
        if (!we) continue;
        const ex = exMap.get(we.exerciseId);
        const w = wMap.get(we.workoutId);
        if (!ex?.primaryMuscleId || !w) continue;
        const slug = mMap.get(ex.primaryMuscleId);
        if (!slug) continue;

        const wMs = new Date(w.startedAt).getTime();
        const curr = agg.get(slug) ?? { weeklySets: 0, lastMs: 0, sessions: new Set() };
        if (wMs >= sevenDaysAgo) curr.weeklySets += 1;
        if (wMs > curr.lastMs) curr.lastMs = wMs;
        curr.sessions.add(w.id);
        agg.set(slug, curr);
      }

      setStatsBySlug(agg);
    };
    void load();
  }, []);

  const trainedThisWeekSlugs = useMemo(
    () =>
      Array.from(statsBySlug.entries())
        .filter(([, st]) => st.weeklySets > 0)
        .map(([slug]) => slug),
    [statsBySlug],
  );

  const selectedDefs = selectedRegions.map((r) => ANATOMY_REGION_BY_ID.get(r)).filter((d) => d !== undefined);
  const matchingCatalogSlugs = useMemo(
    () => new Set(selectedRegions.flatMap(regionToCatalogSlugs)),
    [selectedRegions],
  );

  const matchingMuscleIds = useMemo(
    () => new Set(muscles.filter((m) => matchingCatalogSlugs.has(m.slug)).map((m) => m.id)),
    [muscles, matchingCatalogSlugs],
  );

  const muscleExercises = useMemo(
    () => exercises.filter((e) => e.primaryMuscleId && matchingMuscleIds.has(e.primaryMuscleId)),
    [exercises, matchingMuscleIds],
  );

  const favoriteExercises = useMemo(
    () => muscleExercises.filter((e) => prefMap.get(e.id) === 'favorite'),
    [muscleExercises, prefMap],
  );

  const nextRoutineLabel = useMemo(() => {
    if (!routineFull) return null;
    const exIds = new Set(muscleExercises.map((e) => e.id));
    const day = routineFull.days.find((d) =>
      d.exercises.some((re) => re.isActive && re.exerciseId && exIds.has(re.exerciseId)),
    );
    if (!day) return null;
    const wd = day.weekday ? WEEKDAYS_ES[day.weekday - 1] : '';
    return wd ? `${wd} · ${day.name}` : day.name;
  }, [routineFull, muscleExercises]);

  const currentStats: MuscleRegionStats = useMemo(() => {
    let weeklySets = 0;
    // Una sesión que trabajó varios de los músculos elegidos cuenta una sola vez
    const sessions = new Set<string>();
    let lastMs = 0;
    matchingCatalogSlugs.forEach((slug) => {
      const st = statsBySlug.get(slug);
      if (!st) return;
      weeklySets += st.weeklySets;
      st.sessions.forEach((id) => sessions.add(id));
      lastMs = Math.max(lastMs, st.lastMs);
    });
    return {
      weeklySets,
      lastTrainedIso: lastMs > 0 ? new Date(lastMs).toISOString() : null,
      totalSessions: sessions.size,
      nextRoutineLabel,
    };
  }, [matchingCatalogSlugs, statsBySlug, nextRoutineLabel]);

  const toggleRegion = (regionId: AnatomyRegionId) =>
    setSelectedRegions((prev) => (prev.includes(regionId) ? prev.filter((r) => r !== regionId) : [...prev, regionId]));

  const openExercise = (exerciseId: string) => {
    // Al volver de la ficha se conserva la combinación elegida
    useAppStore.setState({ subView: { type: 'muscle-map', initialRegions: selectedRegions } });
    pushSubView({ type: 'exercise-library', initialExerciseId: exerciseId, initialMuscleIds: [...matchingMuscleIds] });
  };

  return (
    <div className="px-4 pt-safe pb-nav space-y-4 animate-tg-fade">
      <header className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => popSubView()}
          aria-label="Volver"
          className="h-10 w-10 rounded-[12px] bg-[var(--tg-surface)] border border-[var(--tg-border)] flex items-center justify-center text-[var(--tg-text)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-[21px] font-bold text-[var(--tg-text)] truncate">
            Mapa muscular anatómico
          </h1>
          <p className="text-[11px] text-[var(--tg-text-secondary)]">
            Toca uno o varios músculos para combinarlos; vuelve a tocar para quitar
          </p>
        </div>
      </header>

      <Card padding="md" className="space-y-3">
        <MuscleMap
          primarySlugs={trainedThisWeekSlugs}
          selectedRegions={selectedRegions}
          orientation={orientation}
          onOrientationChange={setOrientation}
          onSelectRegion={toggleRegion}
          showSide
          showQuickChips
          heightClass="h-[365px]"
        />

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[var(--tg-text-secondary)] pt-1 border-t border-[var(--tg-border)]/70">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#D6FF78]" />
            Seleccionado
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#C4FF43]" />
            Trabajado (7d)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#343B43] border border-[#68737F]/50" />
            Sin series recientes
          </span>
        </div>
      </Card>

      {/* Resumen visible debajo del mapa + botón para abrir ficha completa */}
      {selectedDefs.length === 0 ? (
        <Card className="text-center text-[13px] text-[var(--tg-text-secondary)]">
          Elige uno o varios músculos en el cuerpo o en los botones para ver sus series y ejercicios.
        </Card>
      ) : (
        <Card accent className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--tg-accent)]">
                {selectedDefs.length > 1 ? `${selectedDefs.length} músculos elegidos` : 'Músculo elegido'}
              </span>
              <h2 className="font-display text-[20px] font-bold text-[var(--tg-text)]">
                {selectedDefs.length === 1 ? selectedDefs[0].name : 'Selección combinada'}
              </h2>
            </div>
            <Badge tone={currentStats.weeklySets > 0 ? 'accent' : 'neutral'}>
              {currentStats.weeklySets} series (7d)
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {selectedDefs.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-label={`Quitar ${d.name}`}
                onClick={() => toggleRegion(d.id)}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--tg-accent-soft)] border border-[var(--tg-accent-border)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--tg-accent)] cursor-pointer"
              >
                {d.shortName}
                <X className="h-3 w-3" />
              </button>
            ))}
            {selectedDefs.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedRegions([])}
                className="px-2 py-1 text-[11.5px] font-bold text-[var(--tg-text-secondary)] cursor-pointer"
              >
                Quitar todos
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-text-secondary)]">
                <Calendar className="h-3.5 w-3.5 text-[#4C8DFF]" />
                <span>Última sesión</span>
              </div>
              <div className="text-[15px] font-bold text-[var(--tg-text)] mt-1 tabular-nums">
                {currentStats.lastTrainedIso
                  ? formatShortDateEs(currentStats.lastTrainedIso)
                  : 'Sin sesiones'}
              </div>
            </div>
            <div className="rounded-[12px] bg-[var(--tg-surface-2)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--tg-text-secondary)]">
                <Dumbbell className="h-3.5 w-3.5 text-[var(--tg-accent)]" />
                <span>Sesiones totales</span>
              </div>
              <div className="text-[15px] font-bold text-[var(--tg-text)] mt-1 tabular-nums">
                {currentStats.totalSessions}
              </div>
            </div>
          </div>

          {nextRoutineLabel && (
            <div className="flex items-center gap-2 rounded-[11px] bg-[var(--tg-surface-2)] px-3 py-2 text-[12px]">
              <Clock className="h-3.5 w-3.5 text-[#4C8DFF] shrink-0" />
              <span className="text-[var(--tg-text-secondary)]">Próxima rutina:</span>
              <span className="font-bold text-[var(--tg-text)] truncate">{nextRoutineLabel}</span>
            </div>
          )}

          {favoriteExercises.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {favoriteExercises.map((ex) => (
                <Badge key={ex.id} tone="accent">
                  <Star className="h-3 w-3 fill-current" />
                  {ex.name}
                </Badge>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="w-full flex items-center justify-between rounded-[12px] bg-[var(--tg-surface-2)] border border-[var(--tg-border)] px-3.5 py-2.5 text-[12.5px] font-bold text-[var(--tg-text)] cursor-pointer hover:bg-[var(--tg-surface-3)]"
          >
            <span>Ver ejercicios asociados ({muscleExercises.length})</span>
            <ChevronRight className="h-4 w-4 text-[var(--tg-accent)]" />
          </button>
        </Card>
      )}

      <MuscleInformationSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        regionIds={selectedRegions}
        stats={currentStats}
        exercises={muscleExercises}
        favorites={favoriteExercises}
        onOpenExercise={(ex) => openExercise(ex.id)}
      />
    </div>
  );
};
