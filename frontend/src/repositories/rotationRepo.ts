import type {
  Exercise,
  ExerciseClassification,
  RotationGenerateRequest,
  RotationPlan,
  SubstitutionReason,
} from '@/types/api';
import { db } from '@/persistence/db';
import { nativeSqlite } from '@/persistence/sqliteAdapter';
import { apiClient } from '@/services/apiClient';
import { storageService } from '@/services/storageService';
import { getMondayIso } from '@/utils/dates';
import {
  generateRotationPlanData,
  localDate,
  resolveAppliedPlanForDate,
  resolveDayRotation,
  substituteExerciseLocal,
  type DayRotationContext,
  type RotDay,
  type RotExercise,
} from '@/utils/rotationEngine';
import { generateUUID, nowIso } from '@/utils/uuid';
import { upsertSynced } from './baseRepo';
import { catalogRepo } from './catalogRepo';
import { profileRepo } from './profileRepo';
import { routineRepo } from './routineRepo';

const TWELVE_WEEKS_MS = 84 * 86_400_000;

async function isServerConnected(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const [tokens, settings] = await Promise.all([
    storageService.getAuthTokens(),
    storageService.getSettings(),
  ]);
  return Boolean(tokens?.accessToken && settings.serverUrl?.trim());
}

/**
 * Guarda en caché local (Dexie + SQLite) un plan recibido del servidor SIN encolarlo en syncOutbox,
 * descartando localmente propuestas/aplicados anteriores del mismo ciclo que el servidor reemplazó.
 */
async function cacheServerPlan(serverPlan: RotationPlan): Promise<RotationPlan> {
  const ts = serverPlan.updatedAt || nowIso();
  const existingAll = (await db.rotationPlans.toArray()).filter(
    (p) => !p.deletedAt && p.routineId === serverPlan.routineId && p.id !== serverPlan.id,
  );
  for (const prev of existingAll) {
    if (
      prev.cycleStart.slice(0, 10) === serverPlan.cycleStart.slice(0, 10) &&
      prev.status === serverPlan.status &&
      (serverPlan.status === 'applied' || serverPlan.status === 'proposed')
    ) {
      const discarded: RotationPlan = { ...prev, status: 'discarded', updatedAt: ts };
      await db.rotationPlans.put(discarded);
      await nativeSqlite.put('rotationPlans', discarded.id, discarded, ts);
    }
  }
  await db.rotationPlans.put(serverPlan);
  await nativeSqlite.put('rotationPlans', serverPlan.id, serverPlan, ts);
  return serverPlan;
}

/** Recopila valoraciones más recientes, uso en las últimas 12 semanas y ejercicios inactivos de la rutina. */
async function buildLocalRotationExtras(routineId: string | null) {
  const [allRatings, allWorkouts, allWorkoutExs, allRoutineDays, allRoutineExs] = await Promise.all([
    db.exerciseRatings.toArray(),
    db.workouts.toArray(),
    db.workoutExercises.toArray(),
    db.routineDays.toArray(),
    db.routineExercises.toArray(),
  ]);

  const ratings = new Map<string, 'like' | 'neutral' | 'dislike'>();
  allRatings
    .filter((r) => !r.deletedAt)
    .sort((a, b) => a.ratedAt.localeCompare(b.ratedAt))
    .forEach((r) => ratings.set(r.exerciseId, r.rating));

  const sinceIso = new Date(Date.now() - TWELVE_WEEKS_MS).toISOString();
  const finishedRecentIds = new Set(
    allWorkouts
      .filter((w) => !w.deletedAt && w.status === 'finished' && w.startedAt >= sinceIso)
      .map((w) => w.id),
  );
  const workoutsByExercise = new Map<string, Set<string>>();
  for (const we of allWorkoutExs) {
    if (we.deletedAt || !finishedRecentIds.has(we.workoutId)) continue;
    const set = workoutsByExercise.get(we.exerciseId) ?? new Set<string>();
    set.add(we.workoutId);
    workoutsByExercise.set(we.exerciseId, set);
  }
  const usage = new Map<string, number>();
  for (const [exId, set] of workoutsByExercise) usage.set(exId, set.size);

  // Ejercicios inactivos en la rutina (p. ej. Farmer Walk) que no estén activos en otro día de esa rutina
  const dayIdsInRoutine = routineId
    ? new Set(allRoutineDays.filter((d) => !d.deletedAt && d.routineId === routineId).map((d) => d.id))
    : null;
  const scopedRes = allRoutineExs.filter(
    (re) => !re.deletedAt && re.exerciseId && (!dayIdsInRoutine || dayIdsInRoutine.has(re.routineDayId)),
  );
  const activeExIds = new Set(scopedRes.filter((re) => re.isActive).map((re) => re.exerciseId!));
  const inactiveExerciseIds = new Set<string>();
  for (const re of scopedRes) {
    if (!re.isActive && re.exerciseId && !activeExIds.has(re.exerciseId)) {
      inactiveExerciseIds.add(re.exerciseId);
    }
  }

  return { ratings, usage, inactiveExerciseIds };
}

async function buildLocalRotationInput(routineId: string) {
  const full = await routineRepo.getRoutineFull(routineId);
  if (!full) return null;

  const [exercisesList, prefsList, subsList, extras] = await Promise.all([
    catalogRepo.listExercises(),
    catalogRepo.listPreferences(),
    db.exerciseSubstitutions.toArray(),
    buildLocalRotationExtras(routineId),
  ]);

  const exercises = new Map<string, RotExercise>(
    exercisesList.map((e) => [
      e.id,
      {
        id: e.id,
        name: e.name,
        primaryMuscleId: e.primaryMuscleId,
        equipmentId: e.equipmentId,
        movementPattern: e.movementPattern,
        loadType: e.loadType,
      },
    ]),
  );
  const preferences = new Map<string, ExerciseClassification>(
    prefsList.map((p) => [p.exerciseId, p.classification]),
  );
  const substitutions = new Map<string, string[]>();
  subsList
    .filter((s) => !s.deletedAt)
    .sort((a, b) => a.substituteId.localeCompare(b.substituteId))
    .forEach((s) => {
      const list = substitutions.get(s.exerciseId) ?? [];
      list.push(s.substituteId);
      substitutions.set(s.exerciseId, list);
    });

  const days: RotDay[] = full.days.map((d) => ({
    routineDayId: d.id,
    intensity: d.intensity,
    slots: d.exercises.map((e) => ({
      routineExerciseId: e.id,
      exerciseId: e.exerciseId,
      position: e.position,
      section: e.section,
      sets: e.setsMin ?? null,
      alternatives: e.alternatives ?? [],
      isActive: Boolean(e.isActive),
    })),
  }));

  return {
    days,
    exercises,
    preferences,
    substitutions,
    ratings: extras.ratings,
    usage: extras.usage,
    inactiveExerciseIds: extras.inactiveExerciseIds,
  };
}

export const rotationRepo = {
  async listPlans(routineId?: string): Promise<RotationPlan[]> {
    const all = (await db.rotationPlans.toArray()).filter((p) => !p.deletedAt);
    const filtered = routineId ? all.filter((p) => p.routineId === routineId) : all;
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getAppliedPlan(routineId: string): Promise<RotationPlan | null> {
    const plans = await this.listPlans(routineId);
    const applied = plans
      .filter((p) => p.status === 'applied')
      .sort(
        (a, b) =>
          b.cycleStart.localeCompare(a.cycleStart) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );
    return applied[0] ?? null;
  },

  /** Resuelve el plan aplicado vigente para una rutina en una fecha local (zona horaria del usuario). */
  async getAppliedPlanForDate(
    routineId: string,
    atIso?: string | number | Date,
    timeZone?: string,
  ): Promise<{ plan: RotationPlan; week: number | null; expired: boolean; date: string } | null> {
    const tz = timeZone ?? (await profileRepo.getPreferences()).timezone ?? 'America/Bogota';
    const date = localDate(atIso ?? Date.now(), tz);
    const plans = await this.listPlans(routineId);
    const found = resolveAppliedPlanForDate(plans, routineId, date);
    if (!found) return null;
    return { ...found, date };
  },

  /**
   * Huecos del plan aplicado para un día de rutina en el instante `atIso` (usando la zona horaria del usuario).
   * Devuelve null si no hay plan aplicado o si la fecha queda fuera de 1..weeks.
   */
  async getRotationForDay(
    routineDayId: string,
    atIso?: string | number | Date,
    timeZone?: string,
  ): Promise<DayRotationContext | null> {
    const day = await db.routineDays.get(routineDayId);
    if (!day || day.deletedAt) return null;
    const tz = timeZone ?? (await profileRepo.getPreferences()).timezone ?? 'America/Bogota';
    const plans = await this.listPlans(day.routineId);
    return resolveDayRotation(plans, day.routineId, routineDayId, atIso ?? Date.now(), tz);
  },

  /**
   * Consulta el plan aplicado vigente: usa GET /rotations/current si hay PC conectado y lo guarda
   * localmente para entrenamiento offline; sin conexión resuelve desde IndexedDB/SQLite.
   */
  async fetchCurrentPlan(
    routineId: string,
    date?: string,
  ): Promise<{ plan: RotationPlan | null; currentWeek: number | null; expired: boolean; date: string }> {
    const tz = (await profileRepo.getPreferences()).timezone ?? 'America/Bogota';
    const targetDate = date ?? localDate(Date.now(), tz);
    if (await isServerConnected()) {
      try {
        const res = await apiClient.getCurrentRotation(routineId, targetDate);
        if (res.plan) {
          await cacheServerPlan(res.plan);
        }
        return res;
      } catch {
        // Fallback offline transparente
      }
    }
    const local = await this.getAppliedPlanForDate(routineId, `${targetDate}T12:00:00Z`, tz);
    if (!local) {
      return { plan: null, currentWeek: null, expired: false, date: targetDate };
    }
    return {
      plan: local.plan,
      currentWeek: local.week,
      expired: local.expired,
      date: local.date,
    };
  },

  /**
   * Genera una propuesta determinista de ciclo de rotación con las mismas reglas exactas del servidor.
   */
  async generateLocalPlan(
    req: RotationGenerateRequest & {
      keepMainExercises?: boolean;
      allowCombined?: boolean;
    },
  ): Promise<RotationPlan | null> {
    const input = await buildLocalRotationInput(req.routineId);
    if (!input) return null;

    const prefs = await profileRepo.getPreferences();
    const weeksCount = req.weeks ?? prefs.rotation.cycleWeeks ?? 4;
    const stablePercent =
      req.varietyPercent != null
        ? 100 - req.varietyPercent
        : (req.stablePercent ?? prefs.rotation.stablePercent ?? 70);
    const cycleStart = req.cycleStart ?? getMondayIso();
    const seed = req.seed ?? `${req.routineId}:${cycleStart}`;
    const variant = req.variant ?? 0;
    const keepMain = req.keepMainExercises ?? true;
    const allowCombined = req.allowCombined ?? true;

    const generated = generateRotationPlanData({
      ...input,
      weeks: weeksCount,
      stablePercent,
      seed,
      variant,
      availableEquipmentIds: req.availableEquipmentIds ?? null,
      keepMainExercises: keepMain,
      allowCombined,
    });

    // Descartar propuestas anteriores sin aplicar del mismo ciclo (igual que el servidor)
    const existing = await this.listPlans(req.routineId);
    for (const prev of existing) {
      if (prev.status === 'proposed' && prev.cycleStart.slice(0, 10) === cycleStart.slice(0, 10)) {
        await upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
          ...prev,
          status: 'discarded',
        });
      }
    }

    return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
      id: generateUUID(),
      routineId: req.routineId,
      cycleStart,
      weeks: weeksCount,
      seed,
      variant,
      status: 'proposed',
      lockedWeeks: [],
      config: {
        stablePercent,
        varietyPercent: 100 - stablePercent,
        keepMainExercises: keepMain,
        allowCombined,
        availableEquipmentIds: req.availableEquipmentIds ?? null,
      },
      plan: generated,
    });
  },

  /**
   * Con conexión al PC usa POST /rotations/generate y guarda el resultado localmente;
   * sin conexión usa generateLocalPlan con las mismas reglas del servidor.
   */
  async generatePlan(
    req: RotationGenerateRequest & {
      keepMainExercises?: boolean;
      allowCombined?: boolean;
    },
  ): Promise<RotationPlan | null> {
    if (await isServerConnected()) {
      try {
        const serverPlan = await apiClient.generateRotation({
          routineId: req.routineId,
          cycleStart: req.cycleStart,
          weeks: req.weeks,
          stablePercent: req.stablePercent,
          varietyPercent: req.varietyPercent,
          seed: req.seed,
          variant: req.variant,
          availableEquipmentIds: req.availableEquipmentIds,
        });
        return cacheServerPlan(serverPlan);
      } catch {
        // Fallback offline determinista
      }
    }
    return this.generateLocalPlan(req);
  },

  async applyPlan(planId: string): Promise<RotationPlan | null> {
    const plan = await db.rotationPlans.get(planId);
    if (!plan) return null;

    if (await isServerConnected()) {
      const pendingLocal = await db.syncOutbox.where('entityId').equals(planId).count();
      if (pendingLocal === 0) {
        try {
          const applied = await apiClient.applyRotationPlan(planId);
          return cacheServerPlan(applied);
        } catch {
          // Fallback local si el PC no responde
        }
      }
    }

    // Marcar otros planes aplicados del mismo ciclo (o rutina) como descartados
    const others = await this.listPlans(plan.routineId);
    for (const o of others) {
      if (
        o.id !== planId &&
        o.status === 'applied' &&
        o.cycleStart.slice(0, 10) === plan.cycleStart.slice(0, 10)
      ) {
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

  /** Bloquea o desbloquea una semana concreta del plan (servidor si hay conexión, local offline). */
  async toggleWeekLock(planId: string, week: number, locked: boolean): Promise<RotationPlan | null> {
    const plan = await db.rotationPlans.get(planId);
    if (!plan || week < 1 || week > plan.weeks) return null;

    if (await isServerConnected()) {
      const pendingLocal = await db.syncOutbox.where('entityId').equals(planId).count();
      if (pendingLocal === 0) {
        try {
          const updated = await apiClient.lockRotationWeek(planId, week, locked);
          return cacheServerPlan(updated);
        } catch {
          // Fallback offline
        }
      }
    }

    const nextLocked = new Set(plan.lockedWeeks ?? []);
    if (locked) nextLocked.add(week);
    else nextLocked.delete(week);

    return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
      ...plan,
      lockedWeeks: [...nextLocked].sort((a, b) => a - b),
    });
  },

  /**
   * Regenera únicamente la semana indicada si NO está bloqueada, conservando intactas el resto
   * de semanas (incluidas las bloqueadas).
   */
  async regenerateWeek(
    planId: string,
    week: number,
    variant?: number,
  ): Promise<RotationPlan | null> {
    const plan = await db.rotationPlans.get(planId);
    if (!plan || plan.status === 'discarded') return null;
    if (week < 1 || week > plan.weeks) return null;
    if ((plan.lockedWeeks ?? []).includes(week)) {
      throw new Error(`La semana ${week} está bloqueada y no se puede regenerar.`);
    }

    if (await isServerConnected()) {
      const pendingLocal = await db.syncOutbox.where('entityId').equals(planId).count();
      if (pendingLocal === 0) {
        try {
          const updated = await apiClient.regenerateRotationWeek(planId, week, variant);
          return cacheServerPlan(updated);
        } catch {
          // Fallback offline
        }
      }
    }

    const input = await buildLocalRotationInput(plan.routineId);
    if (!input) return null;

    const cfg = (plan.config ?? {}) as {
      stablePercent?: number;
      availableEquipmentIds?: string[] | null;
      keepMainExercises?: boolean;
      allowCombined?: boolean;
    };
    const planObj = plan.plan as RotationPlan['plan'] & {
      stats?: unknown;
      regenerated?: Record<string, number>;
    };
    const nextVariant = variant ?? (planObj.regenerated?.[String(week)] ?? plan.variant) + 1;

    const freshAll = generateRotationPlanData({
      ...input,
      weeks: plan.weeks,
      stablePercent: cfg.stablePercent ?? 70,
      seed: plan.seed,
      variant: nextVariant,
      availableEquipmentIds: cfg.availableEquipmentIds ?? null,
      keepMainExercises: cfg.keepMainExercises ?? true,
      allowCombined: cfg.allowCombined ?? true,
    });
    const freshWeek = freshAll.weeks.find((w) => w.week === week);
    if (!freshWeek) return null;

    const updatedWeeks = plan.plan.weeks.map((w) => (w.week === week ? freshWeek : w));
    return upsertSynced<RotationPlan>(db.rotationPlans, 'rotationPlans', 'rotation-plans', {
      ...plan,
      plan: {
        ...planObj,
        weeks: updatedWeeks,
        regenerated: {
          ...(planObj.regenerated ?? {}),
          [String(week)]: nextVariant,
        },
      } as RotationPlan['plan'],
    });
  },

  /** Uso reciente y valoración de ejercicios (GET /rotations/usage online o cálculo local 12 sem offline). */
  async getExerciseUsage(routineId?: string): Promise<
    Array<{
      exerciseId: string;
      timesUsed: number;
      lastUsedAt: string | null;
      rating: 'like' | 'neutral' | 'dislike' | null;
    }>
  > {
    if (await isServerConnected()) {
      try {
        return await apiClient.getRotationUsage(routineId);
      } catch {
        // Fallback offline
      }
    }
    const [extras, allWorkouts, allWe] = await Promise.all([
      buildLocalRotationExtras(routineId ?? null),
      db.workouts.toArray(),
      db.workoutExercises.toArray(),
    ]);
    const finishedMap = new Map(
      allWorkouts.filter((w) => !w.deletedAt && w.status === 'finished').map((w) => [w.id, w]),
    );
    const counts = new Map<string, { workouts: Set<string>; lastUsedAt: string | null }>();
    for (const we of allWe) {
      if (we.deletedAt) continue;
      const w = finishedMap.get(we.workoutId);
      if (!w) continue;
      const entry = counts.get(we.exerciseId) ?? { workouts: new Set<string>(), lastUsedAt: null };
      entry.workouts.add(w.id);
      if (!entry.lastUsedAt || w.startedAt > entry.lastUsedAt) entry.lastUsedAt = w.startedAt;
      counts.set(we.exerciseId, entry);
    }

    const result: Array<{
      exerciseId: string;
      timesUsed: number;
      lastUsedAt: string | null;
      rating: 'like' | 'neutral' | 'dislike' | null;
    }> = [];
    for (const [exerciseId, info] of counts) {
      result.push({
        exerciseId,
        timesUsed: info.workouts.size,
        lastUsedAt: info.lastUsedAt,
        rating: extras.ratings.get(exerciseId) ?? null,
      });
    }
    for (const [exerciseId, rating] of extras.ratings) {
      if (!counts.has(exerciseId)) {
        result.push({ exerciseId, timesUsed: 0, lastUsedAt: null, rating });
      }
    }
    return result.sort((a, b) => b.timesUsed - a.timesUsed);
  },

  /**
   * Sugiere sustitutos compatibles durante la sesión según motivo.
   * Con conexión consulta POST /rotations/substitute; sin conexión aplica exactamente las mismas
   * reglas de valoración (like primero, dislike al final), uso en 12 semanas y patrón/músculo.
   * Para 'discomfort' mantiene safetyStop=true sin recomendar alternativas como seguras médicamente.
   */
  async suggestSubstitutes(
    exerciseId: string,
    reason: SubstitutionReason,
    availableEquipmentIds?: string[],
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

    const [allExercises, subs, prefs, extras] = await Promise.all([
      catalogRepo.listExercises(),
      db.exerciseSubstitutions.toArray(),
      catalogRepo.listPreferences(),
      buildLocalRotationExtras(null),
    ]);
    const exMap = new Map(allExercises.map((e) => [e.id, e]));

    if (await isServerConnected()) {
      try {
        const res = await apiClient.substituteRotation({
          exerciseId,
          reason,
          availableEquipmentIds,
        });
        const options = res.candidates
          .map((c) => exMap.get(c.exerciseId))
          .filter((ex): ex is Exercise => Boolean(ex))
          .slice(0, 8)
          .map((ex) => ({
            exercise: ex,
            compatibility: 'Compatible',
            notes:
              reason === 'equipment_busy' || reason === 'equipment_unavailable'
                ? 'Alternativa con otro equipamiento disponible.'
                : 'Alternativa sugerida por el motor de rotación.',
          }));
        return {
          safetyStop: false,
          message:
            res.warning ??
            (reason === 'equipment_busy'
              ? 'Alternativas con otro equipamiento disponible.'
              : 'Elige el ejercicio que mejor se adapte hoy.'),
          options,
        };
      } catch {
        // Fallback offline
      }
    }

    const rotExercises = new Map<string, RotExercise>(
      allExercises.map((e) => [
        e.id,
        {
          id: e.id,
          name: e.name,
          primaryMuscleId: e.primaryMuscleId,
          equipmentId: e.equipmentId,
          movementPattern: e.movementPattern,
          loadType: e.loadType,
        },
      ]),
    );
    const prefMap = new Map<string, ExerciseClassification>(
      prefs.map((p) => [p.exerciseId, p.classification]),
    );
    const subMap = new Map<string, string[]>();
    const subMeta = new Map<string, { compatibility: string; notes: string | null }>();
    subs
      .filter((s) => !s.deletedAt && s.exerciseId === exerciseId)
      .forEach((s) => {
        const list = subMap.get(s.exerciseId) ?? [];
        list.push(s.substituteId);
        subMap.set(s.exerciseId, list);
        subMeta.set(s.substituteId, { compatibility: s.compatibility, notes: s.notes });
      });

    const localRes = substituteExerciseLocal(exerciseId, reason, {
      exercises: rotExercises,
      preferences: prefMap,
      substitutions: subMap,
      availableEquipmentIds: availableEquipmentIds ?? null,
      ratings: extras.ratings,
      usage: extras.usage,
      inactiveExerciseIds: extras.inactiveExerciseIds,
    });

    const options = localRes.candidates
      .map((c) => exMap.get(c.exerciseId))
      .filter((ex): ex is Exercise => Boolean(ex))
      .slice(0, 8)
      .map((ex) => {
        const meta = subMeta.get(ex.id);
        return {
          exercise: ex,
          compatibility:
            meta?.compatibility === 'equivalent'
              ? 'Equivalente'
              : meta?.compatibility === 'similar'
                ? 'Similar'
                : 'Mismo patrón',
          notes:
            meta?.notes ??
            (reason === 'equipment_busy' || reason === 'equipment_unavailable'
              ? 'Alternativa con otro equipamiento disponible.'
              : 'Mismo patrón de movimiento y músculo principal.'),
        };
      });

    return {
      safetyStop: false,
      message:
        reason === 'equipment_busy' || reason === 'equipment_unavailable'
          ? 'Alternativas con otro equipamiento disponible.'
          : 'Elige el ejercicio que mejor se adapte hoy.',
      options,
    };
  },
};
