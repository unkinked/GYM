import { describe, it, expect } from 'vitest';
import { LB_TO_KG, barbellTotal, computeLoad, convert, dualScaleCounterpart, epley1RM, fromKg, nextInScale, platesForTarget, snapToScale, toKg } from '../src/domain/weights.js';

const SCALE_LB = [10, 25, 40, 55, 70, 85, 100, 115, 130];

describe('conversión kg/lb', () => {
  it('usa 1 lb = 0.45359237 kg exacto', () => {
    expect(LB_TO_KG).toBe(0.45359237);
    expect(toKg(100, 'lb')).toBe(45.359237);
    expect(toKg(1, 'lb')).toBe(0.45359237);
    expect(toKg(52, 'kg')).toBe(52);
  });
  it('ida y vuelta sin error acumulado apreciable', () => {
    let v = 85;
    for (let i = 0; i < 1000; i++) v = fromKg(toKg(v, 'lb'), 'lb');
    expect(Math.abs(v - 85)).toBeLessThan(1e-9);
    expect(convert(20, 'kg', 'lb')).toBeCloseTo(44.0924524, 6);
  });
});

describe('barras y discos', () => {
  it('barra 20 kg + 20 y 5 por lado = 70 kg', () => {
    const r = barbellTotal({ value: 20, unit: 'kg' }, [{ value: 20, unit: 'kg' }, { value: 5, unit: 'kg' }]);
    expect(r.totalKg).toBe(70);
    expect(r.perSideKg).toBe(25);
    expect(r.plateCount).toBe(4);
  });
  it('mezcla de discos en libras', () => {
    const r = barbellTotal({ value: 45, unit: 'lb' }, [{ value: 45, unit: 'lb' }]);
    expect(r.totalKg).toBeCloseTo(135 * LB_TO_KG, 12);
  });
  it('descompone un objetivo con los discos disponibles', () => {
    const plates = platesForTarget(70, { value: 20, unit: 'kg' }, [{ value: 20, unit: 'kg', pairs: 2 }, { value: 5, unit: 'kg', pairs: 2 }, { value: 2.5, unit: 'kg', pairs: 2 }]);
    expect(plates?.map((p) => p.value)).toEqual([20, 5]);
    expect(platesForTarget(71, { value: 20, unit: 'kg' }, [{ value: 20, unit: 'kg', pairs: 2 }])).toBeNull();
  });
});

describe('mancuernas', () => {
  it('26 kg por mano bilateral simultáneo = 52 kg combinados; se conserva 26 como valor', () => {
    const r = computeLoad({ loadType: 'dumbbell', weightValue: 26, weightUnit: 'kg', weightEntryMode: 'per_hand', laterality: 'bilateral' });
    expect(r.weightKg).toBe(26);
    expect(r.effectiveLoadKg).toBe(52);
  });
  it('alterno o unilateral NO se multiplica por dos', () => {
    expect(computeLoad({ loadType: 'dumbbell', weightValue: 14, weightEntryMode: 'per_hand', laterality: 'alternating' }).effectiveLoadKg).toBe(14);
    expect(computeLoad({ loadType: 'dumbbell', weightValue: 30, weightEntryMode: 'per_hand', laterality: 'unilateral' }).effectiveLoadKg).toBe(30);
  });
  it('mancuerna registrada como total no se duplica', () => {
    expect(computeLoad({ loadType: 'dumbbell', weightValue: 30, weightEntryMode: 'total' }).effectiveLoadKg).toBe(30);
  });
});

describe('peso corporal, lastre y asistencia', () => {
  it('asistido = corporal − asistencia', () => {
    expect(computeLoad({ loadType: 'assisted', assistKg: 25, bodyweightKg: 77 }).effectiveLoadKg).toBe(52);
    expect(computeLoad({ loadType: 'assisted', assistKg: 100, bodyweightKg: 77 }).effectiveLoadKg).toBe(0);
  });
  it('asistido sin peso corporal: carga desconocida, no se inventa', () => {
    const r = computeLoad({ loadType: 'assisted', assistKg: 25 });
    expect(r.effectiveLoadKg).toBeNull();
    expect(r.known).toBe(false);
  });
  it('lastre = corporal + lastre', () => {
    expect(computeLoad({ loadType: 'bodyweight_plus', addedKg: 10, bodyweightKg: 78 }).effectiveLoadKg).toBe(88);
  });
  it('niveles de máquina y tiempo/distancia sin carga conocida', () => {
    expect(computeLoad({ loadType: 'machine_level', machineLevel: 7 }).effectiveLoadKg).toBeNull();
    expect(computeLoad({ loadType: 'time_distance' }).effectiveLoadKg).toBeNull();
  });
  it('máquina en libras conserva valor exacto', () => {
    expect(computeLoad({ loadType: 'machine_weight', weightValue: 85, weightUnit: 'lb' }).weightKg).toBe(85 * 0.45359237);
  });
});

describe('escalas de máquinas', () => {
  it('sugiere sólo pesos disponibles', () => {
    const s = snapToScale(45, SCALE_LB, 'lb');
    expect(s?.value).toBe(100);
    expect(SCALE_LB).toContain(s!.value);
    expect(snapToScale(45, SCALE_LB, 'lb', 'up')?.value).toBe(100);
    expect(snapToScale(45, SCALE_LB, 'lb', 'down')?.value).toBe(85);
    expect(snapToScale(500, SCALE_LB, 'lb', 'up')?.value).toBe(130);
    expect(nextInScale(toKg(115, 'lb'), SCALE_LB, 'lb')?.value).toBe(130);
    expect(nextInScale(toKg(130, 'lb'), SCALE_LB, 'lb')).toBeNull();
  });
  it('doble escala por posición', () => {
    expect(dualScaleCounterpart(85, SCALE_LB, [5, 11, 18, 25, 32, 39, 45, 52, 59])).toBe(39);
  });
  it('Epley', () => {
    expect(epley1RM(100, 1)).toBe(100);
    expect(epley1RM(60, 10)).toBeCloseTo(80, 10);
    expect(epley1RM(60, 20)).toBeNull();
  });
});
