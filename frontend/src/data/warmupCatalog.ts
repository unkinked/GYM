import { MOBILITY_MOVEMENTS, type MobilityMovementSeed } from '@shared/data/mobility-movements';
import { generateWarmupPlan, type DayExercise } from '@shared/logic/warmup';
import { DEFAULT_WARMUP_PREFERENCES, type MovementSide, type WarmupMode } from '@/types/api';
import type { WarmupDiagramKind } from '@/design-system/WarmupIllustration';
import type { WarmupPreset } from '@/types/app';

export interface WarmupMovement {
  id: string;
  name: string;
  phase: 'Calentamiento dinámico' | 'Movilidad específica' | 'Series de aproximación' | 'Vuelta a la calma';
  muscleGroup: string;
  muscleSlugs: string[];
  objective: string;
  instructions: string;
  diagram: WarmupDiagramKind;
  durationSeconds: number;
  repsHint?: string;
  side: MovementSide;
  region: 'upper' | 'lower' | 'full';
  alternatives: string[];
}

const DIAGRAM_BY_MEDIA_PATH: Record<string, WarmupDiagramKind> = {
  'diagram:shoulder_circles': 'shoulder_circles',
  'diagram:thoracic_rotation': 'thoracic_rotation',
  'diagram:scapular_control': 'scapular_control',
  'diagram:band_pull': 'band_pull',
  'diagram:hip_opener': 'hip_mobility',
  'diagram:leg_swing': 'lunge_reach',
  'diagram:squat_pry': 'bodyweight_squat',
  'diagram:cat_cow': 'thoracic_rotation',
  'diagram:chest_stretch': 'breathing_stretch',
  'diagram:hamstring_stretch': 'breathing_stretch',
  'diagram:breathing': 'breathing_stretch',
};

function inferDiagram(m: MobilityMovementSeed): WarmupDiagramKind {
  if (m.mediaPath && DIAGRAM_BY_MEDIA_PATH[m.mediaPath]) {
    return DIAGRAM_BY_MEDIA_PATH[m.mediaPath];
  }
  if (m.movementType === 'cooldown' || m.movementType === 'static_stretch' || m.movementType === 'breathing') {
    return 'breathing_stretch';
  }
  if (m.joints.includes('tobillo')) return 'ankle_mobility';
  if (m.joints.includes('cadera') || m.joints.includes('rodilla')) return 'hip_mobility';
  if (m.joints.includes('columna')) return 'thoracic_rotation';
  if (m.joints.includes('escapula')) return 'scapular_control';
  return 'shoulder_circles';
}

function inferMuscleSlugs(m: MobilityMovementSeed): string[] {
  const joined = m.muscleGroups.join(' ').toLowerCase();
  const slugs: string[] = [];
  if (joined.includes('pecho') || joined.includes('pectoral')) slugs.push('pecho');
  if (joined.includes('hombro') || joined.includes('deltoide')) slugs.push('deltoide_anterior', 'deltoide_lateral');
  if (joined.includes('espalda') || joined.includes('dorsal') || joined.includes('trapecio')) {
    slugs.push('dorsal_ancho', 'trapecio', 'romboides');
  }
  if (joined.includes('cuádriceps') || joined.includes('pierna')) slugs.push('cuadriceps');
  if (joined.includes('glúteo') || joined.includes('cadera')) slugs.push('gluteos');
  if (joined.includes('isquio') || joined.includes('femoral')) slugs.push('isquiotibiales');
  if (joined.includes('pantorrilla') || joined.includes('tobillo')) slugs.push('pantorrillas');
  if (joined.includes('bíceps')) slugs.push('biceps');
  if (joined.includes('tríceps')) slugs.push('triceps');
  if (joined.includes('antebrazo') || joined.includes('muñeca')) slugs.push('antebrazo');
  if (joined.includes('core') || joined.includes('abdomen') || joined.includes('columna')) slugs.push('abdomen');
  return slugs.length > 0 ? slugs : ['pecho', 'deltoide_anterior'];
}

function inferPhaseLabel(m: MobilityMovementSeed): WarmupMovement['phase'] {
  if (m.movementType === 'cooldown' || m.movementType === 'static_stretch' || m.movementType === 'breathing') {
    return 'Vuelta a la calma';
  }
  if (m.movementType === 'joint_mobility' || m.movementType === 'activation' || m.movementType === 'specific_prep') {
    return 'Movilidad específica';
  }
  return 'Calentamiento dinámico';
}

function inferRegion(m: MobilityMovementSeed): 'upper' | 'lower' | 'full' {
  if (m.focus.includes('legs')) return 'lower';
  if (m.focus.includes('push') || m.focus.includes('pull') || m.focus.includes('arms') || m.focus.includes('grip')) {
    return 'upper';
  }
  return 'full';
}

function formatRepsHint(m: MobilityMovementSeed): string | undefined {
  if (!m.defaultReps) return undefined;
  if (m.side === 'each_side') return `${m.defaultReps} por lado`;
  if (m.side === 'alternating') return `${m.defaultReps} alternas`;
  return `${m.defaultReps} repeticiones`;
}

function seedToMovement(m: MobilityMovementSeed, overrideDuration?: number, reason?: string): WarmupMovement {
  return {
    id: m.slug,
    name: m.name,
    phase: inferPhaseLabel(m),
    muscleGroup: m.muscleGroups.map((g) => g.charAt(0).toUpperCase() + g.slice(1)).join(' · '),
    muscleSlugs: inferMuscleSlugs(m),
    objective: reason ?? (m.startPosition || 'Preparar articulaciones y rango de movimiento con control.'),
    instructions: m.steps.join(' '),
    diagram: inferDiagram(m),
    durationSeconds: overrideDuration ?? m.defaultDurationSeconds,
    repsHint: formatRepsHint(m),
    side: m.side,
    region: inferRegion(m),
    alternatives: m.alternatives,
  };
}

const SEED_BY_SLUG = new Map(MOBILITY_MOVEMENTS.map((m) => [m.slug, m]));

export const WARMUP_MOVEMENTS: WarmupMovement[] = MOBILITY_MOVEMENTS.filter(
  (m) => m.movementType !== 'cooldown' && m.movementType !== 'static_stretch' && m.movementType !== 'breathing',
).map((m) => seedToMovement(m));

export const COOLDOWN_MOVEMENTS: WarmupMovement[] = MOBILITY_MOVEMENTS.filter(
  (m) => m.movementType === 'cooldown' || m.movementType === 'static_stretch' || m.movementType === 'breathing',
).map((m) => seedToMovement(m));

const RAMP_STEP_FALLBACK: WarmupMovement = {
  id: 'wu-ramp-sets',
  name: 'Series de aproximación',
  phase: 'Series de aproximación',
  muscleGroup: 'Primer ejercicio de la rutina',
  muscleSlugs: ['pecho', 'cuadriceps'],
  objective: 'Ajustar el patrón técnico antes de las series efectivas (50%×8 · 70%×4 · 85%×2).',
  instructions: 'Realiza 1 a 3 series progresivas ligeras ajustadas hacia abajo al equipo disponible, sin fatiga.',
  diagram: 'scapular_control',
  durationSeconds: 60,
  repsHint: '1–3 series ligeras',
  side: 'bilateral',
  region: 'full',
  alternatives: [],
};

/**
 * Genera la secuencia de calentamiento offline usando la lógica compartida RAMP
 * de @shared/logic/warmup.ts y @shared/data/mobility-movements.ts.
 */
export function buildWarmupSequence(
  muscleSlugs: string[],
  preset: WarmupPreset,
  customMinutes?: number,
): WarmupMovement[] {
  if (preset === 'skip') return [];

  const mode: WarmupMode = preset;
  const exercises: DayExercise[] =
    muscleSlugs.length > 0
      ? [{ exerciseId: 'day-focus', name: 'Sesión', muscles: muscleSlugs }]
      : [{ exerciseId: 'day-focus', name: 'Sesión', muscles: ['pecho', 'hombro'] }];

  const plan = generateWarmupPlan({
    kind: 'warmup',
    dayType: 'training',
    exercises,
    mode,
    customSeconds: customMinutes ? customMinutes * 60 : null,
    prefs: {
      ...DEFAULT_WARMUP_PREFERENCES,
      defaultMode: mode,
      customSeconds: customMinutes ? customMinutes * 60 : null,
    },
    movements: MOBILITY_MOVEMENTS,
    seed: `local-${muscleSlugs.join(',')}-${mode}`,
  });

  const out: WarmupMovement[] = [];
  for (const step of plan.steps) {
    if (!step.movementSlug) continue;
    const seed = SEED_BY_SLUG.get(step.movementSlug);
    if (!seed) continue;
    out.push(seedToMovement(seed, step.durationSeconds, step.reason));
  }

  // Priorizar al inicio el movimiento visualmente demostrativo del enfoque principal
  const isLower = muscleSlugs.some((s) =>
    ['cuadriceps', 'femorales', 'isquiotibiales', 'gluteos', 'pantorrillas'].includes(s.toLowerCase()),
  );
  const featuredSlug = isLower ? 'wu-hip-opener' : 'wu-shoulder-circles';
  const featuredIdx = out.findIndex((m) => m.id === featuredSlug);
  if (featuredIdx > 0) {
    const [picked] = out.splice(featuredIdx, 1);
    out.unshift(picked);
  } else if (featuredIdx === -1) {
    const seed = SEED_BY_SLUG.get(featuredSlug);
    if (seed) out.unshift(seedToMovement(seed));
  }

  if (!out.some((m) => m.id === 'wu-ramp-sets')) {
    out.push({
      ...RAMP_STEP_FALLBACK,
      muscleSlugs: muscleSlugs.length > 0 ? muscleSlugs : ['pecho'],
    });
  }

  return out;
}

/**
 * Genera la secuencia opcional de vuelta a la calma y estiramientos suaves
 * usando @shared/logic/warmup.ts (≤60 s por estiramiento estático).
 */
export function buildCooldownSequence(
  muscleSlugs: string[],
  includeStaticStretching = true,
): WarmupMovement[] {
  const exercises: DayExercise[] =
    muscleSlugs.length > 0
      ? [{ exerciseId: 'cooldown-focus', name: 'Sesión', muscles: muscleSlugs }]
      : [{ exerciseId: 'cooldown-focus', name: 'Sesión', muscles: ['pecho'] }];

  const plan = generateWarmupPlan({
    kind: 'cooldown',
    dayType: 'training',
    exercises,
    mode: 'quick',
    prefs: {
      ...DEFAULT_WARMUP_PREFERENCES,
      includeStaticStretching,
      staticStretchSeconds: 30,
      cooldownSeconds: 180,
    },
    movements: MOBILITY_MOVEMENTS,
    seed: `cooldown-${muscleSlugs.join(',')}`,
  });

  const out: WarmupMovement[] = [];
  for (const step of plan.steps) {
    if (!step.movementSlug) continue;
    const seed = SEED_BY_SLUG.get(step.movementSlug);
    if (!seed) continue;
    out.push(seedToMovement(seed, step.durationSeconds, step.reason));
  }

  return out.length > 0 ? out : COOLDOWN_MOVEMENTS.slice(0, 3);
}

export function getMobilityMovementBySlug(slug: string): WarmupMovement | null {
  const seed = SEED_BY_SLUG.get(slug);
  return seed ? seedToMovement(seed) : null;
}

export function formatSideLabelEs(side: MovementSide): string {
  switch (side) {
    case 'each_side':
      return 'Cada lado';
    case 'alternating':
      return 'Alterno';
    case 'left':
      return 'Lado izquierdo';
    case 'right':
      return 'Lado derecho';
    default:
      return 'Bilateral';
  }
}
