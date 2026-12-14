import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate, SEED_IDS } from '@/persistence/seedData';
import { catalogRepo } from '@/repositories/catalogRepo';
import { rotationRepo } from '@/repositories/rotationRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { analyzeHevyCsvLocally } from '@/utils/csv';

describe('Persistencia offline, rutina personal, sesiones y rotaciones', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
  });

  it('instala la rutina semanal L-D con biserie de antebrazo y Farmer Walk excluido', async () => {
    const routine = await installPersonalRoutineTemplate();
    const full = await routineRepo.getRoutineFull(routine.id);
    expect(full).not.toBeNull();
    expect(full!.days).toHaveLength(7);

    const tuesday = full!.days.find((d) => d.weekday === 2)!;
    const supersetExs = tuesday.exercises.filter((e) => e.supersetGroup === 'B1');
    expect(supersetExs).toHaveLength(2);

    const thursday = full!.days.find((d) => d.weekday === 4)!;
    const farmer = thursday.exercises.find((e) => e.exerciseId === SEED_IDS.exercises.farmerWalk);
    expect(farmer).toBeDefined();
    expect(farmer!.isActive).toBe(false);

    const farmerClass = await catalogRepo.getClassification(SEED_IDS.exercises.farmerWalk);
    expect(farmerClass).toBe('excluded');

    const friday = full!.days.find((d) => d.weekday === 5)!;
    expect(friday.intensity).toBe('light');

    const sunday = full!.days.find((d) => d.weekday === 7)!;
    expect(sunday.intensity).toBe('rest');
  });

  it('persiste y recupera una sesión activa tras reinicio, calcula volumen real y encola sync', async () => {
    const routine = await installPersonalRoutineTemplate();
    const full = await routineRepo.getRoutineFull(routine.id);
    const monday = full!.days.find((d) => d.weekday === 1)!;

    const started = await workoutRepo.startWorkout({
      title: monday.name,
      routineDayId: monday.id,
      routineExercises: monday.exercises,
    });

    const firstSet = started.exercises[0].sets[0];
    await workoutRepo.updateSet(firstSet.id, {
      weightValue: 20,
      weightUnit: 'kg',
      reps: 10,
      rir: 2,
      completed: true,
    });

    // Simular recuperación de sesión tras cerrar la app
    const recovered = await workoutRepo.getActiveWorkout();
    expect(recovered).not.toBeNull();
    expect(recovered!.workout.id).toBe(started.workout.id);
    expect(recovered!.exercises[0].sets[0].completed).toBe(true);
    expect(recovered!.exercises[0].sets[0].effectiveLoadKg).toBe(40); // mancuernas 20kg por mano = 40kg total

    // Finalizar y verificar resumen real
    const finished = await workoutRepo.finishWorkout(started.workout.id, {
      energy: 8,
      fatigue: 6,
      difficulty: 7,
      notes: 'Buena técnica',
    });
    expect(finished).not.toBeNull();
    expect(finished!.summary.completedSets).toBe(1);
    expect(finished!.summary.totalReps).toBe(10);
    expect(finished!.summary.validVolumeKg).toBe(400);

    // Verificar que se encolaron operaciones en la outbox offline
    const pendingOps = await db.syncOutbox.count();
    expect(pendingOps).toBeGreaterThan(0);
  });

  it('genera rotación de 4 semanas excluyendo Farmer Walk y maneja molestias sin prescripción médica', async () => {
    const routine = await installPersonalRoutineTemplate();
    const plan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      weeks: 4,
      stablePercent: 70,
    });
    expect(plan).not.toBeNull();
    expect(plan!.plan.weeks).toHaveLength(4);

    // Farmer Walk nunca debe aparecer activo en ninguna semana
    for (const w of plan!.plan.weeks) {
      for (const d of w.days) {
        const activeFarmer = d.slots.find(
          (s) => s.exerciseId === SEED_IDS.exercises.farmerWalk && s.kind !== 'excluded',
        );
        expect(activeFarmer).toBeUndefined();
      }
    }

    // Molestia devuelve parada segura sin alternativas como tratamiento
    const discomfortRes = await rotationRepo.suggestSubstitutes(
      SEED_IDS.exercises.pressPlanoBarra,
      'discomfort',
    );
    expect(discomfortRes.safetyStop).toBe(true);
    expect(discomfortRes.options).toHaveLength(0);
  });

  it('analiza CSV de Hevy sintético detectando unidades dudosas y pesos atípicos', async () => {
    const exercises = await catalogRepo.listExercises();
    const sampleWorkoutCsv = [
      '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"',
      '"Lunes","10 dic 2026, 17:00","10 dic 2026, 18:00","","Mariposa (Pec Deck)",,"",0,"normal",100,12,,,',
      '"Lunes","10 dic 2026, 17:00","10 dic 2026, 18:00","","Press de Banca (Barra)",,"",0,"normal",450,5,,,',
    ].join('\n');

    const analysis = analyzeHevyCsvLocally(sampleWorkoutCsv, null, exercises);
    expect(analysis.preview.stats.workouts).toBe(1);
    expect(analysis.preview.stats.sets).toBe(2);
    expect(analysis.preview.issues.some((i) => i.kind === 'possible_unit_error')).toBe(true);
    expect(analysis.preview.issues.some((i) => i.kind === 'suspect_outlier')).toBe(true);
  });

  it('recupera el tiempo restante del temporizador de descanso mediante timestamp tras reinicio', async () => {
    const { useWorkoutStore } = await import('@/state/useWorkoutStore');
    await useWorkoutStore.getState().startRestTimer(90, 'Press plano con barra');
    const saved = useWorkoutStore.getState().restTimer;
    expect(saved).not.toBeNull();
    expect(saved!.targetEndMs).toBeGreaterThan(Date.now() + 80000);

    // Simular reinicio de estado en memoria e hidratación desde almacenamiento persistente
    useWorkoutStore.setState({ restTimer: null });
    await useWorkoutStore.getState().hydrateActiveSession();
    const recovered = useWorkoutStore.getState().restTimer;
    expect(recovered).not.toBeNull();
    expect(recovered!.exerciseName).toBe('Press plano con barra');
    expect(recovered!.targetEndMs).toBe(saved!.targetEndMs);
  });
});
