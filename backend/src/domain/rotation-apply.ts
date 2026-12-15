/**
 * Aplicación del plan de rotación a una sesión concreta.
 *
 * Referencia para la app (que debe hacer lo mismo sin conexión):
 *  - La fecha se toma en la zona horaria del usuario (preferences.timezone, por defecto America/Bogota),
 *    no en UTC: un domingo a las 21:00 en Bogotá sigue siendo domingo.
 *  - Semana del ciclo = floor(días desde cycleStart / 7) + 1. Fuera de 1..weeks no hay rotación.
 *  - Se usa el plan con status "applied" de la rutina del día con cycleStart <= fecha más reciente.
 */
import { get } from '../db/database.js';
import { type Ctx, findById } from '../db/repository.js';
import type { PlannedSlot } from './rotation.js';

const DAY_MS = 86_400_000;

/** Fecha local YYYY-MM-DD de un instante en una zona horaria IANA. */
export function localDate(at: string | number | Date, timeZone: string): string {
  const d = new Date(at);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function userTimeZone(ctx: Ctx, fallback = 'America/Bogota'): string {
  const r = get(ctx.db, 'SELECT timezone FROM preferences WHERE user_id = ? AND deleted_at IS NULL', ctx.userId);
  return r?.timezone ? String(r.timezone) : fallback;
}

/** Semana del ciclo (1..weeks) para una fecha local, o null si queda fuera. */
export function cycleWeek(cycleStart: string, date: string, weeks: number): number | null {
  const diff = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${cycleStart.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
  if (diff < 0) return null;
  const w = Math.floor(diff / 7) + 1;
  return w <= weeks ? w : null;
}

export interface DayRotation {
  planId: string;
  week: number;
  cycleStart: string;
  date: string;
  slots: PlannedSlot[];
}

/** Plan aplicado vigente para una rutina en una fecha local. */
export function appliedPlanFor(ctx: Ctx, routineId: string, date: string): { plan: Record<string, unknown>; week: number | null; expired: boolean } | null {
  const r = get(ctx.db, "SELECT id FROM rotation_plans WHERE user_id = ? AND routine_id = ? AND status = 'applied' AND deleted_at IS NULL AND cycle_start <= ? ORDER BY cycle_start DESC, updated_at DESC LIMIT 1", ctx.userId, routineId, date);
  const plan = r ? findById(ctx, 'rotation-plans', String(r.id)) : null;
  if (!plan) return null;
  const weeks = Number(plan.weeks);
  const week = cycleWeek(String(plan.cycleStart), date, weeks);
  return { plan, week, expired: week === null };
}

/** Huecos del plan aplicado para un día de rutina en el instante `at` (o null si no hay rotación vigente). */
export function rotationForDay(ctx: Ctx, routineDayId: string, at: string, timeZone = userTimeZone(ctx)): DayRotation | null {
  const day = findById(ctx, 'routine-days', routineDayId);
  if (!day) return null;
  const date = localDate(at, timeZone);
  const found = appliedPlanFor(ctx, String(day.routineId), date);
  if (!found || found.week === null) return null;
  const data = found.plan.plan as { weeks?: Array<{ week: number; days: Array<{ routineDayId: string; slots: PlannedSlot[] }> }> } | undefined;
  const wk = data?.weeks?.find((w) => w.week === found.week);
  const d = wk?.days.find((x) => x.routineDayId === routineDayId);
  if (!d) return null;
  return { planId: String(found.plan.id), week: found.week, cycleStart: String(found.plan.cycleStart), date, slots: d.slots };
}
