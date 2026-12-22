import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/persistence/db';
import { ensureSeededDatabase, installPersonalRoutineTemplate } from '@/persistence/seedData';
import { loadRotation, pauseRotation, rotationState } from '@/repositories/rotationPlanState';
import { rotationRepo } from '@/repositories/rotationRepo';
import { routineRepo } from '@/repositories/routineRepo';
import type { RotationPlan } from '@/types/api';

const changed = (plan: RotationPlan, week: number) =>
  plan.plan.weeks[week - 1].days
    .flatMap((d) => d.slots)
    .filter((s) => s.kind === 'rotated' || s.kind === 'combined')
    .map((s) => `${s.routineExerciseId}>${s.combinedWith?.exerciseId ?? s.exerciseId}`)
    .sort();

describe('Rotación variada, pausa y rutina en uso', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
  });

  it('con la rutina personal, las semanas y las variantes cambian de verdad y siguen siendo deterministas', async () => {
    const routine = await installPersonalRoutineTemplate();
    const make = async (variant: number) =>
      (await rotationRepo.generateLocalPlan({ routineId: routine.id, weeks: 4, stablePercent: 70, seed: 'fija', variant }))!;
    const plan = await make(1);
    expect(changed(plan, 1).length).toBeGreaterThan(0);
    expect(changed(plan, 1)).not.toEqual(changed(plan, 2));
    // Ningún hueco repite cambio en semanas seguidas al empezar el ciclo
    const slots = (w: number) => changed(plan, w).map((x) => x.split('>')[0]);
    expect(slots(2).filter((s) => slots(1).includes(s))).toEqual([]);

    expect((await make(2)).plan.weeks).not.toEqual(plan.plan.weeks);
    expect((await make(1)).plan.weeks).toEqual(plan.plan.weeks);
  });

  it('pausar guarda el estado y devuelve la rutina original; reanudar recupera el mismo ciclo', async () => {
    const routine = await installPersonalRoutineTemplate();
    const plan = (await rotationRepo.generateLocalPlan({ routineId: routine.id, weeks: 4, stablePercent: 70 }))!;
    const applied = (await rotationRepo.applyPlan(plan.id))!;
    expect((await rotationRepo.getAppliedPlanForDate(routine.id))?.week).toBe(1);

    await pauseRotation(applied);
    expect(await rotationRepo.getAppliedPlanForDate(routine.id)).toBeNull();
    const reopened = await loadRotation(routine.id);
    expect(reopened.plan?.id).toBe(plan.id);
    expect(rotationState(reopened.plan!, reopened.today)).toBe('paused');

    await rotationRepo.applyPlan(plan.id);
    const resumed = await loadRotation(routine.id);
    expect(rotationState(resumed.plan!, resumed.today)).toBe('active');
    expect(resumed.currentWeek).toBe(1);
  });

  it('un ciclo terminado se reconoce como vencido', () => {
    const plan = { status: 'applied', cycleStart: '2026-12-07', weeks: 2, config: {} } as unknown as RotationPlan;
    expect(rotationState(plan, '2026-12-20')).toBe('active');
    expect(rotationState(plan, '2026-12-21')).toBe('expired');
  });

  it('la rutina en uso es la más antigua hasta que se elige otra, y la copia no hereda la marca', async () => {
    const first = await installPersonalRoutineTemplate();
    const second = (await routineRepo.createRoutine({ name: 'Torso / Pierna' })).routine;
    expect((await routineRepo.listRoutines())[0].id).toBe(first.id);

    await routineRepo.setRoutineInUse(second.id);
    expect((await routineRepo.listRoutines())[0].id).toBe(second.id);
    expect((await routineRepo.getDayForWeekday(1))?.routine.id).toBe(second.id);

    const copy = (await routineRepo.duplicateRoutine(second.id))!.routine;
    expect(copy.settings).not.toHaveProperty('inUseSince');
    expect((await routineRepo.listRoutines())[0].id).toBe(second.id);

    await routineRepo.deleteRoutine(second.id);
    expect((await routineRepo.listRoutines())[0].id).toBe(first.id);
  });
});
