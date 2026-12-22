/**
 * Servicios de dominio: rutinas, entrenamientos, récords y estadísticas.
 * Todas las escrituras pasan por el repositorio genérico → versionado + historial + sincronización.
 */
import { all, get, transaction } from '../db/database.js';
import { type Ctx, create, findById, registerComputeHook, softDelete, update } from '../db/repository.js';
import { badRequest, invalidState, notFound } from '../lib/errors.js';
import { nowIso, stableUuid, uuid } from '../lib/util.js';
import { computeLoad } from './weights.js';
import { localToUtcIso } from './hevy/parser.js';
import { localDate, rotationForDay, userTimeZone } from './rotation-apply.js';
import { bestRecords, isValidForStats, isWorkingSet, setVolumeKg, summarize, type SetLike } from './volume.js';
import { epley1RM } from './weights.js';
import { PERSONAL_DAYS, PERSONAL_ROUTINE, PERSONAL_TEMPLATE_KEY } from './routine-template.js';
import { exerciseId as seedExerciseId } from '../seed/catalog.js';
import type { LoadType, Laterality, WeightEntryMode, WeightUnit } from '../../../shared/types.js';

type Rec = Record<string, unknown>;

/** Instante UTC en que empieza un día local (YYYY-MM-DD), desplazado `plusDays` días. */
export function dayStart(date: string, timeZone: string, plusDays = 0): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) throw badRequest('Fecha inválida (YYYY-MM-DD)');
  const [y, m, d] = date.slice(0, 10).split('-').map(Number) as [number, number, number];
  try {
    return localToUtcIso(y, m, d + plusDays, 0, 0, timeZone);
  } catch { // zona desconocida: igual que localDate, se usa UTC
    return localToUtcIso(y, m, d + plusDays, 0, 0, 'UTC');
  }
}

/** Peso corporal en la fecha de la sesión: última medición hasta ese día o, si no había ninguna, la primera posterior. */
function bodyweightAt(ctx: Ctx, at: string): number | null {
  const tz = userTimeZone(ctx);
  const sql = (cond: string) => `SELECT weight_kg FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL ${cond} LIMIT 1`;
  const m = get(ctx.db, sql('AND julianday(measured_at) < julianday(?) ORDER BY julianday(measured_at) DESC'), ctx.userId, dayStart(localDate(at, tz), tz, 1))
    ?? get(ctx.db, sql('ORDER BY julianday(measured_at)'), ctx.userId);
  return m ? Number(m.weight_kg) : null;
}

// ------------------------------------------------------------------ Cálculo de series
registerComputeHook('workout_sets', (s, ctx) => {
  const we = get(ctx.db, 'SELECT we.exercise_id, w.started_at FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id WHERE we.id = ?', s.workoutExerciseId);
  const ex = we ? get(ctx.db, 'SELECT load_type, laterality, weight_entry_mode FROM exercises WHERE id = ?', we.exercise_id) : undefined;
  const loadType = (s.loadType as LoadType | null) ?? (ex?.load_type as LoadType) ?? 'external';
  const entryMode = (s.weightEntryMode as WeightEntryMode | null) ?? (ex?.weight_entry_mode as WeightEntryMode) ?? 'total';
  let bodyweightKg = (s.bodyweightKg as number | null) ?? null;
  if (bodyweightKg == null && ['bodyweight', 'bodyweight_plus', 'assisted'].includes(loadType)) {
    bodyweightKg = bodyweightAt(ctx, String(we?.started_at ?? nowIso()));
  }
  const r = computeLoad({
    loadType,
    weightValue: s.weightValue as number | null,
    weightUnit: (s.weightUnit as WeightUnit | null) ?? (s.weightValue != null ? 'kg' : null),
    weightEntryMode: entryMode,
    laterality: (ex?.laterality as Laterality) ?? 'bilateral',
    bodyweightKg,
    assistKg: s.assistKg as number | null,
    addedKg: s.addedKg as number | null,
  });
  return {
    loadType,
    weightEntryMode: entryMode,
    weightUnit: s.weightValue != null ? ((s.weightUnit as string | null) ?? 'kg') : s.weightUnit ?? null,
    weightKg: r.weightKg,
    effectiveLoadKg: r.effectiveLoadKg,
    bodyweightKg,
  };
});

// ------------------------------------------------------------------ Rutinas
export function importPersonalTemplate(ctx: Ctx): { routineId: string; created: boolean } {
  const existing = get(ctx.db, 'SELECT id FROM routines WHERE user_id = ? AND template_key = ? AND deleted_at IS NULL', ctx.userId, PERSONAL_TEMPLATE_KEY);
  if (existing) return { routineId: String(existing.id), created: false };
  return transaction(ctx.db, () => {
    const routineId = stableUuid(`routine:${ctx.userId}:${PERSONAL_TEMPLATE_KEY}`);
    create(ctx, 'routines', { id: routineId, name: PERSONAL_ROUTINE.name, description: PERSONAL_ROUTINE.description, isTemplate: true, source: 'template', templateKey: PERSONAL_TEMPLATE_KEY, settings: PERSONAL_ROUTINE.settings }, { internal: true, origin: 'system' });
    PERSONAL_DAYS.forEach((d, di) => {
      const dayId = stableUuid(`routine-day:${routineId}:${d.weekday}`);
      create(ctx, 'routine-days', { id: dayId, routineId, weekday: d.weekday, name: d.name, position: di, intensity: d.intensity, notes: d.notes ?? null }, { internal: true, origin: 'system' });
      d.items.forEach((it, ii) => {
        const restSeconds = it.durationSeconds && !it.reps ? 60 : it.heavy ? 180 : 90;
        create(ctx, 'routine-exercises', {
          id: stableUuid(`routine-ex:${dayId}:${ii}`),
          routineDayId: dayId, exerciseId: seedExerciseId(it.exercise), position: ii, section: it.section,
          supersetGroup: it.superset ?? null, setsMin: it.sets[0], setsMax: it.sets[1],
          repsMin: it.reps?.[0] ?? null, repsMax: it.reps?.[1] ?? null,
          durationMinSeconds: it.durationSeconds?.[0] ?? null, durationMaxSeconds: it.durationSeconds?.[1] ?? null,
          restSeconds, rirTarget: d.intensity === 'light' ? 2 : null, toFailure: !!it.toFailure,
          alternatives: (it.alternatives ?? []).map(seedExerciseId), isActive: it.active !== false,
          inactiveReason: it.inactiveReason ?? null, originalText: it.text,
          notes: [it.heavy ? 'Ejercicio pesado: descanso de 120 a 180 s' : 'Descanso de 60 a 90 s', it.notes].filter(Boolean).join('. '),
        }, { internal: true, origin: 'system' });
      });
    });
    // Farmer walk: excluido de la programación activa del usuario
    const fw = seedExerciseId('farmer-walk');
    if (!get(ctx.db, 'SELECT 1 FROM exercise_preferences WHERE user_id = ? AND exercise_id = ? AND deleted_at IS NULL', ctx.userId, fw)) {
      create(ctx, 'exercise-preferences', { exerciseId: fw, classification: 'excluded', reason: 'El usuario no desea realizar Farmer Walk' }, { internal: true, origin: 'system' });
    }
    return { routineId, created: true };
  });
}

export function routineFull(ctx: Ctx, routineId: string) {
  const routine = findById(ctx, 'routines', routineId);
  if (!routine) throw notFound('Rutina');
  const days = all(ctx.db, 'SELECT id FROM routine_days WHERE routine_id = ? AND deleted_at IS NULL ORDER BY position, weekday', routineId).map((d) => {
    const day = findById(ctx, 'routine-days', String(d.id))!;
    const exercises = all(ctx.db, 'SELECT id FROM routine_exercises WHERE routine_day_id = ? AND deleted_at IS NULL ORDER BY position', d.id).map((r) => {
      const re = findById(ctx, 'routine-exercises', String(r.id))!;
      return { ...re, exercise: re.exerciseId ? findById(ctx, 'exercises', String(re.exerciseId)) : null } as Rec & { exercise: Rec | null };
    });
    return { ...day, exercises } as Rec & { exercises: Array<Rec & { exercise: Rec | null }> };
  });
  return { routine, days };
}

export function duplicateRoutine(ctx: Ctx, routineId: string, name?: string) {
  const full = routineFull(ctx, routineId);
  return transaction(ctx.db, () => {
    const pick = (o: Rec, omit: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !['id', 'version', 'createdAt', 'updatedAt', 'deletedAt', ...omit].includes(k)));
    const { record } = create(ctx, 'routines', { ...pick(full.routine, ['templateKey']), name: name ?? `${String(full.routine.name)} (copia)`, isTemplate: false, source: 'user' }, { internal: true });
    for (const d of full.days) {
      const { record: nd } = create(ctx, 'routine-days', { ...pick(d, ['exercises']), routineId: record.id }, { internal: true });
      for (const e of d.exercises) create(ctx, 'routine-exercises', { ...pick(e, ['exercise']), routineDayId: nd.id }, { internal: true });
    }
    return record;
  });
}

export function reorder(ctx: Ctx, routineId: string, body: { dayIds?: string[]; routineDayId?: string; exerciseIds?: string[] }) {
  transaction(ctx.db, () => {
    body.dayIds?.forEach((id, i) => {
      const d = findById(ctx, 'routine-days', id);
      if (!d || d.routineId !== routineId) throw badRequest(`Día ${id} no pertenece a la rutina`);
      if (d.position !== i) update(ctx, 'routine-days', id, { position: i });
    });
    if (body.routineDayId && body.exerciseIds) {
      body.exerciseIds.forEach((id, i) => {
        const e = findById(ctx, 'routine-exercises', id);
        if (!e || e.routineDayId !== body.routineDayId) throw badRequest(`Ejercicio ${id} no pertenece al día`);
        if (e.position !== i) update(ctx, 'routine-exercises', id, { position: i });
      });
    }
  });
}

// ------------------------------------------------------------------ Entrenamientos
export function startWorkout(ctx: Ctx, body: { id?: string; routineDayId?: string; title?: string; startedAt?: string; applyRotation?: boolean }) {
  return transaction(ctx.db, () => {
    if (body.id) {
      const ex = findById(ctx, 'workouts', body.id);
      if (ex) return workoutFull(ctx, body.id); // idempotente
    }
    let title = body.title ?? 'Entrenamiento libre';
    let items: Rec[] = [];
    if (body.routineDayId) {
      const day = findById(ctx, 'routine-days', body.routineDayId);
      if (!day) throw notFound('Día de rutina');
      title = body.title ?? String(day.name);
      items = all(ctx.db, 'SELECT id FROM routine_exercises WHERE routine_day_id = ? AND deleted_at IS NULL AND is_active = 1 AND exercise_id IS NOT NULL ORDER BY position', body.routineDayId)
        .map((r) => findById(ctx, 'routine-exercises', String(r.id))!);
    }
    const startedAt = body.startedAt ?? nowIso();
    const { record: w } = create(ctx, 'workouts', { id: body.id ?? uuid(), routineDayId: body.routineDayId ?? null, title, status: 'in_progress', startedAt, source: 'user' });
    // Rotación semanal: si hay un plan aplicado vigente, la sesión usa sus ejercicios (mismo hueco, mismas series).
    // applyRotation:false inicia la sesión con la rutina original (p. ej. «volver al original» sólo hoy).
    const rot = body.routineDayId && body.applyRotation !== false ? rotationForDay(ctx, body.routineDayId, startedAt) : null;
    const slotOf = new Map((rot?.slots ?? []).map((s) => [s.routineExerciseId, s]));
    let pos = 0;
    for (const re of items) {
      const planned = slotOf.get(String(re.id));
      // Si el hueco se editó después de generar el plan (otro ejercicio o reactivado), manda la rutina
      const slot = planned && planned.originalExerciseId === re.exerciseId && planned.reasonCode !== 'inactive' ? planned : undefined;
      if (slot?.kind === 'excluded') continue;
      const exerciseId = slot?.exerciseId ?? re.exerciseId;
      create(ctx, 'workout-exercises', { workoutId: w.id, exerciseId, routineExerciseId: re.id, position: pos++, supersetGroup: re.supersetGroup ?? null });
      if (slot?.kind === 'combined' && slot.combinedWith) {
        create(ctx, 'workout-exercises', { workoutId: w.id, exerciseId: slot.combinedWith.exerciseId, routineExerciseId: re.id, position: pos++, supersetGroup: re.supersetGroup ?? null });
      }
    }
    return workoutFull(ctx, String(w.id));
  });
}

export function workoutFull(ctx: Ctx, id: string) {
  const w = findById(ctx, 'workouts', id);
  if (!w) throw notFound('Entrenamiento');
  const exercises = all(ctx.db, 'SELECT id FROM workout_exercises WHERE workout_id = ? AND deleted_at IS NULL ORDER BY position', id).map((r) => {
    const we = findById(ctx, 'workout-exercises', String(r.id))!;
    const sets = all(ctx.db, 'SELECT id FROM workout_sets WHERE workout_exercise_id = ? AND deleted_at IS NULL ORDER BY position', r.id).map((s) => findById(ctx, 'workout-sets', String(s.id))!);
    return { ...we, exercise: findById(ctx, 'exercises', String(we.exerciseId)), sets };
  });
  // Marca informativa (no se guarda): qué ejercicios vienen del plan de rotación y a cuál sustituyen
  const rot = w.routineDayId ? rotationForDay(ctx, String(w.routineDayId), String(w.startedAt)) : null;
  if (rot) {
    const slotOf = new Map(rot.slots.map((s) => [s.routineExerciseId, s]));
    for (const e of exercises as Array<Rec & { rotation?: unknown }>) {
      const s = e.routineExerciseId ? slotOf.get(String(e.routineExerciseId)) : undefined;
      if (!s || s.kind === 'stable' || s.kind === 'excluded') continue;
      const planned = e.exerciseId === s.exerciseId ? s.sets : s.combinedWith && e.exerciseId === s.combinedWith.exerciseId ? s.combinedWith.sets : null;
      if (planned === null) continue; // el usuario lo cambió a mano: ya no es el ejercicio del plan
      e.rotation = { planId: rot.planId, week: rot.week, kind: s.kind, originalExerciseId: s.originalExerciseId, plannedSets: planned, reason: s.reason };
    }
  }
  return { ...w, exercises };
}

export function activeWorkout(ctx: Ctx) {
  const r = get(ctx.db, "SELECT id FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND status IN ('in_progress','paused') ORDER BY started_at DESC LIMIT 1", ctx.userId);
  return r ? workoutFull(ctx, String(r.id)) : null;
}

export function pauseWorkout(ctx: Ctx, id: string, at = nowIso()) {
  const w = findById(ctx, 'workouts', id);
  if (!w) throw notFound('Entrenamiento');
  if (w.status !== 'in_progress') throw invalidState('Sólo se puede pausar una sesión en curso');
  return update(ctx, 'workouts', id, { status: 'paused', pausedAt: at });
}
export function resumeWorkout(ctx: Ctx, id: string, at = nowIso()) {
  const w = findById(ctx, 'workouts', id);
  if (!w) throw notFound('Entrenamiento');
  if (w.status !== 'paused') throw invalidState('La sesión no está pausada');
  const extra = w.pausedAt ? Math.max(0, Math.round((Date.parse(at) - Date.parse(String(w.pausedAt))) / 1000)) : 0;
  return update(ctx, 'workouts', id, { status: 'in_progress', pausedAt: null, pausedSeconds: Number(w.pausedSeconds) + extra });
}

/** Series de un entrenamiento con su ejercicio (para cálculos). */
export function workoutSets(ctx: Ctx, workoutId: string): Array<SetLike & Rec> {
  return all(
    ctx.db,
    `SELECT s.id, we.exercise_id, s.set_type, s.warmup_kind, s.reps, s.weight_kg, s.effective_load_kg, s.completed, s.verification_status, s.duration_seconds, s.load_type, s.rest_seconds
       FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
      WHERE we.workout_id = ? AND s.deleted_at IS NULL AND we.deleted_at IS NULL ORDER BY we.position, s.position`,
    workoutId,
  ).map(rowToSet);
}
const rowToSet = (r: Rec): SetLike & Rec => ({
  id: String(r.id),
  exerciseId: String(r.exercise_id),
  setType: r.set_type as SetLike['setType'],
  reps: r.reps == null ? null : Number(r.reps),
  weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
  effectiveLoadKg: r.effective_load_kg == null ? null : Number(r.effective_load_kg),
  completed: Number(r.completed) === 1,
  verificationStatus: r.verification_status as SetLike['verificationStatus'],
  durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
  loadType: (r.load_type as string | null) ?? null,
  warmupKind: (r.warmup_kind as SetLike['warmupKind']) ?? null,
  restSeconds: r.rest_seconds == null ? null : Number(r.rest_seconds),
  startedAt: r.started_at,
});

export function finishWorkout(ctx: Ctx, id: string, body: { endedAt?: string; energy?: number; fatigue?: number; difficulty?: number; notes?: string; discomfort?: boolean; discomfortNotes?: string; warmupSeconds?: number; cooldownSeconds?: number } = {}) {
  return transaction(ctx.db, () => {
    const w = findById(ctx, 'workouts', id);
    if (!w) throw notFound('Entrenamiento');
    if (w.status === 'discarded') throw invalidState('Entrenamiento descartado');
    let pausedSeconds = Number(w.pausedSeconds);
    const endedAt = body.endedAt ?? (w.endedAt as string | null) ?? nowIso();
    if (w.status === 'paused' && w.pausedAt) pausedSeconds += Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(String(w.pausedAt))) / 1000));
    const patch: Rec = { status: 'finished', endedAt, pausedSeconds, pausedAt: null };
    for (const k of ['energy', 'fatigue', 'difficulty', 'notes', 'discomfort', 'discomfortNotes', 'warmupSeconds', 'cooldownSeconds'] as const) if (body[k] !== undefined) patch[k] = body[k];
    update(ctx, 'workouts', id, patch);
    return recalculateWorkout(ctx, id);
  });
}

/** (Re)calcula el resumen de un entrenamiento y actualiza los récords afectados. */
export function recalculateWorkout(ctx: Ctx, id: string) {
  const w = findById(ctx, 'workouts', id);
  if (!w) throw notFound('Entrenamiento');
  const sets = workoutSets(ctx, id);
  let plannedSets: number | null = null;
  let previous: { workoutId: string; sets: SetLike[] } | null = null;
  if (w.routineDayId) {
    const p = get(ctx.db, 'SELECT COALESCE(SUM(sets_min),0) AS n FROM routine_exercises WHERE routine_day_id = ? AND deleted_at IS NULL AND is_active = 1', w.routineDayId);
    plannedSets = Number(p?.n ?? 0) || null;
    const prev = get(ctx.db, "SELECT id FROM workouts WHERE user_id = ? AND routine_day_id = ? AND id <> ? AND status = 'finished' AND deleted_at IS NULL AND started_at < ? ORDER BY started_at DESC LIMIT 1", ctx.userId, w.routineDayId, id, w.startedAt);
    if (prev) previous = { workoutId: String(prev.id), sets: workoutSets(ctx, String(prev.id)) };
  } else {
    const prev = get(ctx.db, "SELECT id FROM workouts WHERE user_id = ? AND title = ? AND id <> ? AND status = 'finished' AND deleted_at IS NULL AND started_at < ? ORDER BY started_at DESC LIMIT 1", ctx.userId, w.title, id, w.startedAt);
    if (prev) previous = { workoutId: String(prev.id), sets: workoutSets(ctx, String(prev.id)) };
  }
  const exerciseIds = [...new Set(sets.map((s) => s.exerciseId))];
  const before = new Map<string, number>();
  for (const exId of exerciseIds) for (const r of all(ctx.db, 'SELECT record_type, value FROM personal_records WHERE user_id = ? AND exercise_id = ? AND deleted_at IS NULL', ctx.userId, exId)) before.set(`${exId}|${String(r.record_type)}`, Number(r.value));
  rebuildRecords(ctx, exerciseIds);
  const newRecords: Array<{ exerciseId: string; recordType: 'max_weight' | 'max_reps' | 'max_volume_set' | 'est_1rm'; value: number; previous: number | null }> = [];
  for (const r of all(ctx.db, `SELECT exercise_id, record_type, value, workout_set_id FROM personal_records WHERE user_id = ? AND deleted_at IS NULL AND workout_set_id IN (${sets.map(() => '?').join(',') || "''"})`, ctx.userId, ...sets.map((s) => s.id))) {
    const prev = before.get(`${String(r.exercise_id)}|${String(r.record_type)}`) ?? null;
    if (prev === null || Number(r.value) > prev) newRecords.push({ exerciseId: String(r.exercise_id), recordType: r.record_type as 'max_weight', value: Math.round(Number(r.value) * 100) / 100, previous: prev });
  }
  // Tiempos de calentamiento / vuelta a la calma: campo del entrenamiento o, si falta, sesiones vinculadas
  const timeOf = (kind: string): number | null => {
    const field = kind === 'warmup' ? w.warmupSeconds : w.cooldownSeconds;
    if (field != null) return Number(field);
    const r = get(ctx.db, "SELECT SUM(active_seconds) AS s, COUNT(*) AS n FROM warmup_sessions WHERE workout_id = ? AND user_id = ? AND kind = ? AND deleted_at IS NULL AND status IN ('completed','partial')", id, ctx.userId, kind);
    return r && Number(r.n) > 0 && r.s != null ? Number(r.s) : null;
  };
  const summary = summarize({
    startedAt: String(w.startedAt),
    endedAt: String(w.endedAt ?? nowIso()),
    pausedSeconds: Number(w.pausedSeconds),
    sets,
    plannedSets,
    previous,
    feelings: { energy: (w.energy as number) ?? null, fatigue: (w.fatigue as number) ?? null, difficulty: (w.difficulty as number) ?? null },
    warmupSeconds: timeOf('warmup'),
    cooldownSeconds: timeOf('cooldown'),
    newRecords,
    notes: (w.notes as string | null) ?? null,
    discomfort: Boolean(w.discomfort) || Boolean(get(ctx.db, 'SELECT 1 FROM workout_exercises WHERE workout_id = ? AND discomfort = 1 AND deleted_at IS NULL', id)),
  });
  update(ctx, 'workouts', id, { summary }, { internal: true, origin: 'system' });
  return summary;
}

/** Recalcula récords de los ejercicios dados desde todas las series válidas (verificadas, no fallidas). */
export function rebuildRecords(ctx: Ctx, exerciseIds: string[]): void {
  for (const exId of exerciseIds) {
    const rows = all(
      ctx.db,
      `SELECT s.id, we.exercise_id, s.set_type, s.reps, s.weight_kg, s.effective_load_kg, s.completed, s.verification_status, s.load_type, w.started_at
         FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
        WHERE w.user_id = ? AND we.exercise_id = ? AND s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL
          AND w.status <> 'discarded' ORDER BY w.started_at, s.position`,
      ctx.userId, exId,
    ).map(rowToSet);
    const best = bestRecords(rows);
    const types = ['max_weight', 'max_reps', 'max_volume_set', 'est_1rm'];
    for (const type of types) {
      const cand = best.find((b) => b.recordType === type);
      const existing = get(ctx.db, 'SELECT id, value, workout_set_id FROM personal_records WHERE user_id = ? AND exercise_id = ? AND record_type = ? AND deleted_at IS NULL', ctx.userId, exId, type);
      if (!cand) {
        if (existing) softDelete(ctx, 'personal-records', String(existing.id), { origin: 'system' });
        continue;
      }
      const achievedAt = String(rows.find((r) => r.id === cand.setId)?.startedAt ?? nowIso());
      if (!existing) create(ctx, 'personal-records', { exerciseId: exId, recordType: type, value: cand.value, workoutSetId: cand.setId, achievedAt }, { internal: true, origin: 'system' });
      else if (Number(existing.value) !== cand.value || existing.workout_set_id !== cand.setId) update(ctx, 'personal-records', String(existing.id), { value: cand.value, workoutSetId: cand.setId, achievedAt }, { internal: true, origin: 'system' });
    }
  }
}

// ------------------------------------------------------------------ Estadísticas
export function exerciseStats(ctx: Ctx, exerciseId: string) {
  const ex = findById(ctx, 'exercises', exerciseId);
  if (!ex) throw notFound('Ejercicio');
  const rows = all(
    ctx.db,
    `SELECT s.id, we.exercise_id, s.set_type, s.reps, s.weight_kg, s.weight_value, s.weight_unit, s.effective_load_kg, s.completed, s.verification_status, w.id AS workout_id, w.started_at
       FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
      WHERE w.user_id = ? AND we.exercise_id = ? AND s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL AND w.status <> 'discarded'
      ORDER BY w.started_at, s.position`,
    ctx.userId, exerciseId,
  );
  const byWorkout = new Map<string, { workoutId: string; date: string; topWeightKg: number | null; totalReps: number; volumeKg: number; best1RM: number | null; sets: Rec[]; excluded: number }>();
  for (const r of rows) {
    const s = rowToSet(r);
    const k = String(r.workout_id);
    const e = byWorkout.get(k) ?? { workoutId: k, date: String(r.started_at), topWeightKg: null, totalReps: 0, volumeKg: 0, best1RM: null, sets: [], excluded: 0 };
    e.sets.push({ id: s.id, setType: s.setType, reps: s.reps, weightValue: r.weight_value, weightUnit: r.weight_unit, weightKg: s.weightKg, verificationStatus: s.verificationStatus });
    if (isValidForStats(s)) {
      e.totalReps += s.reps ?? 0;
      e.volumeKg += setVolumeKg(s);
      if (s.weightKg != null) e.topWeightKg = Math.max(e.topWeightKg ?? 0, s.weightKg);
      const est = s.effectiveLoadKg != null && s.reps ? epley1RM(s.effectiveLoadKg, s.reps) : null;
      if (est != null) e.best1RM = Math.max(e.best1RM ?? 0, est);
    } else if (isWorkingSet(s)) e.excluded++;
    byWorkout.set(k, e);
  }
  const records = all(ctx.db, 'SELECT id FROM personal_records WHERE user_id = ? AND exercise_id = ? AND deleted_at IS NULL', ctx.userId, exerciseId).map((r) => findById(ctx, 'personal-records', String(r.id)));
  return { exercise: ex, history: [...byWorkout.values()], records };
}

export function overview(ctx: Ctx, from?: string, to?: string) {
  // Días locales del usuario, no UTC: el domingo a las 21:00 en Bogotá sigue siendo domingo
  const tz = userTimeZone(ctx);
  const f = from ? dayStart(from, tz) : '0000-01-01';
  const t = to ? dayStart(to, tz, 1) : '9999-12-31';
  const ws = all(ctx.db, "SELECT id, started_at, ended_at, paused_seconds, routine_day_id, summary FROM workouts WHERE user_id = ? AND deleted_at IS NULL AND status = 'finished' AND julianday(started_at) >= julianday(?) AND julianday(started_at) < julianday(?) ORDER BY started_at", ctx.userId, f, t);
  let volume = 0;
  let reps = 0;
  let sets = 0;
  let duration = 0;
  const compliance: number[] = [];
  for (const w of ws) {
    const s = workoutSets(ctx, String(w.id));
    volume += s.reduce((a, x) => a + setVolumeKg(x), 0);
    const working = s.filter(isWorkingSet);
    reps += working.reduce((a, x) => a + (x.reps ?? 0), 0);
    sets += working.length;
    if (w.ended_at) duration += Math.max(0, (Date.parse(String(w.ended_at)) - Date.parse(String(w.started_at))) / 1000 - Number(w.paused_seconds));
    const sum = w.summary ? JSON.parse(String(w.summary)) : null;
    if (sum?.routineCompliance != null) compliance.push(sum.routineCompliance);
  }
  const first = ws[0]?.started_at ? Date.parse(String(ws[0].started_at)) : null;
  const last = ws.length ? Date.parse(String(ws[ws.length - 1]!.started_at)) : null;
  const weeks = first && last ? Math.max(1, (last - first) / (7 * 86400000)) : null;
  return {
    workouts: ws.length,
    completedSets: sets,
    totalReps: reps,
    validVolumeKg: volume,
    totalDurationSeconds: Math.round(duration),
    workoutsPerWeek: weeks ? ws.length / weeks : null,
    routineCompliance: compliance.length ? compliance.reduce((a, b) => a + b, 0) / compliance.length : null,
  };
}

export function weeklyVolume(ctx: Ctx, weeks = 12) {
  const tz = userTimeZone(ctx);
  const since = new Date(Date.now() - weeks * 7 * 86400000).toISOString();
  const rows = all(
    ctx.db,
    `SELECT s.id, we.exercise_id, s.set_type, s.reps, s.weight_kg, s.effective_load_kg, s.completed, s.verification_status, w.started_at, m.slug AS muscle
       FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
       JOIN exercises e ON e.id = we.exercise_id LEFT JOIN muscles m ON m.id = e.primary_muscle_id
      WHERE w.user_id = ? AND w.deleted_at IS NULL AND s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.status = 'finished' AND w.started_at >= ?`,
    ctx.userId, since,
  );
  const out = new Map<string, { week: string; muscle: string; sets: number; volumeKg: number }>();
  for (const r of rows) {
    const s = rowToSet(r);
    if (!isValidForStats(s)) continue;
    const week = isoWeekStart(String(r.started_at), tz);
    const k = `${week}|${String(r.muscle ?? 'otro')}`;
    const e = out.get(k) ?? { week, muscle: String(r.muscle ?? 'otro'), sets: 0, volumeKg: 0 };
    e.sets++;
    e.volumeKg += setVolumeKg(s);
    out.set(k, e);
  }
  return [...out.values()].sort((a, b) => a.week.localeCompare(b.week) || a.muscle.localeCompare(b.muscle));
}

/** Lunes (YYYY-MM-DD) de la semana local de un instante. */
export function isoWeekStart(iso: string, timeZone = 'America/Bogota'): string {
  const d = new Date(`${localDate(iso, timeZone)}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export function bodyweightSeries(ctx: Ctx) {
  const rows = all(ctx.db, 'SELECT measured_at, weight_kg FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL ORDER BY measured_at', ctx.userId);
  return movingAverage7(rows.map((r) => ({ date: String(r.measured_at), weightKg: Number(r.weight_kg) })));
}

/** Promedio móvil de 7 días naturales (incluye el día actual y los 6 anteriores). */
export function movingAverage7(points: Array<{ date: string; weightKg: number }>) {
  return points.map((p) => {
    const t = Date.parse(p.date);
    const win = points.filter((q) => {
      const tq = Date.parse(q.date);
      return tq <= t && tq > t - 7 * 86400000;
    });
    return { ...p, avg7Kg: win.reduce((a, q) => a + q.weightKg, 0) / win.length, samples: win.length };
  });
}

export function phaseComparison(ctx: Ctx) {
  const tz = userTimeZone(ctx);
  const phases = all(ctx.db, 'SELECT id FROM training_phases WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date', ctx.userId).map((r) => findById(ctx, 'training-phases', String(r.id))!);
  return phases.map((p) => {
    const ov = overview(ctx, String(p.startDate), (p.endDate as string | null) ?? undefined);
    const bw = all(ctx.db, 'SELECT weight_kg FROM body_measurements WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL AND julianday(measured_at) >= julianday(?) AND julianday(measured_at) < julianday(?) ORDER BY measured_at', ctx.userId, dayStart(String(p.startDate), tz), p.endDate ? dayStart(String(p.endDate), tz, 1) : '9999-12-31');
    return { phase: p, ...ov, bodyweightStartKg: bw[0] ? Number(bw[0].weight_kg) : null, bodyweightEndKg: bw.length ? Number(bw[bw.length - 1]!.weight_kg) : null };
  });
}
