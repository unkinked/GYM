/**
 * Generador determinista de calentamiento y vuelta a la calma (Release 1). Código puro compartido:
 * el frontend puede generar el mismo plan sin conexión con los mismos datos.
 *
 * Estructura basada en RAMP (Jeffreys 2007): general (elevar) → movilidad dinámica (activar/movilizar)
 * → preparación específica (potenciar) → aproximaciones. Reparto de tiempo 30/45/25 % = decisión de diseño.
 * Sin estiramientos estáticos antes de fuerza (Behm et al. 2016). Vuelta a la calma breve y opcional
 * (Van Hooren & Peake 2018); estiramientos estáticos sólo si el usuario los activa, ≤60 s por estiramiento.
 */
import {
  WARMUP_MODE_SECONDS,
  type ApproachSet,
  type Joint,
  type MovementFocus,
  type WarmupMode,
  type WarmupPhase,
  type WarmupPlan,
  type WarmupPreferences,
  type WarmupStep,
} from '../types.js';
import type { MobilityMovementSeed } from '../data/mobility-movements.js';

export const WARMUP_GENERATOR_VERSION = 1;

export interface DayExercise {
  exerciseId: string;
  name: string;
  /** slugs de músculos (primario primero) */
  muscles: string[];
  movementPattern?: string | null;
  loadType?: string | null;
  isPrincipal?: boolean;
}
export interface WarmupInput {
  kind: 'warmup' | 'cooldown';
  dayType: WarmupPlan['dayType'];
  exercises: DayExercise[];
  mode: WarmupMode;
  customSeconds?: number | null;
  prefs: WarmupPreferences;
  movements: MobilityMovementSeed[];
  /** Aproximaciones ya calculadas (generateApproachSets) para los ejercicios principales. */
  approach?: Array<{ exerciseId: string; name: string; sets: ApproachSet[] }>;
  seed: string;
}
export interface WarmupOutput {
  steps: WarmupStep[];
  targetSeconds: number;
  estimatedSeconds: number;
  focus: MovementFocus[];
  joints: Joint[];
  notes: string | null;
}

const FOCUS_RULES: Array<{ match: RegExp; focus: MovementFocus; joints: Joint[] }> = [
  { match: /pecho|pectoral/, focus: 'push', joints: ['hombro', 'escapula', 'codo', 'muneca'] },
  { match: /deltoide_anterior|deltoide_lateral|^hombro/, focus: 'push', joints: ['hombro', 'escapula', 'codo'] },
  { match: /deltoide_posterior|dorsal|espalda|trapecio|romboides/, focus: 'pull', joints: ['escapula', 'hombro', 'codo'] },
  { match: /triceps|biceps|braquial$/, focus: 'arms', joints: ['codo', 'muneca', 'hombro'] },
  { match: /antebrazo|braquiorradial/, focus: 'grip', joints: ['muneca', 'codo'] },
  { match: /cuadriceps|isquio|femoral|gluteo|aductor|abductor|pantorrilla/, focus: 'legs', joints: ['tobillo', 'rodilla', 'cadera'] },
  { match: /erectores|lumbar/, focus: 'legs', joints: ['cadera', 'columna'] },
  { match: /abdomen|core/, focus: 'core', joints: ['columna'] },
];

/** Enfoque y articulaciones del día a partir de los músculos de sus ejercicios. */
export function dayFocus(exercises: DayExercise[]): { focus: MovementFocus[]; joints: Joint[] } {
  const focus = new Map<MovementFocus, number>();
  const joints = new Map<Joint, number>();
  for (const e of exercises) {
    e.muscles.forEach((slug, i) => {
      const w = i === 0 ? 2 : 1;
      for (const r of FOCUS_RULES) {
        if (!r.match.test(slug.toLowerCase())) continue;
        focus.set(r.focus, (focus.get(r.focus) ?? 0) + w);
        for (const j of r.joints) joints.set(j, (joints.get(j) ?? 0) + w);
      }
    });
  }
  const order = <T>(m: Map<T, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  return { focus: order(focus), joints: order(joints) };
}

function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

export function targetSecondsFor(mode: WarmupMode, customSeconds: number | null | undefined): number {
  if (mode === 'custom') return Math.min(1800, Math.max(120, Math.round(customSeconds ?? 480)));
  return WARMUP_MODE_SECONDS[mode];
}

function score(m: MobilityMovementSeed, focus: MovementFocus[], joints: Joint[], fav: Set<string>): number {
  let s = 0;
  focus.forEach((f, i) => { if (m.focus.includes(f)) s += 6 - Math.min(i, 4); });
  joints.forEach((j, i) => { if (m.joints.includes(j)) s += 3 - Math.min(i, 2) * 0.5; });
  if (fav.has(m.slug)) s += 100;
  return s;
}

/** Elige movimientos hasta llenar el presupuesto (admite exceso de hasta 15 s). */
function fill(cands: MobilityMovementSeed[], budget: number, focus: MovementFocus[], joints: Joint[], fav: Set<string>, rnd: () => number, minItems = 1): MobilityMovementSeed[] {
  const ranked = cands.map((m) => ({ m, s: score(m, focus, joints, fav) + rnd() })).sort((a, b) => b.s - a.s).map((x) => x.m);
  const out: MobilityMovementSeed[] = [];
  let used = 0;
  for (const m of ranked) {
    if (out.length >= minItems && used + m.defaultDurationSeconds > budget + 15) continue;
    out.push(m);
    used += m.defaultDurationSeconds;
    if (used >= budget) break;
  }
  return out;
}

export function generateWarmupPlan(i: WarmupInput): WarmupOutput {
  const { focus, joints } = dayFocus(i.exercises);
  const excluded = new Set(i.prefs.excludedMovementSlugs);
  const fav = new Set(i.prefs.favoriteMovementSlugs);
  const pool = i.movements.filter((m) => !excluded.has(m.slug));
  const rnd = rng(`${i.seed}|${i.kind}|${i.mode}`);
  const steps: WarmupStep[] = [];
  const alt = (m: MobilityMovementSeed) => m.alternatives.filter((s) => !excluded.has(s));
  const push = (phase: WarmupPhase, m: MobilityMovementSeed, durationSeconds: number, reason: string, optional = false) =>
    steps.push({
      id: `${phase}-${steps.length + 1}-${m.slug}`, phase, movementSlug: m.slug, name: m.name, durationSeconds,
      reps: m.defaultReps, sets: 1, side: m.side, optional, alternatives: alt(m), reason,
    });

  if (i.dayType === 'rest') {
    return { steps: [], targetSeconds: 0, estimatedSeconds: 0, focus, joints, notes: 'Día de descanso: no hay calentamiento ni obligaciones de entrenamiento.' };
  }

  // ---------------------------------------------------------------- Vuelta a la calma
  if (i.kind === 'cooldown') {
    const target = Math.min(1200, Math.max(60, Math.round(i.prefs.cooldownSeconds)));
    const easy = pool.filter((m) => m.movementType === 'cooldown' || m.movementType === 'breathing');
    for (const m of fill(easy, Math.round(target * (i.prefs.includeStaticStretching ? 0.5 : 1)), ['general', ...focus], joints, fav, rnd, 2)) {
      push('cooldown', m, m.defaultDurationSeconds, 'Bajar la intensidad de forma progresiva', true);
    }
    if (i.prefs.includeStaticStretching) {
      const per = Math.min(60, Math.max(10, Math.round(i.prefs.staticStretchSeconds)));
      const stretches = pool.filter((m) => m.movementType === 'static_stretch' && m.focus.some((f) => focus.includes(f)));
      let used = steps.reduce((a, s) => a + s.durationSeconds, 0);
      for (const m of stretches.map((m) => ({ m, s: score(m, focus, joints, fav) + rnd() })).sort((a, b) => b.s - a.s).map((x) => x.m)) {
        const d = m.side === 'each_side' ? per * 2 : per;
        if (used + d > target + 15) continue;
        push('stretch', m, d, `Estiramiento opcional de ${per} s${m.side === 'each_side' ? ' por lado' : ''} (≤60 s)`, true);
        used += d;
      }
    }
    const est = steps.reduce((a, s) => a + s.durationSeconds, 0);
    return { steps, targetSeconds: target, estimatedSeconds: est, focus, joints, notes: 'Vuelta a la calma opcional; no forma parte del volumen ni de los récords.' };
  }

  // ---------------------------------------------------------------- Calentamiento
  const target = targetSecondsFor(i.mode, i.customSeconds);
  const optionalDay = i.dayType === 'optional' || i.exercises.length === 0;
  const effFocus: MovementFocus[] = optionalDay ? ['general', 'legs', 'push', 'pull', 'core'] : focus.length ? focus : ['general'];
  const effJoints: Joint[] = optionalDay ? ['cadera', 'columna', 'hombro', 'tobillo', 'rodilla', 'escapula'] : joints;
  const p = i.prefs;
  const shares = { general: p.includeGeneral ? 0.3 : 0, mobility: p.includeMobility ? 0.45 : 0, specific: p.includeSpecific && !optionalDay ? 0.25 : 0 };
  const total = shares.general + shares.mobility + shares.specific || 1;
  const budget = (k: keyof typeof shares) => Math.round((target * shares[k]) / total);

  if (shares.general) {
    const gen = fill(pool.filter((m) => m.movementType === 'general'), 1, effFocus, effJoints, fav, rnd, 1)[0];
    if (gen) push('general', gen, Math.max(60, budget('general')), 'Elevar temperatura y pulso de forma progresiva');
  }
  if (shares.mobility) {
    const mob = pool.filter((m) => (m.movementType === 'joint_mobility' || m.movementType === 'dynamic_stretch') && (optionalDay || m.focus.some((f) => effFocus.includes(f))));
    for (const m of fill(mob, budget('mobility'), effFocus, effJoints, fav, rnd, 2)) push('mobility', m, m.defaultDurationSeconds, `Movilidad dinámica de ${m.joints.join(', ') || 'cuerpo completo'}`);
  }
  if (shares.specific) {
    const spec = pool.filter((m) => (m.movementType === 'activation' || m.movementType === 'specific_prep') && m.focus.some((f) => effFocus.slice(0, 2).includes(f)));
    for (const m of fill(spec, budget('specific'), effFocus, effJoints, fav, rnd, 1)) push('specific', m, m.defaultDurationSeconds, 'Preparación específica para los ejercicios principales');
  }
  const estimated = steps.reduce((a, s) => a + s.durationSeconds, 0);
  if (p.includeApproachSets && !optionalDay) {
    for (const a of i.approach ?? []) {
      if (!a.sets.length) continue;
      steps.push({
        id: `approach-${steps.length + 1}-${a.exerciseId.slice(0, 8)}`, phase: 'approach', movementSlug: null, name: `Aproximación: ${a.name}`,
        durationSeconds: a.sets.length * 45, reps: null, sets: a.sets.length, side: 'bilateral', optional: true,
        exerciseId: a.exerciseId, approachSets: a.sets, alternatives: [], reason: 'Series de aproximación hacia la carga de trabajo (no cuentan como series efectivas)',
      });
    }
  }
  const notes = optionalDay
    ? 'Día opcional: movilidad general o recuperación activa, sin obligación.'
    : i.dayType === 'light'
      ? 'Sesión ligera: calentamiento completo pero aproximaciones limitadas.'
      : null;
  return { steps, targetSeconds: target, estimatedSeconds: estimated, focus: effFocus, joints: effJoints, notes };
}
