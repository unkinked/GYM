/**
 * Calentamiento, movilidad, vuelta a la calma y series de aproximación (Release 1).
 * La generación usa la lógica pura compartida (shared/logic/warmup.ts y approach.ts).
 */
import { all, get, transaction } from '../db/database.js';
import { type Ctx, create, findById, update } from '../db/repository.js';
import { badRequest, invalidState, notFound } from '../lib/errors.js';
import { nowIso, uuid } from '../lib/util.js';
import type { MobilityMovementSeed } from '../../../shared/data/mobility-movements.js';
import { generateApproachSets } from '../../../shared/logic/approach.js';
import { WARMUP_GENERATOR_VERSION, generateWarmupPlan } from '../../../shared/logic/warmup.js';
import type { ApproachResult, WarmupGenerateRequest, WarmupMode, WarmupStep, WarmupStepAction, WarmupStepState, WeightUnit } from '../../../shared/types.js';
import { recalculateWorkout } from './services.js';
import { availableLoads, dayInfo, exerciseHistory, lastMachineFor, routineDayForWeekday, warmupPrefs, type DayInfo } from './r1-common.js';

type Rec = Record<string, unknown>;

/** Catálogo visible (global + propio) con la forma de los datos compartidos. */
export function movementCatalog(ctx: Ctx): MobilityMovementSeed[] {
  return all(ctx.db, 'SELECT * FROM mobility_movements WHERE deleted_at IS NULL AND (user_id = ? OR user_id IS NULL) ORDER BY user_id IS NULL, slug', ctx.userId).map((r) => ({
    slug: String(r.slug), name: String(r.name), movementType: r.movement_type as never, focus: JSON.parse(String(r.focus)), muscleGroups: JSON.parse(String(r.muscle_groups)),
    joints: JSON.parse(String(r.joints)), defaultDurationSeconds: Number(r.default_duration_seconds), defaultReps: r.default_reps == null ? null : Number(r.default_reps),
    side: r.side as never, startPosition: (r.start_position as string) ?? null, steps: JSON.parse(String(r.steps)), breathing: (r.breathing as string) ?? null,
    commonErrors: JSON.parse(String(r.common_errors)), warnings: JSON.parse(String(r.warnings)), equipment: JSON.parse(String(r.equipment)),
    mediaPath: (r.media_path as string) ?? null, sources: JSON.parse(String(r.sources)), contentStatus: r.content_status as never,
    alternatives: JSON.parse(String(r.alternatives)), intensity: r.intensity as never,
  }));
}

/** Carga de trabajo prevista: la mayor carga efectiva de la última sesión equivalente con la misma máquina e intensidad. */
export function lastWorkingLoad(ctx: Ctx, exerciseId: string, machineId: string | null, intensityClass: 'normal' | 'light'): { value: number; unit: WeightUnit } | null {
  for (const s of exerciseHistory(ctx, exerciseId, 12)) {
    if (s.machineId !== machineId || s.intensityClass !== intensityClass) continue;
    const eff = s.sets.filter((x) => x.completed && (x.setType === 'normal' || x.setType === 'failure') && x.weightKg != null && x.weightValue != null && x.verificationStatus === 'verified');
    if (!eff.length) continue;
    const top = eff.reduce((a, b) => (b.weightKg! > a.weightKg! ? b : a));
    return { value: top.weightValue!, unit: top.weightUnit ?? 'kg' };
  }
  return null;
}

export function approachFor(ctx: Ctx, i: { exerciseId: string; workingValue: number; workingUnit: WeightUnit; machineId?: string | null; muscleAlreadyWarm?: boolean; lightDay?: boolean }): ApproachResult {
  if (!get(ctx.db, 'SELECT 1 FROM exercises WHERE id = ? AND (user_id = ? OR user_id IS NULL)', i.exerciseId, ctx.userId)) throw notFound('Ejercicio');
  const loads = availableLoads(ctx, i.exerciseId, i.machineId ?? null);
  return generateApproachSets({
    exerciseId: i.exerciseId, workingValue: i.workingValue, unit: i.workingUnit, loadType: loads.loadType, scale: loads.scale, bar: loads.bar, plates: loads.plates,
    prefs: warmupPrefs(ctx).approach, muscleAlreadyWarm: i.muscleAlreadyWarm ?? false, lightDay: i.lightDay ?? false,
  });
}

/** Genera (y opcionalmente guarda) un plan de calentamiento o vuelta a la calma. */
export function generatePlan(ctx: Ctx, req: WarmupGenerateRequest) {
  const prefs = warmupPrefs(ctx);
  const kind = req.kind ?? 'warmup';
  const routineDayId = req.routineDayId ?? (req.weekday ? routineDayForWeekday(ctx, req.weekday) : null);
  const day: DayInfo | null = routineDayId ? dayInfo(ctx, routineDayId) : null;
  // Sin rutina para ese día: sábado/opcional → movilidad general; domingo → descanso
  const dayType: DayInfo['dayType'] = day?.dayType ?? (req.weekday === 7 ? 'rest' : 'optional');
  const mode: WarmupMode = req.mode ?? prefs.defaultMode;
  const lightDay = dayType === 'light';

  // Aproximaciones para los ejercicios principales (sólo calentamiento de días con entrenamiento)
  const approach: Array<{ exerciseId: string; name: string; sets: ApproachResult['sets'] }> = [];
  if (kind === 'warmup' && day && (dayType === 'training' || dayType === 'light') && prefs.includeApproachSets) {
    const warmMuscles = new Set<string>();
    for (const e of day.exercises) {
      if (e.isPrincipal) {
        const given = req.workingLoads?.find((w) => w.exerciseId === e.exerciseId);
        const machineId = lastMachineFor(ctx, e.exerciseId);
        const load = given ? { value: given.weightValue, unit: given.weightUnit } : lastWorkingLoad(ctx, e.exerciseId, machineId, lightDay ? 'light' : 'normal');
        if (load) {
          const r = approachFor(ctx, { exerciseId: e.exerciseId, workingValue: load.value, workingUnit: load.unit, machineId, muscleAlreadyWarm: e.primaryMuscleId ? warmMuscles.has(e.primaryMuscleId) : false, lightDay });
          if (r.sets.length) approach.push({ exerciseId: e.exerciseId, name: e.name, sets: r.sets });
        }
      }
      if (e.primaryMuscleId) warmMuscles.add(e.primaryMuscleId);
    }
  }
  const out = generateWarmupPlan({
    kind, dayType, exercises: day?.exercises ?? [], mode, customSeconds: req.customSeconds ?? prefs.customSeconds, prefs,
    movements: movementCatalog(ctx), approach, seed: `${routineDayId ?? `weekday-${req.weekday ?? 0}`}`,
  });
  const plan = {
    kind, routineDayId, weekday: day?.weekday ?? req.weekday ?? null, mode, targetSeconds: out.targetSeconds, estimatedSeconds: out.estimatedSeconds,
    focus: out.focus, joints: out.joints, steps: out.steps, dayType, generatorVersion: WARMUP_GENERATOR_VERSION, notes: out.notes,
  };
  if (req.save) return create(ctx, 'warmup-plans', plan).record;
  return plan;
}

// ------------------------------------------------------------------ Sesiones
const OPEN = new Set(['in_progress', 'paused']);
function activeSeconds(s: Rec, endAt: string): number {
  let paused = Number(s.pausedSeconds ?? 0);
  if (s.status === 'paused' && s.pausedAt) paused += Math.max(0, Math.round((Date.parse(endAt) - Date.parse(String(s.pausedAt))) / 1000));
  return Math.max(0, Math.round((Date.parse(endAt) - Date.parse(String(s.startedAt))) / 1000) - paused);
}
function mustSession(ctx: Ctx, id: string): Rec {
  const s = findById(ctx, 'warmup-sessions', id);
  if (!s) throw notFound('Sesión de calentamiento');
  return s;
}

export function startSession(ctx: Ctx, b: { id?: string; planId?: string; plan?: { steps: WarmupStep[] }; kind?: 'warmup' | 'cooldown'; workoutId?: string; startedAt?: string }) {
  return transaction(ctx.db, () => {
    if (b.id) {
      const ex = findById(ctx, 'warmup-sessions', b.id);
      if (ex) return ex; // idempotente
    }
    let steps: WarmupStep[] = b.plan?.steps ?? [];
    let kind = b.kind ?? 'warmup';
    if (b.planId) {
      const p = findById(ctx, 'warmup-plans', b.planId);
      if (!p) throw notFound('Plan de calentamiento');
      steps = p.steps as WarmupStep[];
      kind = p.kind as 'warmup' | 'cooldown';
    }
    if (!steps.length) throw badRequest('El plan no tiene pasos (¿día de descanso?)');
    if (b.workoutId && !findById(ctx, 'workouts', b.workoutId)) throw notFound('Entrenamiento');
    // Una sola sesión abierta por tipo: las anteriores quedan como abandonadas (recuperables en el historial)
    for (const r of all(ctx.db, "SELECT id FROM warmup_sessions WHERE user_id = ? AND kind = ? AND status IN ('in_progress','paused') AND deleted_at IS NULL", ctx.userId, kind)) {
      const s = findById(ctx, 'warmup-sessions', String(r.id))!;
      update(ctx, 'warmup-sessions', String(r.id), { status: 'abandoned', endedAt: nowIso(), activeSeconds: activeSeconds(s, nowIso()), pausedAt: null });
    }
    const stepStates: WarmupStepState[] = steps.map((s) => ({ stepId: s.id, status: 'pending', replacementSlug: null, repeats: 0, completedAt: null }));
    return create(ctx, 'warmup-sessions', {
      id: b.id ?? uuid(), kind, planId: b.planId ?? null, workoutId: b.workoutId ?? null, status: 'in_progress', startedAt: b.startedAt ?? nowIso(),
      pausedSeconds: 0, currentStepIndex: 0, steps, stepStates,
    }).record;
  });
}

export function activeSession(ctx: Ctx, kind: 'warmup' | 'cooldown' = 'warmup') {
  const r = get(ctx.db, "SELECT id FROM warmup_sessions WHERE user_id = ? AND kind = ? AND status IN ('in_progress','paused') AND deleted_at IS NULL ORDER BY started_at DESC LIMIT 1", ctx.userId, kind);
  return r ? findById(ctx, 'warmup-sessions', String(r.id)) : null;
}

export function stepAction(ctx: Ctx, id: string, stepId: string, action: WarmupStepAction, replacementSlug?: string | null) {
  return transaction(ctx.db, () => {
    const s = mustSession(ctx, id);
    if (!OPEN.has(String(s.status))) throw invalidState('La sesión no está en curso');
    const states = s.stepStates as WarmupStepState[];
    const steps = s.steps as WarmupStep[];
    const i = states.findIndex((x) => x.stepId === stepId);
    if (i < 0) throw notFound('Paso');
    const st = { ...states[i]! };
    const step = steps[i]!;
    switch (action) {
      case 'done': st.status = st.replacementSlug ? 'replaced' : 'done'; st.completedAt = nowIso(); break;
      case 'skip': st.status = 'skipped'; st.completedAt = nowIso(); break;
      case 'repeat': st.repeats += 1; st.status = 'pending'; st.completedAt = null; break;
      case 'undo': st.status = 'pending'; st.completedAt = null; st.replacementSlug = null; break;
      case 'replace': {
        if (!replacementSlug) throw badRequest('Indica replacementSlug');
        const ok = get(ctx.db, 'SELECT 1 FROM mobility_movements WHERE slug = ? AND deleted_at IS NULL AND (user_id = ? OR user_id IS NULL)', replacementSlug, ctx.userId);
        if (!ok) throw notFound('Movimiento de reemplazo');
        if (step.phase === 'approach') throw badRequest('Las aproximaciones no se reemplazan por movimientos');
        st.replacementSlug = replacementSlug;
        break;
      }
    }
    const next = [...states];
    next[i] = st;
    const firstPending = next.findIndex((x) => x.status === 'pending');
    return update(ctx, 'warmup-sessions', id, { stepStates: next, currentStepIndex: firstPending < 0 ? next.length : firstPending });
  });
}

export function pauseSession(ctx: Ctx, id: string, at = nowIso()) {
  const s = mustSession(ctx, id);
  if (s.status !== 'in_progress') throw invalidState('Sólo se puede pausar una sesión en curso');
  return update(ctx, 'warmup-sessions', id, { status: 'paused', pausedAt: at });
}
export function resumeSession(ctx: Ctx, id: string, at = nowIso()) {
  const s = mustSession(ctx, id);
  if (s.status !== 'paused') throw invalidState('La sesión no está pausada');
  const extra = s.pausedAt ? Math.max(0, Math.round((Date.parse(at) - Date.parse(String(s.pausedAt))) / 1000)) : 0;
  return update(ctx, 'warmup-sessions', id, { status: 'in_progress', pausedAt: null, pausedSeconds: Number(s.pausedSeconds) + extra });
}

/** Cierra la sesión (completa o parcial) y registra el tiempo en el entrenamiento vinculado. */
export function finishSession(ctx: Ctx, id: string, b: { status?: 'completed' | 'partial'; endedAt?: string; notes?: string } = {}) {
  return transaction(ctx.db, () => {
    const s = mustSession(ctx, id);
    if (!OPEN.has(String(s.status))) return s; // idempotente
    const endedAt = b.endedAt ?? nowIso();
    const pending = (s.stepStates as WarmupStepState[]).some((x) => x.status === 'pending');
    const status = b.status ?? (pending ? 'partial' : 'completed');
    const secs = activeSeconds(s, endedAt);
    const pausedTotal = s.status === 'paused' && s.pausedAt ? Number(s.pausedSeconds) + Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(String(s.pausedAt))) / 1000)) : Number(s.pausedSeconds);
    const rec = update(ctx, 'warmup-sessions', id, { status, endedAt, pausedAt: null, pausedSeconds: pausedTotal, activeSeconds: secs, ...(b.notes !== undefined ? { notes: b.notes } : {}) });
    linkTime(ctx, rec);
    return rec;
  });
}
export function skipSession(ctx: Ctx, id: string) {
  const s = mustSession(ctx, id);
  if (!OPEN.has(String(s.status))) return s;
  const states = (s.stepStates as WarmupStepState[]).map((x) => (x.status === 'pending' ? { ...x, status: 'skipped' as const, completedAt: nowIso() } : x));
  return update(ctx, 'warmup-sessions', id, { status: 'skipped', endedAt: nowIso(), pausedAt: null, activeSeconds: 0, stepStates: states });
}

/** Suma el tiempo activo de las sesiones del entrenamiento en workouts.warmupSeconds / cooldownSeconds. */
function linkTime(ctx: Ctx, s: Rec): void {
  if (!s.workoutId) return;
  const kind = String(s.kind);
  const r = get(ctx.db, "SELECT SUM(active_seconds) AS t FROM warmup_sessions WHERE workout_id = ? AND user_id = ? AND kind = ? AND status IN ('completed','partial') AND deleted_at IS NULL", s.workoutId, ctx.userId, kind);
  const w = update(ctx, 'workouts', String(s.workoutId), kind === 'warmup' ? { warmupSeconds: Number(r?.t ?? 0) } : { cooldownSeconds: Number(r?.t ?? 0) }, { origin: 'system' });
  if (w.status === 'finished') recalculateWorkout(ctx, String(s.workoutId));
}
