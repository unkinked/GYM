import type { TrainingPhase } from '@/types/api';
import { formatWeight } from './weights';

/** Etapa vigente en esa fecha (YYYY-MM-DD). */
export const phaseOn = (phases: TrainingPhase[], today: string): TrainingPhase | undefined =>
  phases.find((p) => p.startDate <= today && (!p.endDate || p.endDate >= today));

/** La definición empieza por peso, no por fecha: cuánto falta para llegar al peso elegido. */
export function cutGoal(phase: TrainingPhase | null | undefined, weightKg: number | null): { targetKg: number; reached: boolean; text: string } | null {
  if (!phase?.targetWeightKg || phase.type === 'definicion') return null;
  const targetKg = phase.targetWeightKg;
  if (weightKg === null) return { targetKg, reached: false, text: `Definición al llegar a ${formatWeight(targetKg, 1)} kg` };
  if (weightKg >= targetKg) return { targetKg, reached: true, text: `Llegaste a ${formatWeight(targetKg, 1)} kg: ya puedes empezar definición` };
  return { targetKg, reached: false, text: `Definición a los ${formatWeight(targetKg, 1)} kg · faltan ${formatWeight(targetKg - weightKg, 1)} kg` };
}
