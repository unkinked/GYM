import type { RotationPlan } from '@/types/api';
import { db } from '@/persistence/db';
import { cycleWeek, localDate } from '@/utils/rotationEngine';
import { upsertSynced } from './baseRepo';
import { profileRepo } from './profileRepo';
import { rotationRepo } from './rotationRepo';

export type RotationState = 'active' | 'paused' | 'expired' | 'proposed';

const isPaused = (p: RotationPlan) => p.status === 'proposed' && p.config?.paused === true;

export function rotationState(plan: RotationPlan, today: string): RotationState {
  if (isPaused(plan)) return 'paused';
  if (plan.status !== 'applied') return 'proposed';
  const started = plan.cycleStart.slice(0, 10) <= today;
  return started && cycleWeek(plan.cycleStart, today, plan.weeks) === null ? 'expired' : 'active';
}

/** Plan confirmado de la rutina (vigente, en pausa o vencido) y semana del ciclo en la que está hoy. */
export async function loadRotation(
  routineId: string,
): Promise<{ plan: RotationPlan | null; today: string; currentWeek: number | null }> {
  // Con cambios sin subir, el plan del PC está desfasado y pisaría una pausa hecha aquí
  const pending = await db.syncOutbox.filter((o) => o.entity === 'rotation-plans').count();
  if (!pending) await rotationRepo.fetchCurrentPlan(routineId);
  const plan =
    (await rotationRepo.listPlans(routineId))
      .filter((p) => p.status === 'applied' || isPaused(p))
      .sort(
        (a, b) => b.cycleStart.localeCompare(a.cycleStart) || b.updatedAt.localeCompare(a.updatedAt),
      )[0] ?? null;
  const today = localDate(Date.now(), (await profileRepo.getPreferences()).timezone ?? 'America/Bogota');
  return { plan, today, currentWeek: plan ? cycleWeek(plan.cycleStart, today, plan.weeks) : null };
}

/**
 * Pausa la rotación: el plan deja de estar aplicado y las sesiones usan la rutina original.
 * Se reanuda con rotationRepo.applyPlan. Los planes de ciclos anteriores que siguieran aplicados
 * se descartan para que no vuelvan a entrar en vigor.
 */
export async function pauseRotation(plan: RotationPlan): Promise<RotationPlan> {
  for (const other of await rotationRepo.listPlans(plan.routineId)) {
    if (other.id !== plan.id && other.status === 'applied') {
      await upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
        ...other,
        status: 'discarded',
      });
    }
  }
  return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
    ...plan,
    status: 'proposed',
    config: { ...plan.config, paused: true },
  });
}
