import Dexie, { type Table } from 'dexie';
import type {
  Bar,
  BodyMeasurement,
  Equipment,
  Exercise,
  ExerciseMuscle,
  ExercisePreference,
  ExerciseRating,
  ExerciseSubstitution,
  ExerciseVariant,
  Gym,
  Machine,
  MachineSetting,
  MobilityMovement,
  Muscle,
  PersonalRecord,
  Plate,
  Preferences,
  Profile,
  ProgressionDecision,
  RecoveryLog,
  RotationPlan,
  Routine,
  RoutineDay,
  RoutineExercise,
  AppFeedback,
  ScaleCapture,
  SensationReport,
  TrainingPhase,
  WarmupPlan,
  WarmupSession,
  WeightScale,
  Workout,
  WorkoutExercise,
  WorkoutSet,
} from '@/types/api';
import type {
  LocalDumbbellRack,
  LocalExerciseNote,
  LocalGymAccessory,
  LocalMachinePhoto,
  LocalProgressPhoto,
  SyncConflictItem,
  SyncOutboxItem,
} from '@/types/app';

export class TrueGymDatabase extends Dexie {
  profiles!: Table<Profile, string>;
  preferences!: Table<Preferences, string>;
  bodyMeasurements!: Table<BodyMeasurement, string>;
  trainingPhases!: Table<TrainingPhase, string>;
  recoveryLogs!: Table<RecoveryLog, string>;

  muscles!: Table<Muscle, string>;
  equipment!: Table<Equipment, string>;
  exercises!: Table<Exercise, string>;
  exerciseMuscles!: Table<ExerciseMuscle, string>;
  exerciseVariants!: Table<ExerciseVariant, string>;
  exerciseSubstitutions!: Table<ExerciseSubstitution, string>;
  exercisePreferences!: Table<ExercisePreference, string>;

  gyms!: Table<Gym, string>;
  machines!: Table<Machine, string>;
  weightScales!: Table<WeightScale, string>;
  bars!: Table<Bar, string>;
  plates!: Table<Plate, string>;

  routines!: Table<Routine, string>;
  routineDays!: Table<RoutineDay, string>;
  routineExercises!: Table<RoutineExercise, string>;

  workouts!: Table<Workout, string>;
  workoutExercises!: Table<WorkoutExercise, string>;
  workoutSets!: Table<WorkoutSet, string>;
  personalRecords!: Table<PersonalRecord, string>;
  rotationPlans!: Table<RotationPlan, string>;

  // Release 1 (contrato v1.1 aditivo)
  mobilityMovements!: Table<MobilityMovement, string>;
  warmupPlans!: Table<WarmupPlan, string>;
  warmupSessions!: Table<WarmupSession, string>;
  exerciseRatings!: Table<ExerciseRating, string>;
  machineSettings!: Table<MachineSetting, string>;
  scaleCaptures!: Table<ScaleCapture, string>;
  progressionDecisions!: Table<ProgressionDecision, string>;
  sensationReports!: Table<SensationReport, string>;
  appFeedback!: Table<AppFeedback, string>;

  // Tablas locales auxiliares
  syncOutbox!: Table<SyncOutboxItem, string>;
  syncConflicts!: Table<SyncConflictItem, string>;
  localPhotos!: Table<LocalProgressPhoto, string>;
  localMachinePhotos!: Table<LocalMachinePhoto, string>;
  localExerciseNotes!: Table<LocalExerciseNote, string>;
  localGymAccessories!: Table<LocalGymAccessory, string>;
  localDumbbellRacks!: Table<LocalDumbbellRack, string>;

  constructor() {
    super('TrueGymOfflineDB');

    this.version(1).stores({
      profiles: 'id, updatedAt',
      preferences: 'id, updatedAt',
      bodyMeasurements: 'id, measuredAt, deletedAt',
      trainingPhases: 'id, startDate, endDate, deletedAt',
      recoveryLogs: 'id, date, deletedAt',

      muscles: 'id, slug',
      equipment: 'id, slug',
      exercises: 'id, name, primaryMuscleId, equipmentId, isCustom, deletedAt',
      exerciseMuscles: 'id, exerciseId, muscleId',
      exerciseVariants: 'id, exerciseId, variantExerciseId',
      exerciseSubstitutions: 'id, exerciseId, substituteId',
      exercisePreferences: 'id, exerciseId, classification',

      gyms: 'id, isDefault, deletedAt',
      machines: 'id, gymId, exerciseId, weightScaleId, deletedAt',
      weightScales: 'id, name, deletedAt',
      bars: 'id, gymId, deletedAt',
      plates: 'id, gymId, deletedAt',

      routines: 'id, templateKey, archivedAt, deletedAt',
      routineDays: 'id, routineId, weekday, position, deletedAt',
      routineExercises: 'id, routineDayId, exerciseId, position, deletedAt',

      workouts: 'id, routineDayId, status, startedAt, deletedAt',
      workoutExercises: 'id, workoutId, exerciseId, position, deletedAt',
      workoutSets: 'id, workoutExerciseId, position, completed, deletedAt',
      personalRecords: 'id, exerciseId, recordType, achievedAt, deletedAt',
      rotationPlans: 'id, routineId, status, cycleStart, deletedAt',

      syncOutbox: 'opId, entity, entityId, createdAt',
      syncConflicts: 'id, entity, entityId, createdAt',
      localPhotos: 'id, takenAt, pose',
      localMachinePhotos: 'id, machineId, createdAt',
      localExerciseNotes: 'id, exerciseId',
      localGymAccessories: 'id, gymId, category',
      localDumbbellRacks: 'id, gymId',
    });

    // Versión 2: tablas aditivas de Release 1 (sin pérdida de datos de versión 1)
    this.version(2).stores({
      mobilityMovements: 'id, slug, movementType, deletedAt',
      warmupPlans: 'id, routineDayId, kind, deletedAt',
      warmupSessions: 'id, kind, workoutId, status, startedAt, deletedAt',
      exerciseRatings: 'id, exerciseId, ratedAt, deletedAt',
      machineSettings: 'id, machineId, exerciseId, deletedAt',
      scaleCaptures: 'id, machineId, weightScaleId, status, deletedAt',
      progressionDecisions: 'id, exerciseId, decidedAt, deletedAt',
    });

    // Versión 3 (RC6.5): músculos sentidos y sugerencias
    this.version(3).stores({
      sensationReports: 'id, workoutId, workoutExerciseId, exerciseId, recordedAt, deletedAt',
      appFeedback: 'id, sentAt, deletedAt',
    });
  }
}

export const db = new TrueGymDatabase();
