/**
 * Motor determinista de rotación semanal local para TRUE Gym (offline-first).
 * Replica las reglas exactas del servidor (backend/src/domain/rotation.ts,
 * backend/src/domain/rotation-apply.ts y backend/src/lib/util.ts):
 *  - PRNG Mulberry32 determinista: misma semilla + variante + preferencias ⇒ mismo plan.
 *  - Candidatos: alternativas declaradas + sustituciones + mismo patrón de movimiento y músculo principal.
 *  - Descarta inactivos, excluidos, equipamiento no disponible, ejercicios ya presentes en el día
 *    y, en días ligeros (viernes), impide pasar de no-barra a barra o Smith.
 *  - Ordena candidatos: 'like' primero, 'dislike' sólo si no hay otra opción, empate por menos usado (12 sem) y semilla.
 *  - Proporción: round(totalHuecos × (100 − stablePercent) / 100) elegidos por barajado determinista.
 *  - Con parte estable, un hueco no repite cambio hasta que hayan rotado los demás: como mucho la mitad
 *    de los elegibles por semana, para que las semanas y las variantes sean realmente distintas.
 *  - Fijos, favoritos y primer ejercicio activo de cada sección (principal) nunca rotan.
 *  - Combinados reparten las series originales (4 → 2 + 2), nunca las suman.
 *  - Fecha local del usuario (preferences.timezone, defecto America/Bogota) para semana del ciclo.
 */
import type {
  ExerciseClassification,
  RotationPlan,
  RotationSlot,
  SubstitutionReason,
} from '@/types/api';

const DAY_MS = 86_400_000;
const HEAVY_LOADS = new Set(['barbell', 'smith']);

export interface RotExercise {
  id: string;
  name: string;
  primaryMuscleId: string | null;
  equipmentId: string | null;
  movementPattern: string | null;
  loadType: string;
}

export interface RotSlot {
  routineExerciseId: string;
  exerciseId: string | null;
  position: number;
  section: string | null;
  sets: number | null;
  alternatives: string[];
  isActive: boolean;
}

export interface RotDay {
  routineDayId: string;
  intensity: string;
  slots: RotSlot[];
}

export interface RotationEngineInput {
  days: RotDay[];
  exercises: Map<string, RotExercise>;
  preferences: Map<string, ExerciseClassification>;
  substitutions: Map<string, string[]>;
  ratings?: Map<string, 'like' | 'neutral' | 'dislike'>;
  usage?: Map<string, number>;
  inactiveExerciseIds?: Set<string>;
  weeks: number;
  stablePercent: number;
  seed: string;
  variant: number;
  availableEquipmentIds?: string[] | null;
  keepMainExercises?: boolean;
  allowCombined?: boolean;
}

export interface GeneratedRotationData {
  weeks: Array<{ week: number; days: Array<{ routineDayId: string; slots: RotationSlot[] }> }>;
  stats: { slots: number; rotatableSlots: number; targetVariablePerWeek: number };
}

export interface DayRotationContext {
  planId: string;
  week: number;
  cycleStart: string;
  date: string;
  slots: RotationSlot[];
}

/** Generador pseudoaleatorio determinista (Mulberry32) idéntico a backend/src/lib/util.ts. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fecha local YYYY-MM-DD de un instante en zona horaria IANA (no UTC). */
export function localDate(at: string | number | Date, timeZone = 'America/Bogota'): string {
  const d = new Date(at);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Semana del ciclo (1..weeks) para una fecha local YYYY-MM-DD, o null si queda fuera. */
export function cycleWeek(cycleStart: string, date: string, weeks: number): number | null {
  const diff = Math.floor(
    (Date.parse(`${date.slice(0, 10)}T00:00:00Z`) -
      Date.parse(`${cycleStart.slice(0, 10)}T00:00:00Z`)) /
      DAY_MS,
  );
  if (Number.isNaN(diff) || diff < 0) return null;
  const w = Math.floor(diff / 7) + 1;
  return w <= weeks ? w : null;
}

/** Resuelve el plan aplicado más reciente de una rutina que cubra una fecha local. */
export function resolveAppliedPlanForDate(
  plans: RotationPlan[],
  routineId: string,
  date: string,
): { plan: RotationPlan; week: number | null; expired: boolean } | null {
  const applied = plans
    .filter(
      (p) =>
        !p.deletedAt &&
        p.routineId === routineId &&
        p.status === 'applied' &&
        p.cycleStart.slice(0, 10) <= date,
    )
    .sort(
      (a, b) =>
        b.cycleStart.localeCompare(a.cycleStart) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const plan = applied[0];
  if (!plan) return null;
  const week = cycleWeek(plan.cycleStart, date, plan.weeks);
  return { plan, week, expired: week === null };
}

/** Huecos del plan aplicado para un día concreto en un instante dado (zona horaria del usuario). */
export function resolveDayRotation(
  plans: RotationPlan[],
  routineId: string,
  routineDayId: string,
  at: string | number | Date,
  timeZone = 'America/Bogota',
): DayRotationContext | null {
  const date = localDate(at, timeZone);
  const found = resolveAppliedPlanForDate(plans, routineId, date);
  if (!found || found.week === null) return null;
  const wk = found.plan.plan?.weeks?.find((w) => w.week === found.week);
  const day = wk?.days?.find((d) => d.routineDayId === routineDayId);
  if (!day) return null;
  return {
    planId: found.plan.id,
    week: found.week,
    cycleStart: found.plan.cycleStart,
    date,
    slots: day.slots,
  };
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

/**
 * Candidatos compatibles para un ejercicio, en orden determinista:
 * 1) alternativas declaradas en la rutina,
 * 2) sustituciones conocidas del catálogo,
 * 3) ejercicios activos del catálogo con el mismo patrón de movimiento y mismo músculo principal.
 */
export function compatibleCandidates(
  exId: string,
  input: Pick<
    RotationEngineInput,
    'exercises' | 'preferences' | 'substitutions' | 'availableEquipmentIds' | 'inactiveExerciseIds'
  >,
  opts: { declaredAlternatives?: string[]; lightDay?: boolean; excludeIds?: Set<string> } = {},
): string[] {
  const base = input.exercises.get(exId);
  if (!base) return [];

  const samePatternIds: string[] = [];
  if (base.movementPattern && base.primaryMuscleId) {
    for (const c of input.exercises.values()) {
      if (
        c.id !== exId &&
        c.movementPattern === base.movementPattern &&
        c.primaryMuscleId === base.primaryMuscleId
      ) {
        samePatternIds.push(c.id);
      }
    }
    samePatternIds.sort();
  }

  const pool = [
    ...new Set([
      ...(opts.declaredAlternatives ?? []),
      ...(input.substitutions.get(exId) ?? []),
      ...samePatternIds,
    ]),
  ];

  return pool.filter((id) => {
    if (id === exId || opts.excludeIds?.has(id)) return false;
    const c = input.exercises.get(id);
    if (!c) return false;
    if (input.preferences.get(id) === 'excluded') return false;
    if (input.inactiveExerciseIds?.has(id)) return false;
    const declared = opts.declaredAlternatives?.includes(id);
    if (!declared && (c.movementPattern !== base.movementPattern || c.primaryMuscleId !== base.primaryMuscleId)) {
      return false;
    }
    if (
      input.availableEquipmentIds?.length &&
      c.equipmentId &&
      !input.availableEquipmentIds.includes(c.equipmentId)
    ) {
      return false;
    }
    // En días ligeros (viernes), no cambiar un ejercicio sin barra por uno con barra o Smith
    if (opts.lightDay && HEAVY_LOADS.has(c.loadType) && !HEAVY_LOADS.has(base.loadType)) {
      return false;
    }
    return true;
  });
}

export function classifySlot(
  slot: RotSlot,
  isPrincipal: boolean,
  prefs: Map<string, ExerciseClassification>,
  keepMainExercises = true,
): ExerciseClassification {
  const p = slot.exerciseId ? prefs.get(slot.exerciseId) : undefined;
  if (p) return p;
  return keepMainExercises && isPrincipal ? 'fixed' : 'rotating';
}

/**
 * Ordena candidatos:
 * - 'like' primero; 'dislike' al final (y sólo si no existe ninguna otra alternativa);
 * - empate a favor del menos usado (en el ciclo actual y en las últimas 12 semanas);
 * - desempate final por semilla determinista.
 */
export function rankCandidates(
  cands: string[],
  input: Pick<RotationEngineInput, 'ratings' | 'usage'>,
  cycleUses: Map<string, number>,
  rnd: () => number,
): string[] {
  const nonDisliked = cands.filter((c) => input.ratings?.get(c) !== 'dislike');
  const pool = nonDisliked.length ? nonDisliked : cands;
  const ratingBonus = (c: string) => (input.ratings?.get(c) === 'like' ? 1 : 0);
  return pool
    .map((c) => ({
      c,
      k:
        ratingBonus(c) * 100 -
        (cycleUses.get(c) ?? 0) * 10 -
        Math.min(9, input.usage?.get(c) ?? 0) +
        rnd() * 0.5,
    }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.c);
}

/** Genera el ciclo semanal determinista siguiendo las reglas exactas del servidor. */
export function generateRotationPlanData(input: RotationEngineInput): GeneratedRotationData {
  const cycleUses = new Map<string, number>();
  /** Semanas en las que ya ha cambiado cada hueco durante el ciclo. */
  const slotTurns = new Map<string, number>();
  const variablePct = Math.min(100, Math.max(0, 100 - input.stablePercent)) / 100;
  const keepMain = input.keepMainExercises ?? true;
  const allowCombined = input.allowCombined ?? true;

  const activeDays = input.days.filter((d) => d.intensity !== 'rest');
  const allSlots = activeDays.flatMap((d) => d.slots.filter((s) => s.isActive && s.exerciseId));
  const weeks: GeneratedRotationData['weeks'] = [];
  let rotatableTotal = 0;

  // Principal = primer ejercicio activo de cada sección del día
  const principal = new Set<string>();
  for (const d of activeDays) {
    const seen = new Set<string>();
    for (const s of [...d.slots].sort((a, b) => a.position - b.position)) {
      const key = s.section ?? '';
      if (s.isActive && !seen.has(key)) {
        principal.add(s.routineExerciseId);
        seen.add(key);
      }
    }
  }

  for (let w = 1; w <= input.weeks; w++) {
    const rnd = seededRandom(`${input.seed}|${input.variant}|w${w}`);

    const eligible = allSlots.filter((s) => {
      const cls = classifySlot(s, principal.has(s.routineExerciseId), input.preferences, keepMain);
      if (!['rotating', 'combinable', 'occasional'].includes(cls)) return false;
      const day = activeDays.find((d) => d.slots.includes(s))!;
      return (
        compatibleCandidates(s.exerciseId!, input, {
          declaredAlternatives: s.alternatives,
          lightDay: day.intensity === 'light',
        }).length > 0
      );
    });
    if (w === 1) rotatableTotal = eligible.length;

    let selectable = eligible;
    let target = Math.min(eligible.length, Math.round(allSlots.length * variablePct));
    if (variablePct < 1) {
      target = Math.min(target, Math.ceil(eligible.length / 2));
      selectable = eligible.filter(
        (s) => (slotTurns.get(s.routineExerciseId) ?? 0) < Math.ceil(w / 2),
      );
    }
    const chosen = new Set(shuffle(selectable, rnd).slice(0, target).map((s) => s.routineExerciseId));
    chosen.forEach((id) => slotTurns.set(id, (slotTurns.get(id) ?? 0) + 1));

    const days = input.days.map((d) => {
      const usedInDay = new Set(d.slots.map((s) => s.exerciseId).filter(Boolean) as string[]);
      const slots: RotationSlot[] = [...d.slots]
        .sort((a, b) => a.position - b.position)
        .map((s) => {
          const base = {
            routineExerciseId: s.routineExerciseId,
            originalExerciseId: s.exerciseId,
            sets: s.sets,
          };
          if (!s.isActive || !s.exerciseId) {
            return {
              ...base,
              exerciseId: null,
              kind: 'excluded' as const,
              reason: 'Inactivo en la rutina',
              reasonCode: 'inactive' as const,
            };
          }
          const cls = classifySlot(s, principal.has(s.routineExerciseId), input.preferences, keepMain);
          const cands = compatibleCandidates(s.exerciseId, input, {
            declaredAlternatives: s.alternatives,
            lightDay: d.intensity === 'light',
            excludeIds: usedInDay,
          });
          if (cls === 'excluded') {
            const sub = cands.length ? rankCandidates(cands, input, cycleUses, rnd)[0] : undefined;
            if (sub) {
              usedInDay.add(sub);
              cycleUses.set(sub, (cycleUses.get(sub) ?? 0) + 1);
              return {
                ...base,
                exerciseId: sub,
                kind: 'rotated' as const,
                reason: 'Ejercicio excluido: sustituido por alternativa compatible',
                reasonCode: 'excluded_substituted' as const,
              };
            }
            return {
              ...base,
              exerciseId: null,
              kind: 'excluded' as const,
              reason: 'Ejercicio excluido sin alternativa compatible',
              reasonCode: 'excluded_no_alternative' as const,
            };
          }
          if (!chosen.has(s.routineExerciseId) || !cands.length) {
            return {
              ...base,
              exerciseId: s.exerciseId,
              kind: 'stable' as const,
              reason:
                cls === 'fixed' || cls === 'favorite'
                  ? `Ejercicio ${cls === 'favorite' ? 'favorito' : 'principal/fijo'}`
                  : 'Estable esta semana',
              reasonCode:
                cls === 'favorite'
                  ? ('favorite' as const)
                  : cls === 'fixed'
                    ? ('fixed' as const)
                    : ('stable_week' as const),
            };
          }

          const pick = rankCandidates(cands, input, cycleUses, rnd)[0]!;
          usedInDay.add(pick);
          cycleUses.set(pick, (cycleUses.get(pick) ?? 0) + 1);

          if (allowCombined && cls === 'combinable' && s.sets && s.sets >= 2) {
            const a = Math.ceil(s.sets / 2);
            return {
              ...base,
              exerciseId: s.exerciseId,
              sets: a,
              kind: 'combined' as const,
              reason: `Combinado: ${a}+${s.sets - a} series (volumen original conservado)`,
              reasonCode: 'combined' as const,
              combinedWith: { exerciseId: pick, sets: s.sets - a },
            };
          }

          return {
            ...base,
            exerciseId: pick,
            kind: 'rotated' as const,
            reason: cls === 'occasional' ? 'Ejercicio ocasional esta semana' : 'Rotación semanal',
            reasonCode: cls === 'occasional' ? ('occasional' as const) : ('weekly_rotation' as const),
          };
        });
      return { routineDayId: d.routineDayId, slots };
    });

    weeks.push({ week: w, days });
  }

  return {
    weeks,
    stats: {
      slots: allSlots.length,
      rotatableSlots: rotatableTotal,
      targetVariablePerWeek: Math.round(allSlots.length * variablePct),
    },
  };
}

export const SUBSTITUTION_REASON_LABELS: Record<SubstitutionReason, string> = {
  boredom: 'Aburrimiento',
  equipment_busy: 'Equipo ocupado',
  unwanted: 'Ejercicio no deseado',
  equipment_unavailable: 'Equipo no disponible',
  discomfort: 'Molestia',
  try_new: 'Probar algo nuevo',
};

export function substituteExerciseLocal(
  exerciseId: string,
  reason: SubstitutionReason,
  input: Pick<
    RotationEngineInput,
    | 'exercises'
    | 'preferences'
    | 'substitutions'
    | 'availableEquipmentIds'
    | 'ratings'
    | 'usage'
    | 'inactiveExerciseIds'
  >,
): {
  reason: SubstitutionReason;
  reasonLabel: string;
  autoRecommended: boolean;
  warning: string | null;
  candidates: Array<{ exerciseId: string; name: string }>;
} {
  const base = input.exercises.get(exerciseId);
  let cands = rankCandidates(
    compatibleCandidates(exerciseId, input),
    input,
    new Map(),
    () => 0,
  );
  if ((reason === 'equipment_busy' || reason === 'equipment_unavailable') && base?.equipmentId) {
    const other = cands.filter((c) => input.exercises.get(c)?.equipmentId !== base.equipmentId);
    if (other.length) cands = other;
  }
  const list = cands.map((id) => ({
    exerciseId: id,
    name: input.exercises.get(id)?.name ?? id,
  }));
  if (reason === 'discomfort') {
    return {
      reason,
      reasonLabel: SUBSTITUTION_REASON_LABELS[reason],
      autoRecommended: false,
      warning:
        'Por molestia o dolor no se recomienda automáticamente otro ejercicio como si fuera seguro. Detén el ejercicio y registra la molestia; si decides revisar alternativas, la lista sólo muestra patrones similares sin garantía médica.',
      candidates: list,
    };
  }
  return {
    reason,
    reasonLabel: SUBSTITUTION_REASON_LABELS[reason],
    autoRecommended: list.length > 0,
    warning: null,
    candidates: list,
  };
}
