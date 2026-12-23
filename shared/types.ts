/**
 * TRUE Gym — tipos compartidos backend/frontend.
 * Fuente de verdad: shared/openapi.yaml (v1). Mantener ambos alineados.
 * Cambios incompatibles requieren nueva versión de API y entrada en shared/CHANGELOG.md.
 */

export type UUID = string;
/** ISO 8601 UTC, p. ej. "2026-12-14T13:40:00.000Z" */
export type IsoDateTime = string;
/** Fecha de calendario "YYYY-MM-DD" */
export type IsoDate = string;

// ------------------------------------------------------------------ Envoltorios
export interface ApiSuccess<T, M = Record<string, unknown>> {
  data: T;
  meta: M;
}
export interface ListMeta {
  count: number;
  nextCursor: string | null;
}
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VERSION_CONFLICT'
  | 'DUPLICATE_IMPORT'
  | 'RATE_LIMITED'
  | 'INVALID_STATE'
  /** RC3: los vídeos sólo se descargan por la LAN (superficie remota con REMOTE_MEDIA=false). */
  | 'MEDIA_LAN_ONLY'
  | 'INTERNAL_ERROR';
export interface ApiError {
  error: { code: ErrorCode; message: string; details: unknown[] };
}

// ------------------------------------------------------------------ Enumeraciones
export type WeightUnit = 'kg' | 'lb';
export const LB_TO_KG = 0.45359237;
export type LoadType =
  | 'external'
  | 'barbell'
  | 'dumbbell'
  | 'machine_weight'
  | 'machine_level'
  | 'smith'
  | 'bodyweight'
  | 'bodyweight_plus'
  | 'assisted'
  | 'cable'
  | 'band'
  | 'time_distance'
  | 'unknown';
export type Laterality = 'bilateral' | 'unilateral' | 'alternating';
/** total = peso total; per_hand = peso de cada mancuerna; per_side = por lado (unilateral). */
export type WeightEntryMode = 'total' | 'per_hand' | 'per_side';
export type TrackingMode = 'weight_reps' | 'reps' | 'time' | 'distance' | 'time_distance' | 'weight_time';
export type SetType = 'normal' | 'warmup' | 'failure' | 'drop' | 'failed_attempt' | 'skipped';
export type VerificationStatus = 'verified' | 'unverified' | 'suspect' | 'rejected';
export type DataSource = 'user' | 'hevy_import' | 'template' | 'repdb' | 'seed' | 'calculated';
export type SubstitutionReason =
  | 'boredom'
  | 'equipment_busy'
  | 'unwanted'
  | 'equipment_unavailable'
  | 'discomfort'
  | 'try_new';
export type ExerciseClassification = 'favorite' | 'fixed' | 'rotating' | 'combinable' | 'occasional' | 'excluded';
export type PhaseType = 'volumen' | 'mantenimiento' | 'definicion' | 'recomposicion' | 'fuerza' | 'personalizada';
export type WorkoutStatus = 'in_progress' | 'paused' | 'finished' | 'discarded';
export type DayIntensity = 'normal' | 'light' | 'optional' | 'rest';
export type ContentStatus = 'verified' | 'pending' | 'user';

/** Nombres de recurso usados en rutas CRUD y en sincronización. */
export type Resource =
  | 'profiles'
  | 'preferences'
  | 'body-measurements'
  | 'training-phases'
  | 'muscles'
  | 'equipment'
  | 'exercises'
  | 'exercise-muscles'
  | 'exercise-variants'
  | 'exercise-substitutions'
  | 'exercise-preferences'
  | 'gyms'
  | 'machines'
  | 'weight-scales'
  | 'bars'
  | 'plates'
  | 'routines'
  | 'routine-days'
  | 'routine-exercises'
  | 'workouts'
  | 'workout-exercises'
  | 'workout-sets'
  | 'personal-records'
  | 'notes'
  | 'progress-photos'
  | 'recovery-logs'
  | 'rotation-plans'
  // Release 1 (v1.1, aditivos)
  | 'mobility-movements'
  | 'warmup-plans'
  | 'warmup-sessions'
  | 'exercise-ratings'
  | 'machine-settings'
  | 'scale-captures'
  | 'progression-decisions'
  // RC6.5
  | 'sensation-reports'
  | 'app-feedback';

// ------------------------------------------------------------------ Base
export interface SyncBase {
  id: UUID;
  version: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  deletedAt: IsoDateTime | null;
}

// ------------------------------------------------------------------ Auth
export interface PairRequest {
  pairingCode: string;
  deviceId: UUID;
  deviceName: string;
  platform?: string;
}
export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresAt: IsoDateTime;
  refreshToken: string;
  refreshTokenExpiresAt: IsoDateTime;
  userId: UUID;
  deviceId: UUID;
}

// ------------------------------------------------------------------ Perfil
export interface Profile extends SyncBase {
  name: string | null;
  birthDate: IsoDate | null;
  sex: 'masculino' | 'femenino' | 'otro' | 'prefiero_no_decir' | null;
  heightCm: number | null;
  goal: 'hipertrofia' | 'fuerza' | 'definicion' | 'mantenimiento' | 'recomposicion' | 'salud' | 'otro' | null;
  targetWeightKg: number | null;
  targetDate: IsoDate | null;
  experience: 'principiante' | 'intermedio' | 'avanzado' | null;
  weeklyFrequency: number | null;
  onboardingCompleted: boolean;
}
export type ProfileInput = Partial<Omit<Profile, keyof SyncBase>> & {
  currentWeightKg?: number | null;
  bodyFatPercent?: number | null;
};

export interface Preferences extends SyncBase {
  weightUnit: WeightUnit;
  distanceUnit: 'm' | 'km';
  lengthUnit: 'cm' | 'in';
  timezone: string;
  locale: string;
  restNormalSeconds: number;
  restHeavySeconds: number;
  restWarmupSeconds: number;
  notifications: { restTimer: boolean; workoutReminder: boolean; reminderTime: string | null };
  rotation: { stablePercent: number; cycleWeeks: number };
  /** Release 1. Ausente en clientes antiguos ⇒ usar DEFAULT_WARMUP_PREFERENCES. */
  warmup?: WarmupPreferences;
  /** Release 1. Ausente ⇒ DEFAULT_PROGRESSION_PREFERENCES. */
  progression?: ProgressionPreferences;
}

export interface BodyMeasurement extends SyncBase {
  measuredAt: IsoDateTime;
  weightKg: number | null;
  bodyFatPercent: number | null;
  waistCm: number | null;
  neckCm: number | null;
  chestCm: number | null;
  shouldersCm: number | null;
  armLeftCm: number | null;
  armRightCm: number | null;
  forearmLeftCm: number | null;
  forearmRightCm: number | null;
  abdomenCm: number | null;
  hipsCm: number | null;
  thighLeftCm: number | null;
  thighRightCm: number | null;
  calfLeftCm: number | null;
  calfRightCm: number | null;
  source: DataSource;
  notes: string | null;
}

export interface TrainingPhase extends SyncBase {
  type: PhaseType;
  name: string;
  startDate: IsoDate;
  endDate: IsoDate | null;
  targetWeightKg: number | null;
  notes: string | null;
}

/** Qué músculos sintió el usuario al terminar un ejercicio (mismo formato que envió la app del otro PC). */
export interface SensationZone { region: string; side: string; sensation: string; intensity: number }
export interface SensationReport extends SyncBase {
  workoutId: UUID;
  workoutExerciseId: UUID;
  workoutSetId: UUID | null;
  exerciseId: UUID;
  recordedAt: IsoDateTime;
  setNumber: number | null;
  quickAnswer: string | null;
  zones: SensationZone[];
  machineId: UUID | null;
  weightValue: number | null;
  weightUnit: WeightUnit | null;
  reps: number | null;
  weightEntryMode: string | null;
  rir: number | null;
  notes: string | null;
}
/** Sugerencia o problema de una de las personas que prueban la app. */
export interface AppFeedback extends SyncBase { category: 'idea' | 'problema'; body: string; sentAt: IsoDateTime; appVersion: string | null }

export interface RecoveryLog extends SyncBase {
  date: IsoDate;
  sleepHours: number | null;
  sleepQuality: number | null;
  energy: number | null;
  fatigue: number | null;
  stress: number | null;
  discomfort: string | null;
  discomfortAreas: string[];
  notes: string | null;
}

export interface ProgressPhoto extends SyncBase {
  takenAt: IsoDateTime;
  pose: string | null;
  fileName: string | null;
  hasFile: boolean;
  notes: string | null;
}

// ------------------------------------------------------------------ Catálogo
export interface Muscle extends SyncBase {
  slug: string;
  name: string;
  region: string;
}
export interface Equipment extends SyncBase {
  slug: string;
  name: string;
}
export interface ExerciseInstructions {
  preparation: string[];
  execution: string[];
  breathing: string[];
  commonMistakes: string[];
  safety: string[];
}
export interface Exercise extends SyncBase {
  name: string;
  aliases: string[];
  illustrationUrl: string | null;
  primaryMuscleId: UUID | null;
  equipmentId: UUID | null;
  loadType: LoadType;
  laterality: Laterality;
  weightEntryMode: WeightEntryMode;
  trackingMode: TrackingMode;
  movementPattern: string | null;
  instructions: ExerciseInstructions;
  contentStatus: ContentStatus;
  source: DataSource;
  externalId: string | null;
  isCustom: boolean;
}
export interface ExerciseMuscle extends SyncBase {
  exerciseId: UUID;
  muscleId: UUID;
  role: 'primary' | 'secondary';
}
export interface ExerciseVariant extends SyncBase {
  exerciseId: UUID;
  variantExerciseId: UUID;
  label: string | null;
}
export interface ExerciseSubstitution extends SyncBase {
  exerciseId: UUID;
  substituteId: UUID;
  compatibility: 'equivalent' | 'similar' | 'partial';
  notes: string | null;
}
export interface ExercisePreference extends SyncBase {
  exerciseId: UUID;
  classification: ExerciseClassification;
  reason: string | null;
}

// ------------------------------------------------------------------ Gimnasio y pesos
export interface Gym extends SyncBase {
  name: string;
  notes: string | null;
  isDefault: boolean;
}
export type MachineKind = 'weight_stack' | 'plate_loaded' | 'numeric_levels' | 'smith' | 'cable' | 'other';
export interface Machine extends SyncBase {
  gymId: UUID | null;
  name: string;
  exerciseId: UUID | null;
  equipmentId: UUID | null;
  /** weight_stack | plate_loaded | numeric_levels | smith | cable */
  kind: string;
  weightScaleId: UUID | null;
  /** Resistencia inicial (carro, palanca) si se conoce; null = desconocida */
  startingResistanceKg: number | null;
  resistanceVerified: boolean;
  notes: string | null;
}
export interface WeightScale extends SyncBase {
  name: string;
  unit: WeightUnit | 'level';
  values: number[];
  /** Release 1: tipo de escala (una escala puede compartirse entre varias máquinas). */
  kind?: 'machine' | 'dumbbell' | 'plates' | 'kettlebell' | 'other' | null;
  notes?: string | null;
  /** Escala secundaria impresa (máquinas de doble escala) */
  secondaryUnit: WeightUnit | null;
  secondaryValues: number[] | null;
}
export interface Bar extends SyncBase {
  gymId: UUID | null;
  name: string;
  weightValue: number;
  weightUnit: WeightUnit;
  /** Release 1. smith = barra guiada: weightValue es su resistencia inicial (puede ser 0 si está contrapesada). */
  kind?: 'olympic' | 'standard' | 'ez' | 'trap' | 'smith' | 'other' | null;
  /** false ⇒ peso de barra estimado; no se usa como dato verificado. */
  weightVerified?: boolean;
  notes?: string | null;
}
export interface Plate extends SyncBase {
  gymId: UUID | null;
  weightValue: number;
  weightUnit: WeightUnit;
  pairs: number;
}

// ------------------------------------------------------------------ Rutinas
export interface Routine extends SyncBase {
  name: string;
  description: string | null;
  isTemplate: boolean;
  source: DataSource;
  templateKey: string | null;
  settings: Record<string, unknown>;
  archivedAt: IsoDateTime | null;
}
export interface RoutineDay extends SyncBase {
  routineId: UUID;
  weekday: number | null; // 1=lunes … 7=domingo
  name: string;
  position: number;
  intensity: DayIntensity;
  notes: string | null;
}
export interface RoutineExercise extends SyncBase {
  routineDayId: UUID;
  exerciseId: UUID | null;
  position: number;
  section: string | null;
  supersetGroup: string | null;
  setsMin: number | null;
  setsMax: number | null;
  repsMin: number | null;
  repsMax: number | null;
  durationMinSeconds: number | null;
  durationMaxSeconds: number | null;
  restSeconds: number | null;
  rirTarget: number | null;
  toFailure: boolean;
  alternatives: UUID[];
  isActive: boolean;
  inactiveReason: string | null;
  originalText: string | null;
  notes: string | null;
}

// ------------------------------------------------------------------ Entrenamientos
export interface Workout extends SyncBase {
  routineDayId: UUID | null;
  title: string;
  status: WorkoutStatus;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime | null;
  pausedSeconds: number;
  pausedAt: IsoDateTime | null;
  energy: number | null;
  fatigue: number | null;
  difficulty: number | null;
  notes: string | null;
  source: DataSource;
  importId: UUID | null;
  summary: WorkoutSummary | null;
  /** Release 1: tiempos separados (s). null = no registrado. */
  warmupSeconds?: number | null;
  cooldownSeconds?: number | null;
  /** Molestias declaradas en la sesión (bloquea sugerencias de progresión). No es un diagnóstico. */
  discomfort?: boolean;
  discomfortNotes?: string | null;
}
export interface WorkoutExercise extends SyncBase {
  workoutId: UUID;
  exerciseId: UUID;
  routineExerciseId: UUID | null;
  position: number;
  supersetGroup: string | null;
  machineId: UUID | null;
  notes: string | null;
  /** Release 1: molestia declarada en este ejercicio durante la sesión. */
  discomfort?: boolean;
  /** Release 1: configuración de máquina usada (asiento, respaldo…). */
  machineSettingId?: UUID | null;
  /** Sólo en respuestas (GET /workouts/{id}/full, POST /workouts/start): el ejercicio viene del plan de rotación aplicado. No se envía en sync. */
  rotation?: { planId: UUID; week: number; kind: 'rotated' | 'combined'; originalExerciseId: UUID; plannedSets: number | null; reason: string };
}
/**
 * Clasificación de una serie (Release 1). Se deriva de setType + warmupKind sin romper SetType:
 * - warmup + warmupKind 'approach' → serie de aproximación
 * - warmup (+ 'general' o null)    → serie de calentamiento
 * - normal | failure               → serie efectiva
 * - drop                           → serie descendente (efectiva)
 * - failed_attempt                 → intento fallido (nunca récord)
 * - skipped                        → omitida
 */
export type SetRole = 'warmup' | 'approach' | 'effective' | 'drop' | 'failed' | 'skipped';
export type WarmupKind = 'general' | 'approach';
export interface WorkoutSet extends SyncBase {
  workoutExerciseId: UUID;
  position: number;
  setType: SetType;
  weightValue: number | null;
  weightUnit: WeightUnit | null;
  weightKg: number | null;
  weightEntryMode: WeightEntryMode;
  loadType: LoadType;
  machineLevel: number | null;
  bodyweightKg: number | null;
  assistKg: number | null;
  addedKg: number | null;
  effectiveLoadKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rir: number | null;
  rpe: number | null;
  completed: boolean;
  verificationStatus: VerificationStatus;
  source: DataSource;
  notes: string | null;
  /** Release 1: sólo con setType 'warmup'. 'approach' = serie de aproximación. */
  warmupKind?: WarmupKind | null;
  /** Release 1: lado en ejercicios unilaterales registrados por lado. */
  side?: 'left' | 'right' | null;
  /** Release 1: descanso real tras la serie (s), si el cliente lo mide. */
  restSeconds?: number | null;
}
export interface PersonalRecord extends SyncBase {
  exerciseId: UUID;
  recordType: 'max_weight' | 'max_reps' | 'max_volume_set' | 'est_1rm';
  value: number;
  workoutSetId: UUID;
  achievedAt: IsoDateTime;
}
export interface WorkoutSummary {
  /** Versión de las reglas de cálculo (shared/logic/summary.ts). Ausente = resumen anterior a Release 1. */
  rulesVersion?: number;
  durationSeconds: number;
  completedSets: number;
  totalReps: number;
  validVolumeKg: number;
  exercisesCompleted: number;
  failedAttempts: number;
  skippedSets: number;
  excludedFromStats: number;
  newRecords: Array<{ exerciseId: UUID; recordType: PersonalRecord['recordType']; value: number; previous: number | null }>;
  comparison: {
    previousWorkoutId: UUID;
    previousVolumeKg: number;
    volumeDeltaKg: number;
    previousReps: number;
    repsDelta: number;
  } | null;
  routineCompliance: number | null;
  feelings: { energy: number | null; fatigue: number | null; difficulty: number | null };
  // ---- Release 1 (opcionales para compatibilidad) ----
  timing?: {
    totalSeconds: number;
    warmupSeconds: number | null;
    workSeconds: number;
    restSeconds: number | null;
    cooldownSeconds: number | null;
    pausedSeconds: number;
  };
  effectiveSets?: number;
  warmupSets?: number;
  approachSets?: number;
  dropSets?: number;
  /** Volumen excluido por datos dudosos (sospechosos, no verificados, rechazados), kg. */
  excludedVolumeKg?: number;
  notes?: string | null;
  discomfort?: boolean;
}

// ------------------------------------------------------------------ Importación
export interface ImportIssue {
  id: string;
  kind: 'suspect_outlier' | 'possible_unit_error' | 'duplicate_workout' | 'parse_error' | 'possible_duplicate_exercise';
  severity: 'info' | 'warning' | 'error';
  message: string;
  row: number | null;
  exerciseName?: string;
  resolution: 'pending' | 'accept' | 'reject' | 'as_lb';
}
export interface ImportPreview {
  id: UUID;
  status: 'preview' | 'committed' | 'cancelled' | 'undone';
  stats: { workouts: number; sets: number; reps: number; distinctExercises: number; measurements: number };
  exercises: Array<{ hevyName: string; sets: number; suggestedExerciseId: UUID | null; possibleDuplicates: string[] }>;
  issues: ImportIssue[];
}

// ------------------------------------------------------------------ Sync
export interface SyncOperation {
  opId: UUID;
  entity: Resource;
  entityId: UUID;
  op: 'upsert' | 'delete';
  baseVersion: number | null;
  data?: Record<string, unknown>;
  clientUpdatedAt?: IsoDateTime;
}
export interface SyncPushRequest {
  deviceId: UUID;
  operations: SyncOperation[];
}
export interface SyncOpResult {
  opId: UUID;
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  entity: Resource;
  entityId: UUID;
  version: number | null;
  serverRecord: Record<string, unknown> | null;
  conflictId: UUID | null;
  error: { code: ErrorCode; message: string; details?: unknown[] } | null;
  /** true si se aplicó con fusión automática por campos. */
  merged?: boolean;
}
/** Release 1: la respuesta de push incluye un resumen para no ocultar rechazos. */
export interface SyncPushResponse {
  results: SyncOpResult[];
  cursor: string;
  summary?: { applied: number; duplicate: number; conflict: number; rejected: number; allApplied: boolean };
}
export interface SyncChange {
  seq: number;
  entity: Resource;
  entityId: UUID;
  op: 'upsert' | 'delete';
  version: number;
  record: Record<string, unknown>;
  changedAt: IsoDateTime;
}
export interface SyncPullResponse {
  changes: SyncChange[];
  cursor: string;
  hasMore: boolean;
  /** El servidor se restauró desde una copia: esta página empieza desde cero y conviene reenviar lo que falte. */
  reset?: boolean;
}

// ------------------------------------------------------------------ Rotación
export interface RotationGenerateRequest {
  routineId: UUID;
  cycleStart?: IsoDate;
  weeks?: number;
  stablePercent?: number;
  seed?: string;
  variant?: number;
  availableEquipmentIds?: UUID[];
  /** Release 1: porcentaje de variedad (0–100) = 100 − stablePercent; si se envían ambos manda varietyPercent. */
  varietyPercent?: number;
}
export interface RotationSlot {
  routineExerciseId: UUID;
  originalExerciseId: UUID | null;
  exerciseId: UUID | null;
  sets: number | null;
  kind: 'stable' | 'rotated' | 'combined' | 'excluded';
  reason: string;
  /** Combinado: segunda variante y sus series (la suma conserva las series programadas). */
  combinedWith?: { exerciseId: UUID; sets: number } | null;
  /** Release 1: código de motivo estable para la UI. */
  reasonCode?: RotationReasonCode;
  /** Release 1: semana bloqueada o regenerada. */
  locked?: boolean;
}
export type RotationReasonCode =
  | 'fixed' | 'favorite' | 'stable_week' | 'weekly_rotation' | 'occasional' | 'combined'
  | 'excluded_substituted' | 'excluded_no_alternative' | 'inactive';
export interface RotationPlan extends SyncBase {
  routineId: UUID;
  cycleStart: IsoDate;
  weeks: number;
  seed: string;
  variant: number;
  status: 'proposed' | 'applied' | 'discarded';
  config: Record<string, unknown>;
  /** Release 1: semanas bloqueadas (no se regeneran). */
  lockedWeeks?: number[];
  plan: { weeks: Array<{ week: number; days: Array<{ routineDayId: UUID; slots: RotationSlot[] }> }> };
}

// ================================================================== RELEASE 1 (contrato v1.1)
// Todo lo siguiente es aditivo. Ver shared/RELEASE_1_CONTRACT.md.

// ------------------------------------------------------------------ Calentamiento y movilidad
export type MovementType =
  | 'general' // activación general (elevar temperatura y pulso)
  | 'joint_mobility' // movilidad articular dinámica
  | 'dynamic_stretch' // estiramiento dinámico
  | 'activation' // activación muscular específica
  | 'specific_prep' // patrón específico del ejercicio principal
  | 'cooldown' // vuelta a la calma (baja intensidad)
  | 'static_stretch' // estiramiento estático (sólo vuelta a la calma, opcional)
  | 'breathing';
export type Joint = 'tobillo' | 'rodilla' | 'cadera' | 'columna' | 'hombro' | 'escapula' | 'codo' | 'muneca' | 'cuello';
export type MovementFocus = 'general' | 'push' | 'pull' | 'legs' | 'arms' | 'grip' | 'core';
export type MovementSide = 'bilateral' | 'left' | 'right' | 'alternating' | 'each_side';
export interface MovementSource {
  title: string;
  url: string | null;
  note: string | null;
}
export interface MobilityMovement extends SyncBase {
  /** Identificador legible estable (catálogo). */
  slug: string;
  name: string;
  movementType: MovementType;
  focus: MovementFocus[];
  muscleGroups: string[];
  joints: Joint[];
  defaultDurationSeconds: number;
  defaultReps: number | null;
  side: MovementSide;
  startPosition: string | null;
  steps: string[];
  breathing: string | null;
  commonErrors: string[];
  warnings: string[];
  equipment: string[];
  /** Recurso local (p. ej. "mobility/circulos-brazos.webp"); null = sin ilustración aún. */
  mediaPath: string | null;
  sources: MovementSource[];
  /** pending = redactado sin revisión profesional; verified = revisado; user = creado por el usuario. */
  contentStatus: ContentStatus;
  /** slugs de movimientos compatibles */
  alternatives: string[];
  intensity: 'low' | 'moderate';
  isCustom: boolean;
}
/** Coincide con WarmupPreset del frontend (sin 'skip', que es un estado de sesión). */
export type WarmupMode = 'quick' | 'normal' | 'complete' | 'custom';
export const WARMUP_MODE_SECONDS: Record<Exclude<WarmupMode, 'custom'>, number> = { quick: 300, normal: 480, complete: 600 };
export type WarmupPhase = 'general' | 'mobility' | 'specific' | 'approach' | 'cooldown' | 'stretch';
export interface ApproachPreferences {
  /** Máximo de series de aproximación por ejercicio (0–4). */
  maxSets: number;
  /** Carga de trabajo mínima (kg) para proponer aproximaciones. */
  minWorkingKg: number;
  experience: 'principiante' | 'intermedio' | 'avanzado';
  /** Esquema: porcentaje de la carga de trabajo y repeticiones (convención práctica, ver docs). */
  scheme: Array<{ percent: number; reps: number }>;
  /** Reducir aproximaciones si el grupo muscular ya trabajó en la sesión. */
  reduceIfMuscleWarm: boolean;
}
export interface WarmupPreferences {
  enabled: boolean;
  defaultMode: WarmupMode;
  customSeconds: number | null;
  includeGeneral: boolean;
  includeMobility: boolean;
  includeSpecific: boolean;
  includeApproachSets: boolean;
  includeCooldown: boolean;
  /** Estiramientos estáticos finales opcionales (nunca antes de fuerza por defecto). */
  includeStaticStretching: boolean;
  /** Segundos por estiramiento estático (10–60). */
  staticStretchSeconds: number;
  cooldownSeconds: number;
  excludedMovementSlugs: string[];
  favoriteMovementSlugs: string[];
  approach: ApproachPreferences;
}
export const DEFAULT_APPROACH_PREFERENCES: ApproachPreferences = {
  maxSets: 3,
  minWorkingKg: 20,
  experience: 'intermedio',
  scheme: [
    { percent: 50, reps: 8 },
    { percent: 70, reps: 4 },
    { percent: 85, reps: 2 },
  ],
  reduceIfMuscleWarm: true,
};
export const DEFAULT_WARMUP_PREFERENCES: WarmupPreferences = {
  enabled: true,
  defaultMode: 'normal',
  customSeconds: null,
  includeGeneral: true,
  includeMobility: true,
  includeSpecific: true,
  includeApproachSets: true,
  includeCooldown: true,
  includeStaticStretching: false,
  staticStretchSeconds: 30,
  cooldownSeconds: 300,
  excludedMovementSlugs: [],
  favoriteMovementSlugs: [],
  approach: DEFAULT_APPROACH_PREFERENCES,
};
export interface WarmupStep {
  /** estable dentro del plan */
  id: string;
  phase: WarmupPhase;
  /** null en pasos de aproximación */
  movementSlug: string | null;
  name: string;
  durationSeconds: number;
  reps: number | null;
  sets: number;
  side: MovementSide;
  optional: boolean;
  /** phase 'approach': ejercicio y cargas (nunca superiores a la de trabajo ni a las disponibles). */
  exerciseId?: UUID | null;
  approachSets?: ApproachSet[];
  alternatives: string[];
  reason: string;
}
export interface WarmupPlan extends SyncBase {
  kind: 'warmup' | 'cooldown';
  routineDayId: UUID | null;
  weekday: number | null;
  mode: WarmupMode;
  targetSeconds: number;
  /** Suma estimada de los pasos con tiempo (excluye aproximaciones). */
  estimatedSeconds: number;
  focus: MovementFocus[];
  joints: Joint[];
  steps: WarmupStep[];
  /** rest = día de descanso: steps vacío, sin obligaciones. */
  dayType: 'training' | 'light' | 'optional' | 'rest';
  generatorVersion: number;
  notes: string | null;
}
export type CooldownPlan = WarmupPlan & { kind: 'cooldown' };
export type CooldownStep = WarmupStep;
export type WarmupSessionStatus = 'in_progress' | 'paused' | 'completed' | 'partial' | 'skipped' | 'abandoned';
export interface WarmupStepState {
  stepId: string;
  status: 'pending' | 'done' | 'skipped' | 'replaced';
  replacementSlug: string | null;
  repeats: number;
  completedAt: IsoDateTime | null;
}
export interface WarmupSession extends SyncBase {
  kind: 'warmup' | 'cooldown';
  planId: UUID | null;
  workoutId: UUID | null;
  status: WarmupSessionStatus;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime | null;
  pausedAt: IsoDateTime | null;
  pausedSeconds: number;
  /** Segundos activos (endedAt − startedAt − pausas). Calculado al cerrar. */
  activeSeconds: number | null;
  currentStepIndex: number;
  /** Copia de los pasos del plan al iniciar (la sesión no cambia si el plan se regenera). */
  steps: WarmupStep[];
  stepStates: WarmupStepState[];
  notes: string | null;
}
export type CooldownSession = WarmupSession & { kind: 'cooldown' };
export interface WarmupGenerateRequest {
  kind?: 'warmup' | 'cooldown';
  routineDayId?: UUID;
  weekday?: number;
  mode?: WarmupMode;
  customSeconds?: number;
  /** Cargas de trabajo previstas para calcular aproximaciones (si no, se usa la última sesión equivalente). */
  workingLoads?: Array<{ exerciseId: UUID; weightValue: number; weightUnit: WeightUnit }>;
  /** true = guardar como warmup-plan (sincronizable). Por defecto sólo previsualiza. */
  save?: boolean;
}
export type WarmupStepAction = 'done' | 'skip' | 'replace' | 'repeat' | 'undo';

// ------------------------------------------------------------------ Aproximación
export interface ApproachSet {
  index: number;
  percentOfWorking: number;
  /** Valor tal como se carga (unidad de la escala/equipo). */
  weightValue: number;
  weightUnit: WeightUnit;
  weightKg: number;
  reps: number;
  /** true si coincide con un valor disponible de la escala/equipo registrado. */
  available: boolean;
}
export interface ApproachRequest {
  exerciseId: UUID;
  workingWeightValue: number;
  workingWeightUnit: WeightUnit;
  machineId?: UUID | null;
  /** Grupo muscular ya trabajado en la sesión (reduce aproximaciones). */
  muscleAlreadyWarm?: boolean;
}
export interface ApproachResult {
  exerciseId: UUID;
  sets: ApproachSet[];
  reason: string;
  /** Fuente de valores disponibles; 'rounded' = sin escala registrada (redondeo hacia abajo). */
  scaleSource: 'machine_scale' | 'weight_scale' | 'plates' | 'rounded';
}

// ------------------------------------------------------------------ Progresión
export type ProgressionOutcome =
  | 'INCREASE_WEIGHT'
  | 'MAINTAIN_WEIGHT'
  | 'INCREASE_REPS'
  | 'REVIEW_LOAD'
  | 'INSUFFICIENT_DATA'
  | 'NO_RECOMMENDATION';
export interface ProgressionPreferences {
  enabled: boolean;
  /** RIR mínimo en todas las series efectivas para considerar el esfuerzo compatible con subir. */
  minRirForIncrease: number;
  /** RPE máximo (si sólo hay RPE). */
  maxRpeForIncrease: number;
  /** Sesiones equivalentes consecutivas por debajo del mínimo para sugerir revisar la carga. */
  reviewAfterSessionsBelowMin: number;
  /** Fatiga declarada (1–10) a partir de la cual no se sugiere subir. */
  fatigueBlockThreshold: number;
  /** Definición: mantener rendimiento (por defecto) o seguir progresando. */
  cutPriority: 'maintain_performance' | 'progress';
  /** Volumen y demás etapas. */
  bulkPriority: 'progress' | 'conservative';
}
export const DEFAULT_PROGRESSION_PREFERENCES: ProgressionPreferences = {
  enabled: true,
  minRirForIncrease: 1,
  maxRpeForIncrease: 9,
  reviewAfterSessionsBelowMin: 2,
  fatigueBlockThreshold: 8,
  cutPriority: 'maintain_performance',
  bulkPriority: 'progress',
};
export interface ProgressionSuggestion {
  exerciseId: UUID;
  routineExerciseId: UUID | null;
  machineId: UUID | null;
  outcome: ProgressionOutcome;
  /** Explicación en español: motivos verificables. */
  reasons: string[];
  current: { weightValue: number | null; weightUnit: WeightUnit | null; weightKg: number | null; repsBySet: number[] } | null;
  suggested: { weightValue: number | null; weightUnit: WeightUnit | null; weightKg: number | null; repsTarget: number | null } | null;
  /** Opción alternativa (p. ej. en definición: mantener por defecto, subir como opción). */
  option: { outcome: ProgressionOutcome; weightValue: number | null; weightUnit: WeightUnit | null; weightKg: number | null } | null;
  basedOnWorkoutIds: UUID[];
  target: { sets: number | null; repsMin: number | null; repsMax: number | null; rirTarget: number | null };
  intensityClass: 'normal' | 'light';
  /** Nunca se aplica sola: requiere una decisión explícita (progression-decisions). */
  requiresAcceptance: true;
  rulesVersion: number;
}
export interface ProgressionDecision extends SyncBase {
  exerciseId: UUID;
  routineExerciseId: UUID | null;
  machineId: UUID | null;
  outcome: ProgressionOutcome;
  decision: 'accepted' | 'rejected' | 'postponed';
  suggestedWeightValue: number | null;
  suggestedWeightUnit: WeightUnit | null;
  suggestedRepsTarget: number | null;
  appliedWorkoutId: UUID | null;
  decidedAt: IsoDateTime;
  notes: string | null;
}

// ------------------------------------------------------------------ Rotación 2.0
export type ExerciseRatingValue = 'like' | 'neutral' | 'dislike';
export interface ExerciseRating extends SyncBase {
  exerciseId: UUID;
  rating: ExerciseRatingValue;
  workoutId: UUID | null;
  ratedAt: IsoDateTime;
  notes: string | null;
}
export interface RotationUsage {
  exerciseId: UUID;
  timesUsed: number;
  lastUsedAt: IsoDateTime | null;
  rating: ExerciseRatingValue | null;
}

// ------------------------------------------------------------------ Mi gimnasio
export interface MachineSetting extends SyncBase {
  machineId: UUID;
  exerciseId: UUID | null;
  seatPosition: string | null;
  backrestPosition: string | null;
  /** Otros ajustes (rodillo, agarre, altura de polea…) como pares clave/valor. */
  other: Record<string, string>;
  isDefault: boolean;
  notes: string | null;
}
export type ScaleCaptureStatus = 'pending_review' | 'verified' | 'rejected';
/**
 * Fotografía de una escala para reconocimiento futuro. NO hay OCR implementado:
 * ocrStatus es siempre 'not_available' y los valores los introduce y verifica el usuario.
 */
export interface ScaleCapture extends SyncBase {
  machineId: UUID | null;
  weightScaleId: UUID | null;
  hasFile: boolean;
  fileName: string | null;
  status: ScaleCaptureStatus;
  proposedUnit: WeightUnit | 'level' | null;
  proposedValues: number[];
  ocrStatus: 'not_available';
  notes: string | null;
}

// ------------------------------------------------------------------ Estadísticas
export type ComparePeriod = 'last_equivalent' | 'previous_week' | 'last_30_days' | 'last_90_days' | 'phase_start' | 'custom';
export interface PeriodMetrics {
  from: IsoDate;
  to: IsoDate;
  sessions: number;
  effectiveSets: number;
  totalReps: number;
  validVolumeKg: number;
  avgEnergy: number | null;
  avgFatigue: number | null;
  avgSleepHours: number | null;
  bodyweightAvgKg: number | null;
  measurements: number;
}
export interface PeriodComparison {
  period: ComparePeriod;
  current: PeriodMetrics;
  previous: PeriodMetrics | null;
  /** Fuerza comparada sólo entre el mismo ejercicio y la misma máquina. */
  strength: Array<{ exerciseId: UUID; machineId: UUID | null; currentBestE1rmKg: number | null; previousBestE1rmKg: number | null }>;
  notes: string[];
}
export interface BodyStats {
  measurementsCount: number;
  weight: Array<{ date: IsoDate; weightKg: number; avg7: number | null }>;
  weeklyChange: Array<{ weekStart: IsoDate; avgKg: number; changeKg: number | null; measurements: number }>;
  waist: Array<{ date: IsoDate; waistCm: number }>;
  latest: Record<string, number | null> | null;
  first: Record<string, number | null> | null;
  notes: string[];
}

// =====================================================================================
// RC3 (contrato 1.2.0) — servidor en el PC, vinculación QR, sincronización inicial, multimedia.
// Ver shared/RC3_CONTRACT.md
// =====================================================================================
export type ServerSurface = 'local' | 'lan' | 'remote';

/** Contenido exacto (JSON compacto) del QR de vinculación, versión 1. */
export interface PairingQrPayload {
  t: 'truegym-pair';
  v: 1;
  serverId: UUID;
  name: string;
  urls: { lan: string | null; local: string | null; remote: string | null };
  /** Código de un solo uso «XXXX-XXXX». */
  code: string;
  exp: IsoDateTime;
  tls: { caSha256: string | null; certSha256: string | null };
}

export interface ServerInfo {
  serverId: UUID;
  name: string;
  apiVersion: 'v1';
  version: string;
  contractVersion: string;
  surface: ServerSurface;
  tls: { caSha256: string; certSha256: string; validTo: string } | null;
  pairingRequired: boolean;
  features: { media: boolean; initialSync: boolean; remote: boolean };
  serverTime: IsoDateTime;
}

export interface PairingCodeCreated {
  id: UUID;
  code: string;
  expiresAt: IsoDateTime;
  qrPayload: PairingQrPayload;
  /** SVG del QR (sólo panel local). */
  qrSvg: string;
}
export interface PairingCodeStatus {
  id: UUID;
  method: 'qr' | 'manual' | 'cli' | null;
  status: 'pending' | 'paired' | 'expired';
  expiresAt: IsoDateTime;
  pairedAt: IsoDateTime | null;
  device: { id: UUID; name: string; platform: string } | null;
}

export interface BackupStatus {
  last: { name: string; createdAt: IsoDateTime; sizeBytes: number; verified: boolean | null } | null;
  count: number;
  keep: number;
  intervalHours: number;
  nextAutoAt: IsoDateTime | null;
  dir: string;
}

export interface ServerStatus {
  server: { name: string; serverId: UUID; version: string; pid: number; startedAt: IsoDateTime; uptimeSeconds: number; hostname: string; node: string; os: string };
  surfaces: Array<{ surface: ServerSurface; url: string; listening: boolean; tls: boolean; note?: string }>;
  network: { lanAddress: string | null; prefixLength: number | null; interfaceName: string | null; profile: string | null; gateway: string | null };
  tls: { caSha256: string; certSha256: string; validTo: string } | null;
  database: { path: string; sizeBytes: number; schemaVersion: number; integrity: string; workouts: number; sets: number; reps: number; routines: number };
  media: { available: number; missing: number; totalBytes: number; diskFreeBytes: number | null; coverage: { exercises: number; withVideo: number } };
  devices: { total: number; active: number; lastSyncAt: IsoDateTime | null };
  backups: BackupStatus;
  remote: { enabled: boolean; publicUrl: string | null; reachable: boolean | null; mediaAllowed: boolean };
  recentErrors: number;
}

// ------------------------------------------------------------------ Sincronización inicial
export type InitialClassification = 'same' | 'pc_newer' | 'phone_newer' | 'conflict' | 'duplicate' | 'phone_only' | 'incompatible';
export type InitialAction = 'none' | 'pull' | 'push' | 'resolve' | 'remap' | 'skip';

export interface InitialSyncRecord {
  entity: string;
  id: UUID;
  version?: number;
  updatedAt?: IsoDateTime;
  deletedAt?: IsoDateTime | null;
  /** Campos de clave natural según la entidad (ver RC3_CONTRACT §4.2). */
  naturalKey?: Record<string, unknown>;
}
export interface InitialSyncPlanRequest { deviceId: UUID; lastSyncAt?: IsoDateTime | null; records: InitialSyncRecord[] }
export interface InitialSyncPlanItem { entity: string; localId: UUID; classification: InitialClassification; action: InitialAction; serverId: UUID | null; serverVersion: number | null; reason: string }
export interface InitialSyncPlan {
  planId: UUID;
  generatedAt: IsoDateTime;
  summary: { pcOnly: number; phoneOnly: number; same: number; duplicates: number; incompatible: number; conflicts: number; phoneNewer: number; pcNewer: number };
  pcOnlyByEntity: Record<string, number>;
  items: InitialSyncPlanItem[];
  remap: Record<UUID, UUID>;
  blocking: boolean;
}
export interface InitialSyncSummary {
  workouts: number;
  sets: number;
  reps: number;
  routines: number;
  activeRoutine: { id: UUID; name: string } | null;
  firstWorkoutAt: IsoDateTime | null;
  lastWorkoutAt: IsoDateTime | null;
  bodyMeasurements: number;
  mediaAvailable: number;
  mediaBytes: number;
}
export interface SyncCompleteness {
  complete: boolean;
  blocking: { pendingChangesForDevice: number; openConflicts: number; lastPushRejected: number; pendingMediaFiles: number };
  lastPullAt: IsoDateTime | null;
  lastPushSummary: { applied: number; duplicate: number; conflict: number; rejected: number } | null;
}

// ------------------------------------------------------------------ Multimedia
export type MediaTargetKind = 'exercise' | 'warmup' | 'cooldown' | 'shared';
/** Avatar 3D propio (shared/AVATAR_MEDIA_CONTRACT.md). */
export type MediaAssetType = 'rendered_video' | 'animation' | 'avatar' | 'skeleton' | 'equipment' | 'texture' | 'material' | 'thumbnail';
export type MediaQuality = 'sd' | 'hd' | 'lod0' | 'lod1' | 'lod2';
export type MediaAngle = 'front' | 'side' | 'back' | 'three_quarter' | 'top' | 'orbit';
export type MediaDependencyRole = 'avatar' | 'skeleton' | 'equipment' | 'texture' | 'material' | 'rendered_from';
export interface MediaDependency { assetId: UUID; role: MediaDependencyRole; required: boolean }
export interface MediaSegment { exerciseId: UUID | null; movementSlug: string | null; startSeconds: number | null; endSeconds: number | null; notes: string | null }
export type MediaReviewStatus = 'pending_review' | 'technical_ok' | 'visual_reviewed' | 'rejected';
export interface MediaLicenseInfo { code: string; name: string; url: string | null; attributionRequired: boolean; shareAlike: boolean }
export interface MediaItem {
  id: UUID;
  targetKind: MediaTargetKind;
  exerciseId: UUID | null;
  movementSlug: string | null;
  /** Todos los ejercicios/movimientos que muestra el recurso (incluye el principal). */
  exerciseIds: UUID[];
  movementSlugs: string[];
  segments: MediaSegment[];
  assetType: MediaAssetType;
  origin: 'avatar_3d' | 'third_party';
  /** mp4 | webm | glb | gltf | webp | png | jpg | ktx2 | json */
  format: string | null;
  title: string;
  description: string | null;
  variant: string | null;
  angle: MediaAngle | string | null;
  quality: MediaQuality;
  /** MIME: 'video/mp4' | 'video/webm' | 'model/gltf-binary' | 'model/gltf+json' | 'image/webp' | … */
  contentType: string;
  frameRate: number | null;
  repetitions: number | null;
  loopable: boolean | null;
  /** Ids de músculo del catálogo del backend (p. ej. 'pecho', 'deltoide_anterior'). */
  muscles: { primary: string[]; secondary: string[] } | null;
  equipment: string[] | null;
  materials: Record<string, string> | null;
  extra: Record<string, unknown> | null;
  avatarAssetId: UUID | null;
  skeletonAssetId: UUID | null;
  /** Recursos compartidos necesarios (se descargan una sola vez). */
  dependencies: MediaDependency[];
  /** El manifiesto de la app sólo contiene recursos publicados. */
  published: boolean;
  codec: string | null;
  durationSeconds: number | null;
  sizeBytes: number | null;
  resolution: string | null;
  width: number | null;
  height: number | null;
  orientation: 'landscape' | 'portrait' | 'square' | null;
  hasAudio: boolean | null;
  sha256: string | null;
  version: number;
  availability: 'available' | 'missing' | 'corrupt' | 'disabled';
  reviewStatus: MediaReviewStatus;
  reviewNotes: string | null;
  source: string | null;
  sourceUrl: string | null;
  author: string | null;
  license: string | null;
  licenseInfo: MediaLicenseInfo;
  /** Texto de atribución que la app debe mostrar. */
  attribution: string | null;
  url: string;
  thumbnailUrl: string | null;
  updatedAt: IsoDateTime;
}
export interface MediaPack { id: string; name: string; description: string; quality: 'sd' | 'hd'; itemCount: number; totalBytes: number; sha256: string; updatedAt: IsoDateTime | null; itemIds: UUID[] }
export interface MediaManifest { manifestVersion: number; generatedAt: IsoDateTime; packs: MediaPack[]; items: MediaItem[]; removed: UUID[] }
export type MediaDownloadScope = 'routine' | 'day' | 'week' | 'warmups' | 'favorites' | 'exercises' | 'missing' | 'updated' | 'all';
export interface MediaDownloadPlanRequest {
  scope: MediaDownloadScope;
  routineDayId?: UUID | null;
  exerciseIds?: UUID[];
  quality?: MediaQuality;
  include?: { warmups?: boolean };
  /** Opcional: sólo estos tipos (más sus dependencias obligatorias). App sin visor 3D: ['rendered_video', 'thumbnail']. */
  assetTypes?: MediaAssetType[];
  have?: Array<{ id: UUID; sha256?: string | null; version?: number | null }>;
}
export interface MediaDownloadPlanItem { id: UUID; action: 'download' | 'update' | 'keep'; assetType: MediaAssetType; title: string; exerciseId: UUID | null; movementSlug: string | null; url: string; thumbnailUrl: string | null; sha256: string | null; sizeBytes: number | null; version: number; reason: string }
export interface MediaDownloadPlan { scope: MediaDownloadScope; items: MediaDownloadPlanItem[]; counts: { download: number; update: number; keep: number }; totalBytes: number; downloadBytes: number; surface: ServerSurface; lanPreferred: boolean; missingExerciseIds: UUID[]; /** Dependencias obligatorias aún no publicadas (no ofrecer la animación 3D). */ unavailableDependencies: UUID[] }
export interface MediaStatus { manifestVersion: number; available: number; missing: number; /** Importados y sin publicar. */ pendingReview: number; totalBytes: number; byKind: Record<string, number>; byType: Record<string, number>; coverage: { exercises: number; withVideo: number; withoutVideo: UUID[] } }
