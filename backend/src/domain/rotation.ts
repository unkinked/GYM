/**
 * Rotación inteligente local y determinista.
 * - Misma entrada (rutina, preferencias, semilla, variante, fecha) ⇒ misma salida.
 * - ~70 % estable / ~30 % variable (configurable). Ejercicios principales y favoritos/fijos no rotan.
 * - Sólo sustituye por ejercicios del mismo patrón de movimiento o alternativas declaradas en la rutina,
 *   respetando músculo principal, equipamiento disponible, exclusiones y días ligeros.
 * - Conserva el número de series programado (los combinados reparten las series originales).
 */
import { seededRandom } from '../lib/util.js';
import type { ExerciseClassification, SubstitutionReason } from '../../../shared/types.js';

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
export interface RotationInput {
  days: RotDay[];
  exercises: Map<string, RotExercise>;
  preferences: Map<string, ExerciseClassification>;
  /** sustituciones conocidas: exerciseId → [substituteId] */
  substitutions: Map<string, string[]>;
  /** Release 1: valoración vigente por ejercicio (like/neutral/dislike). */
  ratings?: Map<string, 'like' | 'neutral' | 'dislike'>;
  /** Release 1: veces que se ha usado cada ejercicio (historial), para no repetir alternativas. */
  usage?: Map<string, number>;
  /** Release 1: ejercicios inactivos en la rutina (p. ej. Farmer Walk): nunca se programan ni sustituyen. */
  inactiveExerciseIds?: Set<string>;
  weeks: number;
  stablePercent: number;
  seed: string;
  variant: number;
  availableEquipmentIds?: string[] | null;
}
export interface PlannedSlot {
  routineExerciseId: string;
  originalExerciseId: string | null;
  exerciseId: string | null;
  sets: number | null;
  kind: 'stable' | 'rotated' | 'combined' | 'excluded';
  reason: string;
  combinedWith?: { exerciseId: string; sets: number } | null;
  reasonCode?: string;
  locked?: boolean;
}
export interface RotationPlanData {
  weeks: Array<{ week: number; days: Array<{ routineDayId: string; slots: PlannedSlot[] }> }>;
  stats: { slots: number; rotatableSlots: number; targetVariablePerWeek: number };
}

const HEAVY_LOADS = new Set(['barbell', 'smith']);

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Candidatos compatibles para un ejercicio, en orden determinista. */
export function compatibleCandidates(
  exId: string,
  input: Pick<RotationInput, 'exercises' | 'preferences' | 'substitutions' | 'availableEquipmentIds' | 'inactiveExerciseIds'>,
  opts: { declaredAlternatives?: string[]; lightDay?: boolean; excludeIds?: Set<string> } = {},
): string[] {
  const base = input.exercises.get(exId);
  if (!base) return [];
  const pool = [...new Set([...(opts.declaredAlternatives ?? []), ...(input.substitutions.get(exId) ?? [])])];
  return pool.filter((id) => {
    if (id === exId || opts.excludeIds?.has(id)) return false;
    const c = input.exercises.get(id);
    if (!c) return false;
    if (input.preferences.get(id) === 'excluded') return false;
    if (input.inactiveExerciseIds?.has(id)) return false;
    const declared = opts.declaredAlternatives?.includes(id);
    // Compatibilidad biomecánica: mismo patrón y músculo principal (las alternativas declaradas por el usuario siempre valen)
    if (!declared && (c.movementPattern !== base.movementPattern || c.primaryMuscleId !== base.primaryMuscleId)) return false;
    if (input.availableEquipmentIds?.length && c.equipmentId && !input.availableEquipmentIds.includes(c.equipmentId)) return false;
    if (opts.lightDay && HEAVY_LOADS.has(c.loadType) && !HEAVY_LOADS.has(base.loadType)) return false;
    return true;
  });
}

export function classify(slot: RotSlot, isPrincipal: boolean, prefs: Map<string, ExerciseClassification>): ExerciseClassification {
  const p = slot.exerciseId ? prefs.get(slot.exerciseId) : undefined;
  if (p) return p;
  return isPrincipal ? 'fixed' : 'rotating';
}

/**
 * Ordena candidatos: valoración (like primero; dislike al final y sólo si no hay otra opción),
 * luego menos usados (usos en el ciclo actual pesan más que el historial), luego desempate determinista.
 */
export function rankCandidates(cands: string[], input: Pick<RotationInput, 'ratings' | 'usage'>, cycleUses: Map<string, number>, rnd: () => number): string[] {
  const liked = cands.filter((c) => input.ratings?.get(c) !== 'dislike');
  const pool = liked.length ? liked : cands;
  const r = (c: string) => (input.ratings?.get(c) === 'like' ? 1 : 0);
  return pool
    .map((c) => ({ c, k: r(c) * 100 - (cycleUses.get(c) ?? 0) * 10 - Math.min(9, input.usage?.get(c) ?? 0) + rnd() * 0.5 }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.c);
}

export function generateRotation(input: RotationInput): RotationPlanData {
  const cycleUses = new Map<string, number>();
  /** Semanas en las que ya ha cambiado cada hueco durante el ciclo. */
  const slotTurns = new Map<string, number>();
  const variablePct = Math.min(100, Math.max(0, 100 - input.stablePercent)) / 100;
  const activeDays = input.days.filter((d) => d.intensity !== 'rest');
  const allSlots = activeDays.flatMap((d) => d.slots.filter((s) => s.isActive && s.exerciseId));
  const weeks: RotationPlanData['weeks'] = [];
  let rotatableTotal = 0;

  // Principal = primer ejercicio de cada sección del día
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
    // Elegir qué huecos varían esta semana (sólo rotativos/combinables/ocasionales con candidatos)
    const eligible = allSlots.filter((s) => {
      const cls = classify(s, principal.has(s.routineExerciseId), input.preferences);
      if (!['rotating', 'combinable', 'occasional'].includes(cls)) return false;
      const day = activeDays.find((d) => d.slots.includes(s))!;
      return compatibleCandidates(s.exerciseId!, input, { declaredAlternatives: s.alternatives, lightDay: day.intensity === 'light' }).length > 0;
    });
    if (w === 1) rotatableTotal = eligible.length;
    // Con parte estable, un hueco no repite cambio hasta que hayan rotado los demás: si no, todas las semanas salían iguales
    let selectable = eligible;
    let target = Math.min(eligible.length, Math.round(allSlots.length * variablePct));
    if (variablePct < 1) {
      target = Math.min(target, Math.ceil(eligible.length / 2));
      selectable = eligible.filter((s) => (slotTurns.get(s.routineExerciseId) ?? 0) < Math.ceil(w / 2));
    }
    const chosen = new Set(shuffle(selectable, rnd).slice(0, target).map((s) => s.routineExerciseId));
    chosen.forEach((id) => slotTurns.set(id, (slotTurns.get(id) ?? 0) + 1));

    const days = input.days.map((d) => {
      const usedInDay = new Set(d.slots.map((s) => s.exerciseId).filter(Boolean) as string[]);
      const slots: PlannedSlot[] = [...d.slots].sort((a, b) => a.position - b.position).map((s) => {
        const base = { routineExerciseId: s.routineExerciseId, originalExerciseId: s.exerciseId, sets: s.sets };
        if (!s.isActive || !s.exerciseId) return { ...base, exerciseId: null, kind: 'excluded' as const, reason: 'Inactivo en la rutina', reasonCode: 'inactive' };
        const cls = classify(s, principal.has(s.routineExerciseId), input.preferences);
        const cands = compatibleCandidates(s.exerciseId, input, { declaredAlternatives: s.alternatives, lightDay: d.intensity === 'light', excludeIds: usedInDay });
        if (cls === 'excluded') {
          const sub = cands[0];
          return sub
            ? { ...base, exerciseId: sub, kind: 'rotated' as const, reason: 'Ejercicio excluido: sustituido por alternativa compatible', reasonCode: 'excluded_substituted' }
            : { ...base, exerciseId: null, kind: 'excluded' as const, reason: 'Ejercicio excluido sin alternativa compatible', reasonCode: 'excluded_no_alternative' };
        }
        if (!chosen.has(s.routineExerciseId) || !cands.length) {
          return { ...base, exerciseId: s.exerciseId, kind: 'stable' as const, reason: cls === 'fixed' || cls === 'favorite' ? `Ejercicio ${cls === 'favorite' ? 'favorito' : 'principal/fijo'}` : 'Estable esta semana', reasonCode: cls === 'favorite' ? 'favorite' : cls === 'fixed' ? 'fixed' : 'stable_week' };
        }
        // Rotación determinista: prioriza valoraciones y alternativas menos usadas
        const pick = rankCandidates(cands, input, cycleUses, rnd)[0]!;
        usedInDay.add(pick);
        cycleUses.set(pick, (cycleUses.get(pick) ?? 0) + 1);
        if (cls === 'combinable' && s.sets && s.sets >= 2) {
          const a = Math.ceil(s.sets / 2);
          return { ...base, exerciseId: s.exerciseId, sets: a, kind: 'combined' as const, reason: `Combinado: ${a}+${s.sets - a} series (volumen original conservado)`, reasonCode: 'combined', combinedWith: { exerciseId: pick, sets: s.sets - a } };
        }
        return { ...base, exerciseId: pick, kind: 'rotated' as const, reason: cls === 'occasional' ? 'Ejercicio ocasional esta semana' : 'Rotación semanal', reasonCode: cls === 'occasional' ? 'occasional' : 'weekly_rotation' };
      });
      return { routineDayId: d.routineDayId, slots };
    });
    weeks.push({ week: w, days });
  }
  return { weeks, stats: { slots: allSlots.length, rotatableSlots: rotatableTotal, targetVariablePerWeek: Math.round(allSlots.length * variablePct) } };
}

export const REASON_LABELS: Record<SubstitutionReason, string> = {
  boredom: 'Aburrimiento',
  equipment_busy: 'Equipo ocupado',
  unwanted: 'Ejercicio no deseado',
  equipment_unavailable: 'Equipo no disponible',
  discomfort: 'Molestia',
  try_new: 'Probar algo nuevo',
};

export function substitute(exerciseId: string, reason: SubstitutionReason, input: Pick<RotationInput, 'exercises' | 'preferences' | 'substitutions' | 'availableEquipmentIds' | 'ratings' | 'usage' | 'inactiveExerciseIds'>) {
  const base = input.exercises.get(exerciseId);
  let cands = rankCandidates(compatibleCandidates(exerciseId, input), input, new Map(), () => 0);
  if ((reason === 'equipment_busy' || reason === 'equipment_unavailable') && base?.equipmentId) {
    const other = cands.filter((c) => input.exercises.get(c)?.equipmentId !== base.equipmentId);
    if (other.length) cands = other;
  }
  const list = cands.map((id) => ({ exerciseId: id, name: input.exercises.get(id)?.name ?? id }));
  if (reason === 'discomfort') {
    return {
      reason,
      reasonLabel: REASON_LABELS[reason],
      autoRecommended: false,
      warning: 'Por molestia o dolor no se recomienda automáticamente otro ejercicio como si fuera seguro. Consulta con un profesional de la salud; la lista siguiente sólo muestra ejercicios con patrón similar, sin garantía de seguridad.',
      candidates: list,
    };
  }
  return { reason, reasonLabel: REASON_LABELS[reason], autoRecommended: list.length > 0, warning: null, candidates: list };
}
