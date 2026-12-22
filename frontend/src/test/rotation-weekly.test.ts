import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import {
  ensureSeededDatabase,
  installPersonalRoutineTemplate,
  SEED_IDS,
} from '@/persistence/seedData';
import { catalogRepo } from '@/repositories/catalogRepo';
import { rotationRepo } from '@/repositories/rotationRepo';
import { routineRepo } from '@/repositories/routineRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import { syncEngine } from '@/services/syncEngine';
import { cycleWeek, localDate } from '@/utils/rotationEngine';
import { generateUUID, nowIso } from '@/utils/uuid';

const CYCLE = '2026-12-14'; // lunes
const MONDAY_15H_BOGOTA = '2026-12-14T15:00:00-05:00';

describe('Rotación semanal real — reglas locales, sesión y conflictos', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await ensureSeededDatabase();
  });

  it('con un plan aplicado, la sesión usa los ejercicios rotados, conserva series totales y routineExerciseId, y aísla historial por exerciseId real', async () => {
    const routine = await installPersonalRoutineTemplate();
    const fullRoutine = (await routineRepo.getRoutineFull(routine.id))!;

    // Crear historial previo SOLO del ejercicio original (ej. press inclinado mancuernas) para verificar no-herencia
    const monday = fullRoutine.days.find((d) => d.weekday === 1)!;
    const plan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 100,
      seed: 'test-rot-session',
      variant: 0,
    });
    expect(plan).not.toBeNull();
    const applied = await rotationRepo.applyPlan(plan!.id);
    expect(applied?.status).toBe('applied');

    // Buscar un día con al menos un ejercicio rotado en semana 1
    const week1 = applied!.plan.weeks.find((w) => w.week === 1)!;
    const dayWithRot = week1.days.find((d) => d.slots.some((s) => s.kind === 'rotated'));
    expect(dayWithRot).toBeTruthy();

    const routineDay = fullRoutine.days.find((d) => d.id === dayWithRot!.routineDayId)!;
    const rotatedSlot = dayWithRot!.slots.find((s) => s.kind === 'rotated')!;
    expect(rotatedSlot.exerciseId).not.toBe(rotatedSlot.originalExerciseId);

    // Sembrar historial previo en el ejercicio ORIGINAL (99 kg x 8) para comprobar que el rotado NO lo hereda
    const prevOrigSession = await workoutRepo.startWorkout({
      title: 'Previo original',
      routineDayId: routineDay.id,
      routineExercises: routineDay.exercises.filter((re) => re.id === rotatedSlot.routineExerciseId),
      startedAt: '2026-12-07T15:00:00-05:00', // fuera de ciclo (antes de CYCLE)
      applyRotation: false,
    });
    await workoutRepo.updateSet(prevOrigSession.exercises[0].sets[0].id, {
      weightValue: 99,
      weightUnit: 'kg',
      reps: 8,
      completed: true,
    });
    await workoutRepo.finishWorkout(prevOrigSession.workout.id, {
      energy: 8,
      fatigue: 5,
      difficulty: 7,
      notes: null,
    });

    // Iniciar sesión del día con el plan aplicado en semana 1
    const started = await workoutRepo.startWorkout({
      title: routineDay.name,
      routineDayId: routineDay.id,
      routineExercises: routineDay.exercises,
      startedAt: MONDAY_15H_BOGOTA,
    });

    // Verificar correspondencia exacta hueco -> ejercicio rotado, posiciones consecutivas y series totales
    const expectedPairs: Array<[string, string]> = [];
    for (const s of dayWithRot!.slots) {
      if (s.kind === 'excluded') continue;
      if (s.exerciseId) expectedPairs.push([s.routineExerciseId, s.exerciseId]);
      if (s.kind === 'combined' && s.combinedWith) {
        expectedPairs.push([s.routineExerciseId, s.combinedWith.exerciseId]);
      }
    }
    expect(started.exercises.map((e) => [e.routineExerciseId, e.exerciseId])).toEqual(expectedPairs);
    expect(started.exercises.map((e) => e.position)).toEqual(expectedPairs.map((_, i) => i));

    const rotatedWe = started.exercises.find((e) => e.routineExerciseId === rotatedSlot.routineExerciseId)!;
    expect(rotatedWe.exerciseId).toBe(rotatedSlot.exerciseId);
    expect(rotatedWe.sets.length).toBe(rotatedSlot.sets);
    expect(rotatedWe.rotation).toMatchObject({
      planId: applied!.id,
      week: 1,
      kind: 'rotated',
      originalExerciseId: rotatedSlot.originalExerciseId,
      plannedSets: rotatedSlot.sets,
    });

    // El ejercicio rotado NO debe heredar el peso de 99 kg del ejercicio original
    expect(rotatedWe.sets[0].weightValue).toBeNull();

    // Volver al original solo para esta sesión quita la marca de rotación pero conserva routineExerciseId
    await workoutRepo.replaceWorkoutExercise(rotatedWe.id, rotatedSlot.originalExerciseId!);
    const reloaded = (await workoutRepo.getWorkoutFull(started.workout.id))!;
    const revertedWe = reloaded.exercises.find((e) => e.id === rotatedWe.id)!;
    expect(revertedWe.exerciseId).toBe(rotatedSlot.originalExerciseId);
    expect(revertedWe.routineExerciseId).toBe(rotatedSlot.routineExerciseId);
    expect(revertedWe.rotation).toBeUndefined();
    // Y al volver al original sí recupera su propio peso anterior (99 kg)
    expect(revertedWe.sets[0].weightValue).toBe(99);
    // El plan de rotación aplicado permanece intacto
    expect((await rotationRepo.getAppliedPlan(routine.id))?.id).toBe(applied!.id);
    // Suprimir lint de variable no usada
    expect(monday.id).toBeTruthy();
  });

  it('combined reparte 4 → 2 + 2 sin sumar series, excluded (Farmer Walk) no aparece, y sin plan aplicado la sesión es idéntica a la original', async () => {
    const routine = await installPersonalRoutineTemplate();
    const fullRoutine = (await routineRepo.getRoutineFull(routine.id))!;
    const monday = fullRoutine.days.find((d) => d.weekday === 1)!;
    const thursday = fullRoutine.days.find((d) => d.weekday === 4)!;

    // 1) Sin plan aplicado: sesión idéntica a la rutina original (sin Farmer Walk)
    const noPlanSession = await workoutRepo.startWorkout({
      title: thursday.name,
      routineDayId: thursday.id,
      routineExercises: thursday.exercises,
      startedAt: MONDAY_15H_BOGOTA,
    });
    const origActiveIds = thursday.exercises
      .filter((e) => e.isActive && e.exerciseId)
      .sort((a, b) => a.position - b.position)
      .map((e) => e.exerciseId);
    expect(noPlanSession.exercises.map((e) => e.exerciseId)).toEqual(origActiveIds);
    expect(noPlanSession.exercises.some((e) => e.exerciseId === SEED_IDS.exercises.farmerWalk)).toBe(false);
    expect(noPlanSession.exercises.every((e) => e.rotation === undefined)).toBe(true);
    await workoutRepo.discardWorkout(noPlanSession.workout.id);

    // 2) Marcar un hueco de 4 series (o ajustarlo a 4 series) como combinable y generar + aplicar plan
    const targetRe = monday.exercises.find((e) => e.isActive && e.position > 0 && e.exerciseId)!;
    await db.routineExercises.update(targetRe.id, { setsMin: 4, setsMax: 4, supersetGroup: 'B' });
    await catalogRepo.setClassification(targetRe.exerciseId!, 'combinable');

    const plan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 100,
      seed: 'test-combined-4-sets',
      variant: 0,
      allowCombined: true,
    });
    const applied = await rotationRepo.applyPlan(plan!.id);
    const w1Monday = applied!.plan.weeks[0].days.find((d) => d.routineDayId === monday.id)!;
    const combSlot = w1Monday.slots.find((s) => s.routineExerciseId === targetRe.id)!;
    expect(combSlot.kind).toBe('combined');
    expect(combSlot.sets).toBe(2);
    expect(combSlot.combinedWith?.sets).toBe(2);

    // Iniciar sesión del lunes en semana 1 -> debe crear 2 workout_exercises consecutivos con 2 + 2 = 4 series y mismo routineExerciseId + supersetGroup
    const refreshedMonday = (await routineRepo.getRoutineFull(routine.id))!.days.find(
      (d) => d.id === monday.id,
    )!;
    const combSession = await workoutRepo.startWorkout({
      title: monday.name,
      routineDayId: monday.id,
      routineExercises: refreshedMonday.exercises,
      startedAt: MONDAY_15H_BOGOTA,
    });
    const pair = combSession.exercises.filter((e) => e.routineExerciseId === targetRe.id);
    expect(pair).toHaveLength(2);
    expect(pair[0].exerciseId).toBe(targetRe.exerciseId);
    expect(pair[1].exerciseId).toBe(combSlot.combinedWith!.exerciseId);
    expect(pair[0].sets).toHaveLength(2);
    expect(pair[1].sets).toHaveLength(2);
    expect(pair[0].sets.length + pair[1].sets.length).toBe(4);
    expect(pair[0].supersetGroup).toBe('B');
    expect(pair[1].supersetGroup).toBe('B');
    expect(pair[1].position).toBe(pair[0].position + 1);

    // Sólo puede haber un entrenamiento abierto: se cierra antes de empezar otro
    await workoutRepo.discardWorkout(combSession.workout.id);
    // Con applyRotation: false o fecha fuera de ciclo (semana 5), vuelve a la rutina original sin combinar
    const outOfCycle = await workoutRepo.startWorkout({
      title: monday.name,
      routineDayId: monday.id,
      routineExercises: refreshedMonday.exercises,
      startedAt: '2027-01-12T15:00:00-05:00',
    });
    expect(outOfCycle.exercises.filter((e) => e.routineExerciseId === targetRe.id)).toHaveLength(1);
    expect(outOfCycle.exercises.every((e) => e.rotation === undefined)).toBe(true);
  });

  it('resuelve la semana del ciclo usando la fecha local del usuario (America/Bogota), no UTC', () => {
    expect(localDate('2026-12-21T02:00:00Z', 'America/Bogota')).toBe('2026-12-20'); // domingo 21:00 Bogotá
    expect(cycleWeek(CYCLE, '2026-12-20', 4)).toBe(1);
    expect(cycleWeek(CYCLE, '2026-12-21', 4)).toBe(2);
    expect(cycleWeek(CYCLE, '2027-01-10', 4)).toBe(4);
    expect(cycleWeek(CYCLE, '2027-01-11', 4)).toBeNull();
    expect(cycleWeek(CYCLE, '2026-12-13', 4)).toBeNull();
  });

  it('viernes ligero no recibe barra ni Smith, dislike sólo si no hay otra opción, y misma semilla+variante son deterministas', async () => {
    const routine = await installPersonalRoutineTemplate();
    const fullRoutine = (await routineRepo.getRoutineFull(routine.id))!;
    const friday = fullRoutine.days.find((d) => d.weekday === 5)!;
    expect(friday.intensity).toBe('light');

    // Añadir un ejercicio de barra/Smith del mismo músculo y patrón como alternativa del viernes ligero
    const nonBarbellRe = friday.exercises.find((re) => re.isActive && re.exerciseId)!;
    const origEx = (await db.exercises.get(nonBarbellRe.exerciseId!))!;
    const heavyBarbellId = generateUUID();
    const lightCableId = generateUUID();
    const lightMachineId = generateUUID();
    const ts = nowIso();
    await db.exercises.bulkPut([
      {
        ...origEx,
        id: heavyBarbellId,
        name: 'Variante pesada con barra',
        loadType: 'barbell',
        createdAt: ts,
        updatedAt: ts,
      },
      {
        ...origEx,
        id: lightCableId,
        name: 'Variante ligera preferida',
        loadType: 'cable',
        createdAt: ts,
        updatedAt: ts,
      },
      {
        ...origEx,
        id: lightMachineId,
        name: 'Variante ligera no deseada',
        loadType: 'dumbbell',
        createdAt: ts,
        updatedAt: ts,
      },
    ]);
    await db.routineExercises.update(nonBarbellRe.id, {
      alternatives: [heavyBarbellId, lightMachineId, lightCableId],
    });
    // Marcar lightMachineId como 'dislike' y lightCableId como 'like', y clasificar el hueco como 'rotating'
    await catalogRepo.setClassification(nonBarbellRe.exerciseId!, 'rotating');
    await workoutRepo.rateExercise(lightMachineId, 'dislike');
    await workoutRepo.rateExercise(lightCableId, 'like');

    const p1 = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 100,
      seed: 'deterministic-seed-42',
      variant: 3,
    });
    const p2 = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 100,
      seed: 'deterministic-seed-42',
      variant: 3,
    });

    // Misma semilla + variante => plan 100 % idéntico
    expect(p1!.plan.weeks).toEqual(p2!.plan.weeks);

    // En TODAS las semanas del viernes ligero:
    // 1) Nunca se sustituye un no-barra por barbell o smith
    // 2) Nunca se elige el 'dislike' mientras exista el 'like'
    const allExercises = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
    for (const wk of p1!.plan.weeks) {
      const fri = wk.days.find((d) => d.routineDayId === friday.id)!;
      const slot = fri.slots.find((s) => s.routineExerciseId === nonBarbellRe.id)!;
      expect(slot.exerciseId).toBe(lightCableId);
      expect(slot.exerciseId).not.toBe(heavyBarbellId);
      expect(slot.exerciseId).not.toBe(lightMachineId);

      // Ningún hueco no-barra del viernes puede recibir barra o Smith
      for (const s of fri.slots) {
        if (!s.originalExerciseId || !s.exerciseId) continue;
        const oEx = allExercises.get(s.originalExerciseId);
        const nEx = allExercises.get(s.exerciseId);
        if (oEx && nEx && oEx.loadType !== 'barbell' && oEx.loadType !== 'smith') {
          expect(nEx.loadType).not.toBe('barbell');
          expect(nEx.loadType).not.toBe('smith');
        }
      }
      // Sin ejercicios duplicados en el mismo día
      const chosenIds = fri.slots.map((s) => s.exerciseId).filter(Boolean);
      expect(new Set(chosenIds).size).toBe(chosenIds.length);
    }
  });

  it('una semana bloqueada no cambia al regenerar otra y rechaza regenerarse directamente', async () => {
    const routine = await installPersonalRoutineTemplate();
    const plan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 60,
      seed: 'lock-week-seed',
      variant: 0,
    });

    const week1Before = JSON.parse(JSON.stringify(plan!.plan.weeks.find((w) => w.week === 1)));
    const locked = await rotationRepo.toggleWeekLock(plan!.id, 1, true);
    expect(locked?.lockedWeeks).toEqual([1]);

    // Intentar regenerar semana 1 bloqueada debe fallar
    await expect(rotationRepo.regenerateWeek(plan!.id, 1)).rejects.toThrow(/bloqueada/i);

    // Regenerar semana 2 debe mantener semana 1 exactamente intacta
    const afterW2 = await rotationRepo.regenerateWeek(plan!.id, 2, 5);
    expect(afterW2?.lockedWeeks).toEqual([1]);
    expect(afterW2?.plan.weeks.find((w) => w.week === 1)).toEqual(week1Before);
  });

  it('al sincronizar, un plan local aplicado no pisa ni duplica silenciosamente un plan aplicado del servidor para el mismo ciclo', async () => {
    const routine = await installPersonalRoutineTemplate();
    const localPlan = await rotationRepo.generateLocalPlan({
      routineId: routine.id,
      cycleStart: CYCLE,
      weeks: 4,
      varietyPercent: 30,
      seed: 'local-offline-plan',
      variant: 1,
    });
    const localApplied = (await rotationRepo.applyPlan(localPlan!.id))!;
    expect(localApplied.status).toBe('applied');

    // Simular cambio entrante desde el servidor con OTRO plan aplicado para la misma rutina y ciclo
    const serverPlanId = generateUUID();
    await (syncEngine as any).applyServerChange({
      seq: 1,
      entity: 'rotation-plans',
      entityId: serverPlanId,
      op: 'upsert',
      version: 2,
      changedAt: nowIso(),
      record: {
        ...localApplied,
        id: serverPlanId,
        seed: 'pc-server-plan',
        status: 'applied',
      },
    });

    // Debe haberse registrado un conflicto en syncConflicts y NO debe haberse sobrescrito ni duplicado el plan local
    const conflicts = await db.syncConflicts.toArray();
    expect(conflicts.some((c) => c.entity === 'rotation-plans' && c.entityId === localApplied.id)).toBe(true);
    const appliedPlans = (await db.rotationPlans.toArray()).filter(
      (p) => !p.deletedAt && p.status === 'applied',
    );
    expect(appliedPlans).toHaveLength(1);
    expect(appliedPlans[0].id).toBe(localApplied.id);
  });
});
