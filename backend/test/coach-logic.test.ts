/** RC6 · Reglas puras del coach (shared/logic/progression.ts): próxima sesión y próxima serie. */
import { describe, expect, it } from 'vitest';
import {
  localExplanation, planNextSession, suggestNextSet, suggestProgression,
  type CoachSessionInput, type NextSetInput, type ProgressionSession, type ProgressionSet,
} from '../../shared/logic/progression.js';
import { DEFAULT_PROGRESSION_PREFERENCES, LB_TO_KG, type WeightUnit } from '../../shared/types.js';

const set = (value: number, reps: number, rir: number | null = 2, unit: WeightUnit = 'kg', extra: Partial<ProgressionSet> = {}): ProgressionSet => ({
  setType: 'normal', weightValue: value, weightUnit: unit, weightKg: unit === 'lb' ? value * LB_TO_KG : value, reps, rir, rpe: null,
  completed: true, verificationStatus: 'verified', ...extra,
});
const session = (id: string, day: string, sets: ProgressionSet[], extra: Partial<ProgressionSession> = {}): ProgressionSession => ({
  workoutId: id, startedAt: `2026-12-${day}T12:00:00Z`, machineId: null, intensityClass: 'normal', discomfort: false, fatigue: null, sets, ...extra,
});
const base = (history: ProgressionSession[], extra: Partial<CoachSessionInput> = {}): CoachSessionInput => ({
  exerciseId: 'ex', routineExerciseId: null, machineId: null, intensityClass: 'normal', loadType: 'external',
  target: { sets: 3, repsMin: 8, repsMax: 12, rirTarget: 2 }, history,
  scale: { values: [55, 57.5, 60, 62.5, 65], unit: 'kg' }, phaseType: null, currentFatigue: null,
  prefs: { ...DEFAULT_PROGRESSION_PREFERENCES }, ...extra,
});
const top = (rir: number | null, unit: WeightUnit = 'kg', v = 60) => [set(v, 12, rir, unit), set(v, 12, rir, unit), set(v, 12, rir, unit)];

describe('planNextSession · próxima sesión equivalente', () => {
  it('sube al siguiente valor disponible sólo con RIR observado en todas las series', () => {
    const p = planNextSession(base([session('w1', '10', top(2))]));
    expect(p.outcome).toBe('INCREASE_WEIGHT');
    expect(p.suggested).toMatchObject({ weightValue: 62.5, weightUnit: 'kg', repsTarget: 8 });
    expect(p.codes).toEqual(expect.arrayContaining(['TOP_OF_RANGE', 'SINGLE_SESSION']));
    expect(p.effort.observed).toMatchObject({ rir: 2, source: 'rir', reliable: true, setsEvaluated: 3, setsWithEffort: 3 });
    expect(p.effort.target.rir).toBe(2);
    expect(p).toMatchObject({ requiresAcceptance: true, autoApply: false, rulesVersion: 2 });
  });

  it('sin RIR fiable (ausente, parcial o precargado) no sube: mantiene y deja la subida como opción', () => {
    const variants: ProgressionSet[][] = [
      top(null),
      [set(60, 12, 2), set(60, 12, 2), set(60, 12, null)],
      top(2).map((s) => ({ ...s, effortSource: 'prefilled' as const })),
    ];
    for (const sets of variants) {
      const p = planNextSession(base([session('w1', '10', sets)]));
      expect(p.base.outcome).toBe('INCREASE_WEIGHT'); // v1 subiría…
      expect(p.outcome).toBe('MAINTAIN_WEIGHT'); // …RC6 no
      expect(p.option).toMatchObject({ outcome: 'INCREASE_WEIGHT', weightValue: 62.5 });
      expect(p.suggested).toMatchObject({ weightValue: 60, repsTarget: 12 });
      expect(p.codes).toContain('NO_RELIABLE_EFFORT');
      expect(p.uncertainty).toBe('high');
      expect(p.effort.observed.reliable).toBe(false);
    }
  });

  it('salto de carga grande: progresa en repeticiones y deja el salto como decisión del usuario', () => {
    const p = planNextSession(base([session('w1', '10', top(2, 'kg', 20))], { scale: { values: [20, 25, 30], unit: 'kg' } }));
    expect(p.base.outcome).toBe('INCREASE_WEIGHT');
    expect(p.outcome).toBe('INCREASE_REPS');
    expect(p.codes).toContain('LOAD_JUMP_LARGE');
    expect(p.option).toMatchObject({ outcome: 'INCREASE_WEIGHT', weightValue: 25 });
    expect(p.suggested).toMatchObject({ weightValue: 20, repsTarget: 13 });
    expect(p.reasons.join(' ')).toMatch(/\+25%/);
    // Con un límite mayor, el mismo salto se acepta
    expect(planNextSession(base([session('w1', '10', top(2, 'kg', 20))], { scale: { values: [20, 25, 30], unit: 'kg' }, maxJumpPercent: 30 })).outcome).toBe('INCREASE_WEIGHT');
  });

  it('kg/lb: compara en kg y sugiere en la unidad original de la escala', () => {
    const lbScale = { values: [90, 100, 110, 120], unit: 'lb' as const };
    const p = planNextSession(base([session('w1', '10', top(2, 'lb', 100))], { scale: lbScale }));
    expect(p.outcome).toBe('INCREASE_WEIGHT');
    expect(p.suggested).toMatchObject({ weightValue: 110, weightUnit: 'lb', weightKg: 49.9 });
    expect(p.current).toMatchObject({ weightValue: 100, weightUnit: 'lb' });
    // Historial en kg (45.36 kg ≈ 100 lb) con escala en lb ⇒ misma sugerencia y aviso de unidades mezcladas
    const mixed = planNextSession(base([session('w1', '10', top(2, 'kg', 45.36))], { scale: lbScale }));
    expect(mixed.suggested).toMatchObject({ weightValue: 110, weightUnit: 'lb' });
    expect(mixed.codes).toContain('MIXED_UNITS');
  });

  it('duplicados: una sesión repetida no cuenta dos veces para confirmar en modo conservador', () => {
    const w = session('w1', '10', top(2));
    const prefs = { ...DEFAULT_PROGRESSION_PREFERENCES, bulkPriority: 'conservative' as const };
    // Sin deduplicar, v1 tomaría la copia como «segunda sesión» y subiría
    expect(suggestProgression({ ...base([w, { ...w }]), prefs }).outcome).toBe('INCREASE_WEIGHT');
    const p = planNextSession(base([w, { ...w }], { prefs }));
    expect(p.outcome).toBe('MAINTAIN_WEIGHT');
    expect(p.codes).toEqual(expect.arrayContaining(['DUPLICATES_IGNORED', 'CONSERVATIVE_CONFIRM']));
    // Dos sesiones reales distintas sí confirman
    expect(planNextSession(base([w, session('w0', '07', top(2))], { prefs })).outcome).toBe('INCREASE_WEIGHT');
  });

  it('carga reciente estimada: sólo contexto, nunca motivo de subida y separada de la fatiga declarada', () => {
    const within = [set(60, 10, 2), set(60, 9, 2), set(60, 9, 2)];
    const recentHigh = [{ slug: 'pecho', hours: 20, sets: 12, level: 'Alta' as const }];
    const recentLow = [{ slug: 'pecho', hours: 60, sets: 2, level: 'Baja' as const }];
    const without = planNextSession(base([session('w1', '10', within)]));
    const low = planNextSession(base([session('w1', '10', within)], { recentLoad: recentLow, primaryMuscleSlug: 'pecho' }));
    expect(low.outcome).toBe(without.outcome); // carga baja no provoca subida
    expect(low.outcome).toBe('INCREASE_REPS');
    expect(low.codes).toContain('RECENT_LOAD_CONTEXT');
    const high = planNextSession(base([session('w1', '10', top(2))], { recentLoad: recentHigh, primaryMuscleSlug: 'pecho' }));
    expect(high.outcome).toBe('INCREASE_WEIGHT'); // no se usa como medición para bloquear ni para subir
    expect(high.codes).toContain('RECENT_LOAD_HIGH');
    expect(high.reasons.join(' ')).toMatch(/indicador aproximado/);
    expect(high.context).toEqual({ declaredFatigue: null, recentLoad: recentHigh[0] });
    // Otro músculo ⇒ sin contexto; fatiga declarada ausente sigue siendo null (no 0)
    const other = planNextSession(base([session('w1', '10', top(2))], { recentLoad: recentHigh, primaryMuscleSlug: 'espalda' }));
    expect(other.context.recentLoad).toBeNull();
    // La fatiga DECLARADA sí bloquea la subida
    const tired = planNextSession(base([session('w1', '10', top(2))], { currentFatigue: 9 }));
    expect(tired.outcome).toBe('MAINTAIN_WEIGHT');
    expect(tired.codes).toContain('HIGH_DECLARED_FATIGUE');
    expect(tired.context.declaredFatigue).toBe(9);
  });

  it('molestias, intentos fallidos y día ligero', () => {
    const d = planNextSession(base([session('w1', '10', top(2), { discomfort: true })]));
    expect(d.outcome).toBe('NO_RECOMMENDATION');
    expect(d.codes).toContain('DISCOMFORT_REPORTED');
    expect(d.reasons.join(' ')).toMatch(/profesional de la salud/);
    const f = planNextSession(base([session('w1', '10', [...top(2), set(62.5, 0, null, 'kg', { setType: 'failed_attempt', completed: false })])]));
    expect(f.outcome).toBe('MAINTAIN_WEIGHT');
    expect(f.codes).toContain('FAILED_ATTEMPT');
    // Un viernes ligero no se compara con días normales
    const light = planNextSession(base([session('w1', '10', top(2))], { intensityClass: 'light' }));
    expect(light.outcome).toBe('INSUFFICIENT_DATA');
    expect(light.codes).toEqual(expect.arrayContaining(['LIGHT_DAY', 'NO_EQUIVALENT_SESSIONS']));
    expect(localExplanation(light.codes)).toMatch(/Día ligero/);
  });
});

describe('suggestNextSet · próxima serie', () => {
  const ns = (todaySets: ProgressionSet[], extra: Partial<NextSetInput> = {}): NextSetInput => ({
    exerciseId: 'ex', machineId: null, intensityClass: 'normal', loadType: 'external',
    target: { sets: 3, repsMin: 8, repsMax: 12, rirTarget: 2 }, todaySets,
    scale: { values: [50, 60, 70, 80], unit: 'lb' }, currentFatigue: null, prefs: { ...DEFAULT_PROGRESSION_PREFERENCES }, ...extra,
  });

  it('primera serie: usa la carga prevista aceptada; sin ella no inventa', () => {
    expect(suggestNextSet(ns([], { plannedLoad: { weightValue: 60, weightUnit: 'lb' } }))).toMatchObject({ action: 'REPEAT', setNumber: 1, suggested: { weightValue: 60, weightUnit: 'lb', repsTarget: 8 } });
    const none = suggestNextSet(ns([]));
    expect(none.action).toBe('NO_RECOMMENDATION');
    expect(none.uncertainty).toBe('high');
  });

  it('dentro del rango repite en la unidad original; sin RIR lo marca como incierto', () => {
    const s = suggestNextSet(ns([set(60, 10, null, 'lb')]));
    expect(s).toMatchObject({ action: 'REPEAT', setNumber: 2, suggested: { weightValue: 60, weightUnit: 'lb', repsTarget: 10 } });
    expect(s.codes).toEqual(expect.arrayContaining(['WITHIN_RANGE', 'NO_RELIABLE_EFFORT']));
    expect(s.autoApply).toBe(false);
  });

  it('por encima del rango: subir sólo como opción y sólo con RIR claramente sobre el objetivo', () => {
    const easy = suggestNextSet(ns([set(60, 14, 4, 'lb')]));
    expect(easy.action).toBe('REPEAT');
    expect(easy.option).toMatchObject({ outcome: 'INCREASE_WEIGHT', weightValue: 70, weightUnit: 'lb' });
    expect(easy.codes).toContain('EFFORT_ABOVE_TARGET');
    const noRir = suggestNextSet(ns([set(60, 14, null, 'lb')]));
    expect(noRir.option).toBeNull();
    expect(noRir.codes).toContain('NO_RELIABLE_EFFORT');
    const prefilled = suggestNextSet(ns([set(60, 14, 4, 'lb', { effortSource: 'prefilled' })]));
    expect(prefilled.option).toBeNull();
    // Salto 60→70 lb = +16,7 %: se marca
    expect(easy.codes).toContain('LOAD_JUMP_LARGE');
  });

  it('intento fallido o repeticiones muy por debajo: baja al valor disponible inferior', () => {
    const failed = suggestNextSet(ns([set(60, 10, 2, 'lb'), set(70, 0, null, 'lb', { setType: 'failed_attempt', completed: false })]));
    expect(failed).toMatchObject({ action: 'REDUCE_LOAD', suggested: { weightValue: 60, weightUnit: 'lb', repsTarget: 8 } });
    expect(failed.codes).toContain('FAILED_ATTEMPT');
    const low = suggestNextSet(ns([set(70, 4, 1, 'lb')]));
    expect(low).toMatchObject({ action: 'REDUCE_LOAD', suggested: { weightValue: 60 } });
    const slightlyLow = suggestNextSet(ns([set(70, 7, 2, 'lb')]));
    expect(slightlyLow).toMatchObject({ action: 'REPEAT', suggested: { weightValue: 70, repsTarget: 8 }, option: { outcome: 'REVIEW_LOAD', weightValue: 60 } });
  });

  it('series duplicadas cuentan una vez; objetivo cumplido; molestias detienen la sugerencia', () => {
    const a = set(60, 10, 2, 'lb', { id: 's1' });
    const b = set(60, 10, 2, 'lb', { id: 's2' });
    const dup = suggestNextSet(ns([a, { ...a }, b]));
    expect(dup.setNumber).toBe(3);
    expect(dup.action).toBe('REPEAT');
    expect(dup.codes).toContain('DUPLICATES_IGNORED');
    expect(suggestNextSet(ns([a, b, set(60, 9, 2, 'lb', { id: 's3' })])).action).toBe('TARGET_REACHED');
    const hurt = suggestNextSet(ns([a], { discomfortNow: true }));
    expect(hurt.action).toBe('NO_RECOMMENDATION');
    expect(hurt.suggested).toBeNull();
    expect(hurt.codes).toContain('DISCOMFORT_REPORTED');
  });

  it('carga no medible o sugerencias desactivadas ⇒ sin recomendación', () => {
    expect(suggestNextSet(ns([set(60, 10)], { loadType: 'band' })).codes).toContain('UNMEASURABLE_LOAD');
    expect(suggestNextSet(ns([set(60, 10)], { prefs: { ...DEFAULT_PROGRESSION_PREFERENCES, enabled: false } })).action).toBe('NO_RECOMMENDATION');
  });
});
