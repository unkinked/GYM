import { describe, expect, it } from 'vitest';
import {
  calculateBarbellLoad,
  calculateEffectiveLoadKg,
  estimate1RM,
  formatWeight,
  lbToKg,
  suggestScaleWeight,
} from '@/utils/weights';

describe('Conversión de pesos y calculadora de barra', () => {
  it('convierte escalas de máquina en libras a kilogramos con precisión exacta', () => {
    expect(Number(lbToKg(85).toFixed(2))).toBe(38.56);
    expect(Number(lbToKg(100).toFixed(2))).toBe(45.36);
    expect(Number(lbToKg(115).toFixed(2))).toBe(52.16);
    expect(Number(lbToKg(130).toFixed(2))).toBe(58.97);
  });

  it('calcula barra de 20 kg + discos de 20 kg y 5 kg por lado = 70 kg', () => {
    const res = calculateBarbellLoad(
      { value: 20, unit: 'kg' },
      [
        { value: 20, unit: 'kg' },
        { value: 5, unit: 'kg' },
      ],
    );
    expect(res.barKg).toBe(20);
    expect(res.leftPlatesKg).toBe(25);
    expect(res.rightPlatesKg).toBe(25);
    expect(res.totalKg).toBe(70);
    expect(res.isSymmetric).toBe(true);
  });

  it('soporta barras asimétricas y sin barra', () => {
    const asym = calculateBarbellLoad(
      null,
      [{ value: 10, unit: 'kg' }],
      [{ value: 5, unit: 'kg' }],
    );
    expect(asym.totalKg).toBe(15);
    expect(asym.isSymmetric).toBe(false);
  });

  it('calcula carga efectiva para mancuernas, lastre, asistencia y niveles desconocidos', () => {
    expect(
      calculateEffectiveLoadKg({
        loadType: 'dumbbell',
        weightValue: 22,
        weightUnit: 'kg',
        weightEntryMode: 'per_hand',
        laterality: 'bilateral',
      }),
    ).toBe(44);

    expect(
      calculateEffectiveLoadKg({
        loadType: 'bodyweight_plus',
        weightValue: 10,
        weightUnit: 'kg',
        weightEntryMode: 'total',
        bodyweightKg: 79,
      }),
    ).toBe(89);

    expect(
      calculateEffectiveLoadKg({
        loadType: 'assisted',
        weightValue: 20,
        weightUnit: 'kg',
        weightEntryMode: 'total',
        bodyweightKg: 79,
      }),
    ).toBe(59);

    expect(
      calculateEffectiveLoadKg({
        loadType: 'machine_level',
        weightValue: null,
        weightUnit: 'kg',
        weightEntryMode: 'total',
      }),
    ).toBeNull();
  });

  it('estima 1RM por Epley y sugiere valores reales de una escala sin inventarlos', () => {
    expect(Number(estimate1RM(70, 10).toFixed(2))).toBe(93.33);
    const suggested = suggestScaleWeight(45, [85, 100, 115, 130], 'lb', 'nearest');
    expect(suggested?.value).toBe(100);
    expect(formatWeight(suggested?.kg, 2)).toBe('45.36');
  });
});
