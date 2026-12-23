import { describe, expect, it } from 'vitest';
import { finishedSessionFor } from '@/services/weekSessions';
import type { Workout } from '@/types/api';

const NOW = new Date(2026, 11, 23, 10); // miércoles
const days = Array.from({ length: 7 }, (_, i) => ({ id: `dia-${i + 1}`, weekday: i + 1 }));
const workout = (id: string, day: number, routineDayId: string | null, extra: Partial<Workout> = {}) =>
  ({ id, routineDayId, status: 'finished', deletedAt: null, startedAt: new Date(2026, 11, day, 17).toISOString(), ...extra }) as Workout;
const done = (weekday: number, ...list: Workout[]) => finishedSessionFor(days[weekday - 1]!, days, list, NOW)?.id ?? null;

describe('Días de la rutina ya entrenados esta semana', () => {
  it('reconoce el entrenamiento de ayer aunque venga de la rutina de otro PC', () => {
    const w = workout('ayer', 22, 'rutina-del-otro-pc');
    expect(done(2, w)).toBe('ayer');
    expect(done(3, w)).toBeNull();
  });

  it('un día adelantado cuenta para su rutina y no para la fecha en que se hizo', () => {
    const w = workout('adelantado', 22, 'dia-4');
    expect(done(4, w)).toBe('adelantado');
    expect(done(2, w)).toBeNull();
  });

  it('no cuentan los de otra semana, los borrados ni los que no se terminaron', () => {
    expect(done(2, workout('viejo', 15, 'dia-2'), workout('borrado', 22, 'dia-2', { deletedAt: NOW.toISOString() }), workout('abierto', 22, 'dia-2', { status: 'in_progress' }))).toBeNull();
  });
});
