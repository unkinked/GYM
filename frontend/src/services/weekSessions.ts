import type { RoutineDay, Workout } from '@/types/api';
import { getCurrentWeekDates, toIsoDate } from '@/utils/dates';

/**
 * Entrenamiento terminado esta semana que cumple un día de la rutina: el que se inició desde ese día o, si no
 * pertenece a otro día de la rutina (p. ej. viene de otro PC), el que se hizo en esa fecha.
 */
export function finishedSessionFor(
  day: Pick<RoutineDay, 'id' | 'weekday'>,
  days: Array<Pick<RoutineDay, 'id'>>,
  workouts: Workout[],
  now: Date = new Date(),
): Workout | null {
  const week = getCurrentWeekDates(now);
  const dates = new Set(week.map((d) => d.isoDate));
  const own = week.find((d) => d.weekday === day.weekday)?.isoDate;
  const known = new Set(days.map((d) => d.id));
  const done = workouts.filter((w) => !w.deletedAt && w.status === 'finished' && dates.has(toIsoDate(new Date(w.startedAt))));
  return (
    done.find((w) => w.routineDayId === day.id) ??
    done.find((w) => toIsoDate(new Date(w.startedAt)) === own && !(w.routineDayId && known.has(w.routineDayId))) ??
    null
  );
}
