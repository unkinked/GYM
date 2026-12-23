import { z, type ZodTypeAny } from 'zod';
import { DEFAULT_PROGRESSION_PREFERENCES, DEFAULT_WARMUP_PREFERENCES, type Resource } from '../../../shared/types.js';

/**
 * Registro de entidades sincronizables. Cada recurso REST / de sincronización se describe aquí una vez:
 * tabla, campos (camelCase → snake_case), tipo y validación. El CRUD genérico, la sincronización y la
 * serialización se derivan de este registro, evitando que el contrato y el almacenamiento diverjan.
 */
export type FieldType = 'text' | 'int' | 'real' | 'bool' | 'json';
export interface FieldSpec {
  type: FieldType;
  schema?: ZodTypeAny; // validación adicional (sin nullable/optional, se añaden automáticamente)
  required?: boolean; // obligatorio al crear
  column?: string; // nombre de columna si no es snake_case directo
  readOnly?: boolean; // calculado por el servidor
  /** Valor usado cuando la columna está a NULL (lectura) o se escribe null en una columna NOT NULL. */
  default?: unknown;
}
export interface EntitySpec {
  resource: Resource;
  table: string;
  fields: Record<string, FieldSpec>;
  /** Campos de clave foránea hacia otras entidades (para validar pertenencia). */
  parents?: Record<string, string>;
  /** Visible a todos los usuarios cuando user_id es NULL (catálogo). */
  globalReadable?: boolean;
  filterable?: string[];
}

const uuidS = z.string().uuid();
const isoDT = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const unit = z.enum(['kg', 'lb']);
const score = z.number().int().min(1).max(10);
const nonNeg = z.number().nonnegative();
const pos = z.number().positive();
const strArr = z.array(z.string());

const t = (type: FieldType, schema?: ZodTypeAny, extra: Partial<FieldSpec> = {}): FieldSpec => ({ type, schema, ...extra });
const req = (type: FieldType, schema?: ZodTypeAny): FieldSpec => ({ type, schema, required: true });

const loadType = z.enum(['external', 'barbell', 'dumbbell', 'machine_weight', 'machine_level', 'smith', 'bodyweight', 'bodyweight_plus', 'assisted', 'cable', 'band', 'time_distance', 'unknown']);
const source = z.enum(['user', 'hevy_import', 'template', 'repdb', 'seed', 'calculated']);

const cm = () => t('real', pos);
const nn = (type: FieldType, def: unknown, schema?: ZodTypeAny): FieldSpec => ({ type, schema, default: def });

// ----------------------------------------------------------------- Release 1
const approachPrefs = z.object({
  maxSets: z.number().int().min(0).max(4), minWorkingKg: z.number().min(0).max(500),
  experience: z.enum(['principiante', 'intermedio', 'avanzado']),
  scheme: z.array(z.object({ percent: z.number().min(10).max(95), reps: z.number().int().min(1).max(20) })).min(1).max(5),
  reduceIfMuscleWarm: z.boolean(),
}).partial();
export const warmupPrefsSchema = z.object({
  enabled: z.boolean(), defaultMode: z.enum(['quick', 'normal', 'complete', 'custom']), customSeconds: z.number().int().min(120).max(1800).nullable(),
  includeGeneral: z.boolean(), includeMobility: z.boolean(), includeSpecific: z.boolean(), includeApproachSets: z.boolean(),
  includeCooldown: z.boolean(), includeStaticStretching: z.boolean(), staticStretchSeconds: z.number().int().min(10).max(60),
  cooldownSeconds: z.number().int().min(60).max(1200), excludedMovementSlugs: z.array(z.string().max(80)).max(200),
  favoriteMovementSlugs: z.array(z.string().max(80)).max(200), approach: approachPrefs,
}).partial();
export const progressionPrefsSchema = z.object({
  enabled: z.boolean(), minRirForIncrease: z.number().min(0).max(5), maxRpeForIncrease: z.number().min(5).max(10),
  reviewAfterSessionsBelowMin: z.number().int().min(1).max(10), fatigueBlockThreshold: z.number().int().min(1).max(10),
  cutPriority: z.enum(['maintain_performance', 'progress']), bulkPriority: z.enum(['progress', 'conservative']),
}).partial();
const slugS = z.string().min(1).max(80).regex(/^[a-z0-9-]+$/);
const strList = (max = 30) => z.array(z.string().max(500)).max(max);
const movementSide = z.enum(['bilateral', 'left', 'right', 'alternating', 'each_side']);
const warmupStep = z.object({
  id: z.string().min(1).max(120), phase: z.enum(['general', 'mobility', 'specific', 'approach', 'cooldown', 'stretch']),
  movementSlug: z.string().max(80).nullable(), name: z.string().max(200), durationSeconds: z.number().int().min(0).max(3600),
  reps: z.number().int().min(0).max(200).nullable(), sets: z.number().int().min(0).max(10), side: movementSide, optional: z.boolean(),
  exerciseId: uuidS.nullable().optional(), approachSets: z.array(z.record(z.string(), z.unknown())).max(10).optional(),
  alternatives: z.array(z.string().max(80)).max(20), reason: z.string().max(500),
}).passthrough();
const stepState = z.object({
  stepId: z.string().max(120), status: z.enum(['pending', 'done', 'skipped', 'replaced']), replacementSlug: z.string().max(80).nullable(),
  repeats: z.number().int().min(0).max(50), completedAt: isoDT.nullable(),
});

export const ENTITIES: EntitySpec[] = [
  {
    resource: 'profiles', table: 'profiles',
    fields: {
      name: t('text', z.string().max(100)), birthDate: t('text', isoDate),
      sex: t('text', z.enum(['masculino', 'femenino', 'otro', 'prefiero_no_decir'])),
      heightCm: t('real', z.number().min(50).max(272)),
      goal: t('text', z.enum(['hipertrofia', 'fuerza', 'definicion', 'mantenimiento', 'recomposicion', 'salud', 'otro'])),
      targetWeightKg: t('real', pos), targetDate: t('text', isoDate),
      experience: t('text', z.enum(['principiante', 'intermedio', 'avanzado'])),
      weeklyFrequency: t('int', z.number().int().min(1).max(14)), onboardingCompleted: t('bool'),
    },
  },
  {
    resource: 'preferences', table: 'preferences',
    fields: {
      weightUnit: t('text', unit), distanceUnit: t('text', z.enum(['m', 'km'])), lengthUnit: t('text', z.enum(['cm', 'in'])),
      timezone: t('text', z.string().min(1).max(64)), locale: t('text', z.string().max(16)),
      restNormalSeconds: t('int', z.number().int().min(0).max(3600)), restHeavySeconds: t('int', z.number().int().min(0).max(3600)),
      restWarmupSeconds: t('int', z.number().int().min(0).max(3600)),
      notifications: t('json', z.object({ restTimer: z.boolean(), workoutReminder: z.boolean(), reminderTime: z.string().regex(/^\d{2}:\d{2}$/).nullable() }).partial()),
      rotation: t('json', z.object({ stablePercent: z.number().min(0).max(100), cycleWeeks: z.number().int().min(1).max(12) }).partial()),
      warmup: nn('json', DEFAULT_WARMUP_PREFERENCES, warmupPrefsSchema),
      progression: nn('json', DEFAULT_PROGRESSION_PREFERENCES, progressionPrefsSchema),
    },
  },
  {
    resource: 'body-measurements', table: 'body_measurements',
    fields: {
      measuredAt: req('text', isoDT), weightKg: t('real', pos), bodyFatPercent: t('real', z.number().min(1).max(70)),
      waistCm: cm(), neckCm: cm(), chestCm: cm(), shouldersCm: cm(), armLeftCm: cm(), armRightCm: cm(),
      forearmLeftCm: cm(), forearmRightCm: cm(), abdomenCm: cm(), hipsCm: cm(), thighLeftCm: cm(), thighRightCm: cm(),
      calfLeftCm: cm(), calfRightCm: cm(), source: t('text', source), importId: t('text', uuidS, { readOnly: true }), notes: t('text', z.string().max(2000)),
    },
  },
  {
    resource: 'training-phases', table: 'training_phases',
    fields: {
      type: req('text', z.enum(['volumen', 'mantenimiento', 'definicion', 'recomposicion', 'fuerza', 'personalizada'])),
      name: req('text', z.string().min(1).max(100)), startDate: req('text', isoDate), endDate: t('text', isoDate),
      targetWeightKg: t('real', pos), notes: t('text', z.string().max(2000)),
    },
  },
  {
    resource: 'recovery-logs', table: 'recovery_logs',
    fields: {
      date: req('text', isoDate), sleepHours: t('real', z.number().min(0).max(24)), sleepQuality: t('int', score),
      energy: t('int', score), fatigue: t('int', score), stress: t('int', score), discomfort: t('text', z.string().max(2000)),
      discomfortAreas: t('json', strArr), notes: t('text', z.string().max(2000)),
    },
  },
  {
    resource: 'progress-photos', table: 'progress_photos',
    fields: { takenAt: req('text', isoDT), pose: t('text', z.string().max(50)), fileName: t('text', undefined, { readOnly: true }), hasFile: t('bool', undefined, { readOnly: true }), notes: t('text', z.string().max(2000)) },
  },
  {
    resource: 'notes', table: 'notes',
    fields: { entity: t('text', z.string().max(50)), entityId: t('text', uuidS), body: req('text', z.string().min(1).max(10000)), pinned: t('bool') },
    filterable: ['entity', 'entityId'],
  },
  { resource: 'muscles', table: 'muscles', globalReadable: true, fields: { slug: req('text', z.string().max(60)), name: req('text', z.string().max(100)), region: req('text', z.string().max(60)) } },
  { resource: 'equipment', table: 'equipment', globalReadable: true, fields: { slug: req('text', z.string().max(60)), name: req('text', z.string().max(100)) } },
  {
    resource: 'exercises', table: 'exercises', globalReadable: true,
    fields: {
      name: req('text', z.string().min(1).max(150)), aliases: t('json', strArr), illustrationUrl: t('text', z.string().max(500)),
      primaryMuscleId: t('text', uuidS), equipmentId: t('text', uuidS), loadType: t('text', loadType),
      laterality: t('text', z.enum(['bilateral', 'unilateral', 'alternating'])),
      weightEntryMode: t('text', z.enum(['total', 'per_hand', 'per_side'])),
      trackingMode: t('text', z.enum(['weight_reps', 'reps', 'time', 'distance', 'time_distance', 'weight_time'])),
      movementPattern: t('text', z.string().max(60)),
      instructions: t('json', z.object({ preparation: strArr, execution: strArr, breathing: strArr, commonMistakes: strArr, safety: strArr }).partial()),
      contentStatus: t('text', z.enum(['verified', 'pending', 'user'])), source: t('text', source),
      externalId: t('text', z.string().max(120)), isCustom: t('bool'),
    },
    filterable: ['primaryMuscleId', 'equipmentId', 'source'],
  },
  { resource: 'exercise-muscles', table: 'exercise_muscles', globalReadable: true, fields: { exerciseId: req('text', uuidS), muscleId: req('text', uuidS), role: req('text', z.enum(['primary', 'secondary'])) }, filterable: ['exerciseId'] },
  { resource: 'exercise-variants', table: 'exercise_variants', globalReadable: true, fields: { exerciseId: req('text', uuidS), variantExerciseId: req('text', uuidS), label: t('text', z.string().max(100)) }, filterable: ['exerciseId'] },
  { resource: 'exercise-substitutions', table: 'exercise_substitutions', globalReadable: true, fields: { exerciseId: req('text', uuidS), substituteId: req('text', uuidS), compatibility: t('text', z.enum(['equivalent', 'similar', 'partial'])), notes: t('text', z.string().max(1000)) }, filterable: ['exerciseId'] },
  { resource: 'exercise-preferences', table: 'exercise_preferences', fields: { exerciseId: req('text', uuidS), classification: req('text', z.enum(['favorite', 'fixed', 'rotating', 'combinable', 'occasional', 'excluded'])), reason: t('text', z.string().max(500)) }, filterable: ['exerciseId'] },
  { resource: 'gyms', table: 'gyms', fields: { name: req('text', z.string().min(1).max(100)), notes: t('text', z.string().max(2000)), isDefault: t('bool') } },
  {
    resource: 'weight-scales', table: 'weight_scales',
    fields: {
      name: req('text', z.string().min(1).max(100)), unit: req('text', z.enum(['kg', 'lb', 'level'])),
      values: { type: 'json', column: '"values"', required: true, schema: z.array(z.number().nonnegative()).min(1).max(200) },
      secondaryUnit: t('text', unit), secondaryValues: t('json', z.array(z.number().nonnegative()).max(200)),
      kind: t('text', z.enum(['machine', 'dumbbell', 'plates', 'kettlebell', 'other'])), notes: t('text', z.string().max(2000)),
    },
  },
  {
    resource: 'machines', table: 'machines',
    fields: {
      gymId: t('text', uuidS), name: req('text', z.string().min(1).max(100)), exerciseId: t('text', uuidS), equipmentId: t('text', uuidS),
      kind: t('text', z.enum(['weight_stack', 'plate_loaded', 'numeric_levels', 'smith', 'cable', 'other'])),
      weightScaleId: t('text', uuidS), startingResistanceKg: t('real', nonNeg), resistanceVerified: t('bool'), notes: t('text', z.string().max(2000)),
    },
    filterable: ['gymId', 'exerciseId'],
  },
  {
    resource: 'bars', table: 'bars',
    fields: {
      gymId: t('text', uuidS), name: req('text', z.string().max(100)), weightValue: req('real', nonNeg), weightUnit: req('text', unit),
      kind: t('text', z.enum(['olympic', 'standard', 'ez', 'trap', 'smith', 'other'])), weightVerified: nn('bool', false), notes: t('text', z.string().max(2000)),
    },
  },
  { resource: 'plates', table: 'plates', fields: { gymId: t('text', uuidS), weightValue: req('real', pos), weightUnit: req('text', unit), pairs: t('int', z.number().int().min(0).max(50)) } },
  {
    resource: 'machine-settings', table: 'machine_settings',
    fields: {
      machineId: req('text', uuidS), exerciseId: t('text', uuidS), seatPosition: t('text', z.string().max(50)), backrestPosition: t('text', z.string().max(50)),
      other: nn('json', {}, z.record(z.string().max(50), z.string().max(100))), isDefault: nn('bool', false), notes: t('text', z.string().max(1000)),
    },
    filterable: ['machineId', 'exerciseId'],
  },
  {
    resource: 'routines', table: 'routines',
    fields: {
      name: req('text', z.string().min(1).max(100)), description: t('text', z.string().max(5000)), isTemplate: t('bool'), source: t('text', source),
      templateKey: t('text', z.string().max(100)), settings: t('json', z.record(z.string(), z.unknown())), archivedAt: t('text', isoDT),
    },
  },
  {
    resource: 'routine-days', table: 'routine_days',
    fields: {
      routineId: req('text', uuidS), weekday: t('int', z.number().int().min(1).max(7)), name: req('text', z.string().min(1).max(100)),
      position: t('int', z.number().int().min(0)), intensity: t('text', z.enum(['normal', 'light', 'optional', 'rest'])), notes: t('text', z.string().max(5000)),
    },
    filterable: ['routineId'],
  },
  {
    resource: 'routine-exercises', table: 'routine_exercises',
    fields: {
      routineDayId: req('text', uuidS), exerciseId: t('text', uuidS), position: t('int', z.number().int().min(0)), section: t('text', z.string().max(60)),
      supersetGroup: t('text', z.string().max(40)), setsMin: t('int', z.number().int().min(0).max(50)), setsMax: t('int', z.number().int().min(0).max(50)),
      repsMin: t('int', z.number().int().min(0).max(1000)), repsMax: t('int', z.number().int().min(0).max(1000)),
      durationMinSeconds: t('int', z.number().int().min(0)), durationMaxSeconds: t('int', z.number().int().min(0)),
      restSeconds: t('int', z.number().int().min(0).max(3600)), rirTarget: t('real', z.number().min(0).max(10)), toFailure: t('bool'),
      alternatives: t('json', z.array(uuidS)), isActive: t('bool'), inactiveReason: t('text', z.string().max(500)),
      originalText: t('text', z.string().max(1000)), notes: t('text', z.string().max(2000)),
    },
    filterable: ['routineDayId', 'exerciseId'],
  },
  {
    resource: 'workouts', table: 'workouts',
    fields: {
      routineDayId: t('text', uuidS), title: req('text', z.string().min(1).max(150)),
      status: t('text', z.enum(['in_progress', 'paused', 'finished', 'discarded'])), startedAt: req('text', isoDT), endedAt: t('text', isoDT),
      pausedSeconds: t('int', z.number().int().min(0)), pausedAt: t('text', isoDT), energy: t('int', score), fatigue: t('int', score),
      difficulty: t('int', score), notes: t('text', z.string().max(5000)), source: t('text', source),
      importId: t('text', uuidS, { readOnly: true }), summary: t('json', z.record(z.string(), z.unknown()), { readOnly: true }),
      warmupSeconds: t('int', z.number().int().min(0).max(7200)), cooldownSeconds: t('int', z.number().int().min(0).max(7200)),
      discomfort: nn('bool', false), discomfortNotes: t('text', z.string().max(2000)),
    },
    filterable: ['status', 'routineDayId'],
  },
  {
    resource: 'workout-exercises', table: 'workout_exercises',
    fields: {
      workoutId: req('text', uuidS), exerciseId: req('text', uuidS), routineExerciseId: t('text', uuidS), position: t('int', z.number().int().min(0)),
      supersetGroup: t('text', z.string().max(40)), machineId: t('text', uuidS), notes: t('text', z.string().max(2000)),
      discomfort: nn('bool', false), machineSettingId: t('text', uuidS),
    },
    filterable: ['workoutId', 'exerciseId'],
  },
  {
    resource: 'workout-sets', table: 'workout_sets',
    fields: {
      // La app coloca las aproximaciones en posiciones negativas antes de renumerar
      workoutExerciseId: req('text', uuidS), position: t('int', z.number().int().min(-1000)),
      setType: t('text', z.enum(['normal', 'warmup', 'failure', 'drop', 'failed_attempt', 'skipped'])),
      weightValue: t('real', nonNeg), weightUnit: t('text', unit), weightKg: t('real', nonNeg, { readOnly: true }),
      weightEntryMode: t('text', z.enum(['total', 'per_hand', 'per_side'])), loadType: t('text', loadType),
      machineLevel: t('real', nonNeg), bodyweightKg: t('real', pos), assistKg: t('real', nonNeg), addedKg: t('real', nonNeg),
      effectiveLoadKg: t('real', undefined, { readOnly: true }), reps: t('int', z.number().int().min(0).max(1000)),
      durationSeconds: t('real', nonNeg), distanceMeters: t('real', nonNeg), rir: t('real', z.number().min(0).max(10)),
      rpe: t('real', z.number().min(1).max(10)), completed: t('bool'),
      verificationStatus: t('text', z.enum(['verified', 'unverified', 'suspect', 'rejected'])), source: t('text', source),
      notes: t('text', z.string().max(2000)),
      warmupKind: t('text', z.enum(['general', 'approach'])), side: t('text', z.enum(['left', 'right'])),
      restSeconds: t('int', z.number().int().min(0).max(3600)),
    },
    filterable: ['workoutExerciseId'],
  },
  {
    resource: 'personal-records', table: 'personal_records',
    fields: {
      exerciseId: req('text', uuidS), recordType: req('text', z.enum(['max_weight', 'max_reps', 'max_volume_set', 'est_1rm'])),
      value: req('real'), workoutSetId: req('text', uuidS), achievedAt: req('text', isoDT),
    },
    filterable: ['exerciseId'],
  },
  {
    resource: 'rotation-plans', table: 'rotation_plans',
    fields: {
      routineId: req('text', uuidS), cycleStart: req('text', isoDate), weeks: req('int', z.number().int().min(1).max(12)),
      seed: req('text', z.string().max(100)), variant: t('int', z.number().int().min(0)),
      status: t('text', z.enum(['proposed', 'applied', 'discarded'])), config: t('json', z.record(z.string(), z.unknown())), plan: t('json', z.record(z.string(), z.unknown())),
      lockedWeeks: nn('json', [], z.array(z.number().int().min(1).max(12)).max(12)),
    },
    filterable: ['routineId', 'status'],
  },
  // ------------------------------------------------------------- Release 1
  {
    resource: 'mobility-movements', table: 'mobility_movements', globalReadable: true,
    fields: {
      slug: req('text', slugS), name: req('text', z.string().min(1).max(150)),
      movementType: req('text', z.enum(['general', 'joint_mobility', 'dynamic_stretch', 'activation', 'specific_prep', 'cooldown', 'static_stretch', 'breathing'])),
      focus: nn('json', [], z.array(z.enum(['general', 'push', 'pull', 'legs', 'arms', 'grip', 'core'])).max(7)),
      muscleGroups: nn('json', [], strList()), joints: nn('json', [], z.array(z.enum(['tobillo', 'rodilla', 'cadera', 'columna', 'hombro', 'escapula', 'codo', 'muneca', 'cuello'])).max(9)),
      defaultDurationSeconds: nn('int', 30, z.number().int().min(5).max(1800)), defaultReps: t('int', z.number().int().min(1).max(200)),
      side: nn('text', 'bilateral', movementSide), startPosition: t('text', z.string().max(500)), steps: nn('json', [], strList(15)),
      breathing: t('text', z.string().max(500)), commonErrors: nn('json', [], strList(10)), warnings: nn('json', [], strList(10)),
      equipment: nn('json', [], strList(10)), mediaPath: t('text', z.string().max(300)),
      sources: nn('json', [], z.array(z.object({ title: z.string().max(500), url: z.string().max(500).nullable(), note: z.string().max(1000).nullable() })).max(10)),
      contentStatus: nn('text', 'user', z.enum(['verified', 'pending', 'user'])), alternatives: nn('json', [], z.array(z.string().max(80)).max(20)),
      intensity: nn('text', 'low', z.enum(['low', 'moderate'])), isCustom: nn('bool', true),
    },
    filterable: ['slug', 'movementType'],
  },
  {
    resource: 'warmup-plans', table: 'warmup_plans',
    fields: {
      kind: nn('text', 'warmup', z.enum(['warmup', 'cooldown'])), routineDayId: t('text', uuidS), weekday: t('int', z.number().int().min(1).max(7)),
      mode: nn('text', 'normal', z.enum(['quick', 'normal', 'complete', 'custom'])), targetSeconds: nn('int', 480, z.number().int().min(0).max(3600)),
      estimatedSeconds: nn('int', 0, z.number().int().min(0).max(7200)), focus: nn('json', [], z.array(z.string().max(20)).max(10)),
      joints: nn('json', [], z.array(z.string().max(20)).max(10)), steps: nn('json', [], z.array(warmupStep).max(60)),
      dayType: nn('text', 'training', z.enum(['training', 'light', 'optional', 'rest'])), generatorVersion: nn('int', 1, z.number().int().min(1)),
      notes: t('text', z.string().max(2000)),
    },
    filterable: ['routineDayId', 'kind'],
  },
  {
    resource: 'warmup-sessions', table: 'warmup_sessions',
    fields: {
      kind: nn('text', 'warmup', z.enum(['warmup', 'cooldown'])), planId: t('text', uuidS), workoutId: t('text', uuidS),
      status: nn('text', 'in_progress', z.enum(['in_progress', 'paused', 'completed', 'partial', 'skipped', 'abandoned'])),
      startedAt: req('text', isoDT), endedAt: t('text', isoDT), pausedAt: t('text', isoDT), pausedSeconds: nn('int', 0, z.number().int().min(0)),
      activeSeconds: t('int', z.number().int().min(0).max(14400)), currentStepIndex: nn('int', 0, z.number().int().min(0).max(100)),
      steps: nn('json', [], z.array(warmupStep).max(60)), stepStates: nn('json', [], z.array(stepState).max(60)), notes: t('text', z.string().max(2000)),
    },
    filterable: ['workoutId', 'status', 'kind'],
  },
  {
    resource: 'exercise-ratings', table: 'exercise_ratings',
    fields: {
      exerciseId: req('text', uuidS), rating: req('text', z.enum(['like', 'neutral', 'dislike'])), workoutId: t('text', uuidS),
      ratedAt: req('text', isoDT), notes: t('text', z.string().max(1000)),
    },
    filterable: ['exerciseId'],
  },
  {
    resource: 'scale-captures', table: 'scale_captures',
    fields: {
      machineId: t('text', uuidS), weightScaleId: t('text', uuidS), hasFile: t('bool', undefined, { readOnly: true }), fileName: t('text', undefined, { readOnly: true }),
      status: nn('text', 'pending_review', z.enum(['pending_review', 'verified', 'rejected'])), proposedUnit: t('text', z.enum(['kg', 'lb', 'level'])),
      proposedValues: nn('json', [], z.array(z.number().nonnegative()).max(200)), ocrStatus: t('text', undefined, { readOnly: true, default: 'not_available' }),
      notes: t('text', z.string().max(1000)),
    },
    filterable: ['machineId', 'weightScaleId', 'status'],
  },
  {
    resource: 'progression-decisions', table: 'progression_decisions',
    fields: {
      exerciseId: req('text', uuidS), routineExerciseId: t('text', uuidS), machineId: t('text', uuidS),
      outcome: req('text', z.enum(['INCREASE_WEIGHT', 'MAINTAIN_WEIGHT', 'INCREASE_REPS', 'REVIEW_LOAD', 'INSUFFICIENT_DATA', 'NO_RECOMMENDATION'])),
      decision: req('text', z.enum(['accepted', 'rejected', 'postponed'])), suggestedWeightValue: t('real', nonNeg), suggestedWeightUnit: t('text', unit),
      suggestedRepsTarget: t('int', z.number().int().min(0).max(1000)), appliedWorkoutId: t('text', uuidS), decidedAt: req('text', isoDT),
      notes: t('text', z.string().max(1000)),
    },
    filterable: ['exerciseId', 'routineExerciseId'],
  },
  // ------------------------------------------------------------- RC6.5
  {
    resource: 'sensation-reports', table: 'sensation_reports',
    fields: {
      workoutId: req('text', uuidS), workoutExerciseId: req('text', uuidS), workoutSetId: t('text', uuidS), exerciseId: req('text', uuidS),
      recordedAt: req('text', isoDT), setNumber: t('int', z.number().int().min(0).max(100)), quickAnswer: t('text', z.string().max(100)),
      zones: nn('json', [], z.array(z.object({
        region: z.string().min(1).max(60), side: z.string().max(20), sensation: z.string().max(40), intensity: z.number().min(0).max(10),
      })).max(40)),
      machineId: t('text', uuidS), weightValue: t('real', nonNeg), weightUnit: t('text', unit), reps: t('int', z.number().int().min(0).max(1000)),
      weightEntryMode: t('text', z.string().max(20)), rir: t('real', z.number().min(0).max(10)), notes: t('text', z.string().max(1000)),
    },
    filterable: ['workoutId', 'exerciseId'],
  },
  {
    resource: 'app-feedback', table: 'app_feedback',
    fields: {
      category: req('text', z.enum(['idea', 'problema'])), body: req('text', z.string().min(1).max(2000)), sentAt: req('text', isoDT),
      appVersion: t('text', z.string().max(40)),
    },
  },
];

export const ENTITY_BY_RESOURCE = new Map<string, EntitySpec>(ENTITIES.map((e) => [e.resource, e]));
export const ENTITY_BY_TABLE = new Map<string, EntitySpec>(ENTITIES.map((e) => [e.table, e]));

export function entityFor(resource: string): EntitySpec | undefined {
  return ENTITY_BY_RESOURCE.get(resource);
}

/** Esquema zod para datos de escritura (todos opcionales y anulables; `required` se valida al crear). */
export function writeSchema(spec: EntitySpec, mode: 'create' | 'update'): z.ZodObject<Record<string, ZodTypeAny>> {
  const shape: Record<string, ZodTypeAny> = {};
  for (const [name, f] of Object.entries(spec.fields)) {
    if (f.readOnly) continue;
    let s: ZodTypeAny = f.schema ?? (f.type === 'bool' ? z.boolean() : f.type === 'int' ? z.number().int() : f.type === 'real' ? z.number() : f.type === 'json' ? z.unknown() : z.string());
    if (f.type === 'bool' && f.schema === undefined) s = z.boolean();
    if (mode === 'create' && f.required) shape[name] = s;
    else shape[name] = s.nullable().optional();
  }
  return z.object(shape).strict();
}
