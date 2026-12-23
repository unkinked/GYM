import type { UUID, WeightUnit, ExerciseClassification, RoutineExercise } from './api';

export type MainTab = 'home' | 'routines' | 'train' | 'progress' | 'profile';

export type AccentPreset = 'lime' | 'blue' | 'orange' | 'violet' | 'coral';
export type ThemeMode = 'dark' | 'light';
export type WorkoutViewMode = 'focus' | 'list';
export type TechniqueDetailLevel = 'full' | 'summary' | 'on_demand';
export type WarmupPreset = 'quick' | 'normal' | 'complete' | 'custom' | 'skip';

export interface PreWorkoutDraft {
  title: string;
  routineDayId: UUID | null;
  routineExercises: RoutineExercise[];
  muscleSlugs: string[];
  estimatedMinutes: number | null;
  energy?: number | null;
  fatigue?: number | null;
  discomfort?: string | null;
  prepStartedAtMs?: number;
}

export type SubView =
  | { type: 'none' }
  | { type: 'routine-editor'; routineId: UUID; dayId?: UUID }
  | { type: 'exercise-library'; selectFor?: 'routine' | 'workout' | 'swap'; targetId?: string; initialExerciseId?: UUID; initialMuscleIds?: UUID[] }
  | { type: 'muscle-map'; initialMuscleSlug?: string; initialRegions?: string[] }
  | { type: 'pre-workout'; draft: PreWorkoutDraft }
  | { type: 'warmup'; draft: PreWorkoutDraft; preset: WarmupPreset; customMinutes?: number }
  | { type: 'cooldown'; workoutTitle: string; muscleSlugs: string[]; onFinishMeta: { energy: number | null; fatigue: number | null; difficulty: number | null; notes: string | null } }
  | { type: 'my-gym' }
  | { type: 'rotation' }
  | { type: 'hevy-import' }
  | { type: 'history' }
  | { type: 'workout-detail'; workoutId: UUID }
  | { type: 'workout-summary'; workoutId: UUID }
  | { type: 'sync-settings' }
  | { type: 'downloads-storage' }
  | { type: 'personalization' }
  | { type: 'body-log' };

export type SyncVisualState =
  | 'local_saved'
  | 'synced'
  | 'pending'
  | 'offline'
  | 'syncing'
  | 'error'
  | 'conflict';

export interface RestTimerState {
  active: boolean;
  minimized: boolean;
  paused: boolean;
  pausedRemainingMs: number | null;
  startedAtMs: number;
  targetEndMs: number;
  totalSeconds: number;
  exerciseName: string;
  nextHint?: string;
  /** Serie que lo inició: desmarcarla lo cancela. */
  setId?: string;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
}

export interface LocalMachinePhoto {
  id: UUID;
  machineId: UUID;
  dataUrl: string;
  createdAt: string;
  ocrStatus: 'not_processed' | 'ready_for_local_ocr';
  ocrNotes: string | null;
}

export interface LocalProgressPhoto {
  id: UUID;
  takenAt: string;
  pose: 'frente' | 'perfil' | 'espalda' | 'otro';
  dataUrl: string;
  notes: string | null;
  weightKgSnapshot: number | null;
}

export interface LocalExerciseNote {
  id: UUID;
  exerciseId: UUID;
  personalNote: string;
  machineSetup: string;
  updatedAt: string;
}

export interface LocalGymAccessory {
  id: UUID;
  gymId: UUID | null;
  name: string;
  category: 'agarre' | 'cinturon' | 'straps' | 'banda' | 'banco' | 'otro';
  notes: string | null;
  updatedAt: string;
}

export interface LocalDumbbellRack {
  id: UUID;
  gymId: UUID | null;
  unit: WeightUnit;
  values: number[];
  updatedAt: string;
}

export interface SyncOutboxItem {
  opId: UUID;
  entity: string;
  entityId: UUID;
  op: 'upsert' | 'delete';
  baseVersion: number | null;
  data?: Record<string, unknown>;
  clientUpdatedAt: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

export interface SyncConflictItem {
  id: UUID;
  entity: string;
  entityId: UUID;
  clientData: Record<string, unknown>;
  serverData: Record<string, unknown>;
  createdAt: string;
}

export interface AppSettingsLocal {
  serverUrl: string;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  autoStartRestTimer: boolean;
  keepScreenAwake: boolean;
  defaultBarWeightKg: number;
  // Release 1.0 personalización
  accentColor: AccentPreset;
  theme: ThemeMode;
  showDualUnits: boolean;
  workoutViewMode: WorkoutViewMode;
  defaultWarmupPreset: WarmupPreset;
  cooldownEnabled: boolean;
  defaultTechniqueLevel: TechniqueDetailLevel;
  exerciseTechniqueLevels: Record<string, TechniqueDetailLevel>;
  reducedMotion: boolean;
}

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface ExerciseWithMeta {
  id: UUID;
  name: string;
  primaryMuscleName: string;
  equipmentName: string;
  classification: ExerciseClassification;
}
