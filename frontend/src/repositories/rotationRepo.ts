import type {
  Exercise,
  RotationGenerateRequest,
  RotationPlan,
  RotationSlot,
  SubstitutionReason,
} from '@/types/api';
import { db } from '@/persistence/db';
import { getMondayIso } from '@/utils/dates';
import { generateUUID } from '@/utils/uuid';
import { upsertSynced } from './baseRepo';
import { catalogRepo } from './catalogRepo';
import { routineRepo } from './routineRepo';

function seededHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export const rotationRepo = {
  async listPlans(routineId?: string): Promise<RotationPlan[]> {
    const all = (await db.rotationPlans.toArray()).filter((p) => !p.deletedAt);
    const filtered = routineId ? all.filter((p) => p.routineId === routineId) : all;
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getAppliedPlan(routineId: string): Promise<RotationPlan | null> {
    const plans = await this.listPlans(routineId);
    return plans.find((p) => p.status === 'applied') ?? null;
  },

  /**
   * Genera una propuesta determinista de ciclo de rotación (por defecto 4 semanas, 70% estable / 30% variable),
   * respetando ejercicios fijos, favoritos, excluidos y equipamiento disponible.
   */
  async generateLocalPlan(
    req: RotationGenerateRequest & {
      keepMainExercises?: boolean;
      allowCombined?: boolean;
    },
  ): Promise<RotationPlan | null> {
    const full = await routineRepo.getRoutineFull(req.routineId);
    if (!full) return null;

    const [exercises, prefs, allSubs] = await Promise.all([
      catalogRepo.listExercises(),
      catalogRepo.listPreferences(),
      db.exerciseSubstitutions.toArray(),
    ]);

    const exMap = new Map(exercises.map((e) => [e.id, e]));
    const prefMap = new Map(prefs.map((p) => [p.exerciseId, p.classification]));
    const allowedEquip = req.availableEquipmentIds?.length
      ? new Set(req.availableEquipmentIds)
      : null;

    const weeksCount = req.weeks ?? 4;
    const stablePercent = req.stablePercent ?? 70;
    const cycleStart = req.cycleStart ?? getMondayIso();
    const seed = req.seed ?? `truegym-${cycleStart}`;
    const variant = req.variant ?? 0;
    const keepMain = req.keepMainExercises ?? true;
    const allowCombined = req.allowCombined ?? true;

    const weeks: RotationPlan['plan']['weeks'] = [];

    for (let w = 1; w <= weeksCount; w++) {
      const daysPlan: Array<{ routineDayId: string; slots: RotationSlot[] }> = [];

      for (const day of full.days) {
        const slots: RotationSlot[] = [];
        for (const re of day.exercises) {
          const origId = re.exerciseId;
          const origEx = origId ? exMap.get(origId) : undefined;
          const cls = origId ? (prefMap.get(origId) ?? 'rotating') : 'rotating';

          if (!re.isActive || cls === 'excluded') {
            slots.push({
              routineExerciseId: re.id,
              originalExerciseId: origId,
              exerciseId: null,
              sets: null,
              kind: 'excluded',
              reason: re.inactiveReason ?? 'Ejercicio excluido por preferencia.',
            });
            continue;
          }

          if (cls === 'fixed' || (keepMain && cls === 'favorite')) {
            slots.push({
              routineExerciseId: re.id,
              originalExerciseId: origId,
              exerciseId: origId,
              sets: re.setsMin,
              kind: 'stable',
              reason: cls === 'fixed' ? 'Ejercicio principal fijo.' : 'Favorito conservado.',
            });
            continue;
          }

          // Buscar alternativas compatibles (de la rutina + catálogo de sustituciones + mismo músculo)
          const subIds = new Set<string>(re.alternatives);
          allSubs
            .filter((s) => !s.deletedAt && s.exerciseId === origId)
            .forEach((s) => subIds.add(s.substituteId));

          const candidates = Array.from(subIds)
            .map((id) => exMap.get(id))
            .filter((cand): cand is Exercise => {
              if (!cand) return false;
              if ((prefMap.get(cand.id) ?? 'rotating') === 'excluded') return false;
              if (allowedEquip && cand.equipmentId && !allowedEquip.has(cand.equipmentId)) {
                return false;
              }
              return true;
            });

          const equipmentMissing =
            allowedEquip && origEx?.equipmentId && !allowedEquip.has(origEx.equipmentId);

          const roll = seededHash(`${seed}-${variant}-w${w}-${re.id}`) % 100;
          const shouldRotate = equipmentMissing || (roll >= stablePercent && candidates.length > 0);

          if (shouldRotate && candidates.length > 0) {
            const picked =
              candidates[seededHash(`${seed}-${variant}-pick-w${w}-${re.id}`) % candidates.length];
            const isCombinable = allowCombined && cls === 'combinable';
            slots.push({
              routineExerciseId: re.id,
              originalExerciseId: origId,
              exerciseId: picked.id,
              sets: re.setsMin,
              kind: isCombinable ? 'combined' : 'rotated',
              reason: equipmentMissing
                ? 'Adaptado al equipamiento disponible.'
                : isCombinable
                  ? 'Variación combinable para estímulo complementario.'
                  : `Rotación inteligente semana ${w}.`,
            });
          } else {
            slots.push({
              routineExerciseId: re.id,
              originalExerciseId: origId,
              exerciseId: origId,
              sets: re.setsMin,
              kind: 'stable',
              reason: 'Conservado dentro del bloque estable.',
            });
          }
        }
        daysPlan.push({ routineDayId: day.id, slots });
      }
      weeks.push({ week: w, days: daysPlan });
    }

    return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
      id: generateUUID(),
      routineId: req.routineId,
      cycleStart,
      weeks: weeksCount,
      seed,
      variant,
      status: 'proposed',
      config: {
        stablePercent,
        keepMainExercises: keepMain,
        allowCombined,
        availableEquipmentIds: req.availableEquipmentIds ?? [],
      },
      plan: { weeks },
    });
  },

  async applyPlan(planId: string): Promise<RotationPlan | null> {
    const plan = await db.rotationPlans.get(planId);
    if (!plan) return null;

    // Marcar otros planes de la rutina como descartados
    const others = await this.listPlans(plan.routineId);
    for (const o of others) {
      if (o.id !== planId && o.status === 'applied') {
        await upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
          ...o,
          status: 'discarded',
        });
      }
    }

    return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
      ...plan,
      status: 'applied',
    });
  },

  /**
   * Sugiere sustitutos compatibles durante la sesión según motivo.
   * Si el motivo es 'discomfort' (molestias), devuelve lista vacía de prescripción médica
   * y marca safetyStop=true para que el usuario detenga y registre la molestia sin recomendación clínica.
   */
  async suggestSubstitutes(
    exerciseId: string,
    reason: SubstitutionReason,
  ): Promise<{
    safetyStop: boolean;
    message: string;
    options: Array<{ exercise: Exercise; compatibility: string; notes: string }>;
  }> {
    if (reason === 'discomfort') {
      return {
        safetyStop: true,
        message:
          'Si sientes dolor o molestia articular, lo más seguro es detener este ejercicio y registrar la molestia en tu bitácora. TRUE Gym no prescribe alternativas como tratamiento médico.',
        options: [],
      };
    }

    const [current, allExercises, subs, prefs] = await Promise.all([
      catalogRepo.getExercise(exerciseId),
      catalogRepo.listExercises(),
      catalogRepo.listSubstitutions(exerciseId),
      catalogRepo.listPreferences(),
    ]);
    const exMap = new Map(allExercises.map((e) => [e.id, e]));
    const excluded = new Set(
      prefs.filter((p) => p.classification === 'excluded').map((p) => p.exerciseId),
    );

    const options: Array<{ exercise: Exercise; compatibility: string; notes: string }> = [];
    const seen = new Set<string>([exerciseId]);

    for (const s of subs) {
      const ex = exMap.get(s.substituteId);
      if (ex && !excluded.has(ex.id) && !seen.has(ex.id)) {
        seen.add(ex.id);
        options.push({
          exercise: ex,
          compatibility: s.compatibility === 'equivalent' ? 'Equivalente' : 'Similar',
          notes: s.notes ?? 'Alternativa compatible del mismo patrón.',
        });
      }
    }

    // Completar con otros ejercicios del mismo músculo principal
    if (current?.primaryMuscleId) {
      for (const ex of allExercises) {
        if (
          !seen.has(ex.id) &&
          !excluded.has(ex.id) &&
          ex.primaryMuscleId === current.primaryMuscleId
        ) {
          if (reason === 'equipment_busy' && ex.equipmentId === current.equipmentId) {
            continue;
          }
          seen.add(ex.id);
          options.push({
            exercise: ex,
            compatibility: 'Mismo músculo',
            notes: 'Alternativa disponible para el mismo grupo muscular.',
          });
        }
      }
    }

    return {
      safetyStop: false,
      message:
        reason === 'equipment_busy'
          ? 'Alternativas con otro equipamiento disponible.'
          : 'Elige el ejercicio que mejor se adapte hoy.',
      options: options.slice(0, 8),
    };
  },
};
