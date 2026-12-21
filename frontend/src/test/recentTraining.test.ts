import { describe, expect, it } from 'vitest';
import { recentLoad } from '@/services/recentTraining';

describe('Carga reciente', () => {
  const row = { slug: 'pecho', sets: 8, hours: 12, secondary: false };
  it('descarta fechas futuras, vacías y fuera de ventana', () => {
    expect(recentLoad([-1, 72, NaN].map(hours => ({ ...row, hours })))).toEqual([]);
    expect(recentLoad([{ ...row, sets: 0 }])).toEqual([]);
  });
  it('reduce la contribución con el tiempo y el trabajo indirecto', () => {
    const [direct, indirect, old] = recentLoad([row, { ...row, slug: 'triceps', secondary: true }, { ...row, slug: 'espalda', hours: 60 }]);
    expect(direct.level).toBe('Alta');
    expect(indirect.score).toBe(direct.score / 2);
    expect(old.level).toBe('Baja');
  });
  it('acumula por músculo y muestra las horas desde la última sesión', () => {
    expect(recentLoad([row, { ...row, hours: 6 }])).toMatchObject([{ hours: 6, sets: 16 }]);
  });
});
