import { describe, expect, it } from 'vitest';
import type { BodyMeasurement, Workout, WorkoutSet } from '@/types/api';
import { latestPerField, readNumberFields, weeklyVolume } from '@/utils/bodyProgress';
import { parseDecimal, parseHeightCm, parseScaleValues, rangeError } from '@/utils/numbers';
import { formatRecordValue, recordLabel } from '@/utils/records';
import { routineTargetsError } from '@/utils/routineTargets';
import { setCorrection, setLoadText, setStatus } from '@/utils/setDetail';
import { cutGoal } from '@/utils/trainingPhase';
import type { TrainingPhase } from '@/types/api';

describe('Entradas numéricas', () => {
  it('lee coma o punto decimal y nunca convierte lo ilegible en 0', () => {
    expect([parseDecimal('79,2'), parseDecimal(' 79.2 '), parseDecimal('')]).toEqual([79.2, 79.2, null]);
    expect([parseDecimal('1.234,5'), parseDecimal('80kg')]).toEqual([null, null]);
    expect(rangeError('', 20, 400)).toBeUndefined();
    expect(rangeError('7', 20, 400)).toBeTruthy();
  });

  it('altura: vacía borra, los metros pasan a cm y fuera de 100-250 se rechaza', () => {
    expect(parseHeightCm('')).toEqual({ ok: true, cm: null, converted: false });
    expect(parseHeightCm('178')).toEqual({ ok: true, cm: 178, converted: false });
    for (const raw of ['1.78', '1,78', '1,78 m']) expect(parseHeightCm(raw)).toEqual({ ok: true, cm: 178, converted: true });
    for (const raw of ['17', '99', '251', 'alto']) expect(parseHeightCm(raw).ok).toBe(false);
  });

  it('escala: la coma es decimal, se quitan unidades y se informa de lo ignorado', () => {
    expect(parseScaleValues('2,5 5 7,5\n10;12,5').values).toEqual([2.5, 5, 7.5, 10, 12.5]);
    expect(parseScaleValues('2,5').values).toEqual([2.5]);
    expect(parseScaleValues('85, 100, 115').values).toEqual([85, 100, 115]);
    expect(parseScaleValues('5,10,15').values).toEqual([5, 10, 15]);
    expect(parseScaleValues('16 kg 18,5kg tope 0 20 kilos')).toEqual({ values: [16, 18.5, 20], ignored: ['tope', '0'], unit: 'kg' });
    expect(parseScaleValues('10 kg 25 lb').unit).toBe('mixed');
  });

  it('formularios: exige algún valor y respeta los rangos', () => {
    const field = { key: 'energy', label: 'Energía', min: 1, max: 10, integer: true } as const;
    expect(readNumberFields([{ ...field, raw: ' ' }]).ok).toBe(false);
    expect(readNumberFields([{ ...field, raw: '7,5' }]).ok).toBe(false);
    expect(readNumberFields([{ ...field, raw: '7' }])).toEqual({ ok: true, values: { energy: 7 } });
  });

  it('objetivos de rutina: mínimo ≤ máximo y descanso ≥ 0', () => {
    const base = { setsMin: 3, setsMax: 4, repsMin: 8, repsMax: 12, restSeconds: 90, rirTarget: 2 };
    expect(routineTargetsError(base)).toBeNull();
    expect(routineTargetsError({ ...base, setsMax: null, restSeconds: 0 })).toBeNull();
    expect(routineTargetsError({ ...base, setsMin: 5 })).toMatch(/series/);
    expect(routineTargetsError({ ...base, repsMin: 15 })).toMatch(/repeticiones/);
    expect(routineTargetsError({ ...base, restSeconds: -10 })).toMatch(/descanso/);
  });
});

describe('Progreso', () => {
  const measurement = (measuredAt: string, values: Partial<BodyMeasurement>) =>
    ({ measuredAt, weightKg: null, waistCm: null, neckCm: null, ...values }) as BodyMeasurement;

  it('toma el último valor de cada medida, no sólo los del último registro', () => {
    const latest = latestPerField([
      measurement('2026-12-20T10:00:00Z', { neckCm: 38 }),
      measurement('2026-12-10T10:00:00Z', { weightKg: 79, waistCm: 82 }),
      measurement('2026-12-01T10:00:00Z', { weightKg: 81 }),
    ]);
    expect(latest).toMatchObject({ neckCm: 38, weightKg: 79, waistCm: 82 });
    expect(latestPerField([])).toBeNull();
  });

  it('agrupa por semanas de lunes a domingo aunque crucen de mes', () => {
    const w = (d: Date, volume: number) =>
      ({ startedAt: d.toISOString(), summary: { validVolumeKg: volume, totalReps: 10 } }) as Workout;
    const weeks = weeklyVolume([
      w(new Date(2026, 11, 7, 6), 50), // lunes
      w(new Date(2026, 11, 6, 23), 30), // domingo
      w(new Date(2026, 11, 1, 18), 20), // martes, misma semana que el lunes 30 de noviembre
      w(new Date(2026, 10, 30, 18), 10),
    ]);
    expect(weeks).toEqual([
      { monday: '2026-11-30', week: '30/11', volume: 60, reps: 30 },
      { monday: '2026-12-07', week: '7/12', volume: 50, reps: 10 },
    ]);
  });

  it('los récords de repeticiones no se muestran en kg', () => {
    expect(formatRecordValue('max_reps', 12)).toBe('12 reps');
    expect(formatRecordValue('max_weight', 82.5)).toBe('82.5 kg');
    expect(recordLabel('max_reps')).toBe('Repeticiones máximas');
  });

  it('la definición depende del peso, no de una fecha', () => {
    const phase = { type: 'volumen', targetWeightKg: 86 } as TrainingPhase;
    expect(cutGoal(phase, 70.5)).toMatchObject({ reached: false, text: expect.stringMatching(/faltan 15[.,]5 kg/) });
    expect(cutGoal(phase, 86)).toMatchObject({ reached: true });
    expect(cutGoal({ ...phase, targetWeightKg: null }, 70.5)).toBeNull();
    expect(cutGoal({ ...phase, type: 'definicion' }, 70.5)).toBeNull();
  });
});

describe('Detalle de entrenamiento', () => {
  const set = (values: Partial<WorkoutSet>) =>
    ({ machineLevel: null, weightValue: 20, weightUnit: 'kg', weightEntryMode: 'total', loadType: 'cable', setType: 'normal', completed: true, ...values }) as WorkoutSet;

  it('distingue series hechas de las que no', () => {
    expect(setStatus(set({}))).toEqual({ label: 'Hecha', done: true });
    expect(setStatus(set({ completed: false })).done).toBe(false);
    expect(setStatus(set({ setType: 'skipped' })).label).toBe('Omitida');
  });

  it('muestra el peso tal como se anotó', () => {
    expect(setLoadText(set({ weightEntryMode: 'per_hand' }))).toBe('20 kg por mano');
    expect(setLoadText(set({ weightValue: 40, weightUnit: 'lb' }))).toBe('40 lb');
    expect(setLoadText(set({ machineLevel: 7 }))).toBe('Nivel 7');
  });

  it('corrige sin perder unidad, ayuda ni nivel', () => {
    const input = { load: 44, unit: 'lb' as const, reps: 10, rir: null, done: true };
    expect(setCorrection(set({ setType: 'skipped' }), input)).toMatchObject({ weightValue: 44, weightUnit: 'lb', setType: 'normal' });
    expect(setCorrection(set({ loadType: 'assisted' }), input).assistKg).toBeCloseTo(19.96, 2);
    const level = setCorrection(set({ machineLevel: 5 }), { ...input, load: 6 });
    expect(level.machineLevel).toBe(6);
    expect(level).not.toHaveProperty('weightValue');
  });
});
