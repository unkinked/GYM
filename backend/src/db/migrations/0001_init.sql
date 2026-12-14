-- TRUE Gym — esquema inicial (v1)
-- Convenciones: ids UUID TEXT; timestamps ISO-8601 UTC TEXT; booleanos INTEGER 0/1; JSON en TEXT.
-- Toda tabla sincronizable tiene: id, user_id, version, created_at, updated_at, deleted_at (eliminación lógica).
-- user_id NULL = registro global del catálogo (visible para todos los usuarios).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  password_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'android',
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  last_pull_seq INTEGER NOT NULL DEFAULT 0,
  last_push_at TEXT,
  revoked_at TEXT
);

CREATE TABLE pairing_codes (
  code_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE refresh_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL REFERENCES devices(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_by TEXT,
  created_at TEXT NOT NULL
);

-- ------------------------------------------------------------- Perfil
CREATE TABLE profiles (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  name TEXT, birth_date TEXT, sex TEXT, height_cm REAL, goal TEXT, target_weight_kg REAL, target_date TEXT,
  experience TEXT, weekly_frequency INTEGER, onboarding_completed INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_profiles_user ON profiles(user_id) WHERE deleted_at IS NULL;

CREATE TABLE preferences (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  weight_unit TEXT NOT NULL DEFAULT 'kg', distance_unit TEXT NOT NULL DEFAULT 'm', length_unit TEXT NOT NULL DEFAULT 'cm',
  timezone TEXT NOT NULL DEFAULT 'America/Bogota', locale TEXT NOT NULL DEFAULT 'es-CO',
  rest_normal_seconds INTEGER NOT NULL DEFAULT 90, rest_heavy_seconds INTEGER NOT NULL DEFAULT 180,
  rest_warmup_seconds INTEGER NOT NULL DEFAULT 60,
  notifications TEXT NOT NULL DEFAULT '{"restTimer":true,"workoutReminder":false,"reminderTime":null}',
  rotation TEXT NOT NULL DEFAULT '{"stablePercent":70,"cycleWeeks":4}'
);
CREATE UNIQUE INDEX ux_preferences_user ON preferences(user_id) WHERE deleted_at IS NULL;

CREATE TABLE body_measurements (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  measured_at TEXT NOT NULL, weight_kg REAL, body_fat_percent REAL, waist_cm REAL, neck_cm REAL, chest_cm REAL,
  shoulders_cm REAL, arm_left_cm REAL, arm_right_cm REAL, forearm_left_cm REAL, forearm_right_cm REAL,
  abdomen_cm REAL, hips_cm REAL, thigh_left_cm REAL, thigh_right_cm REAL, calf_left_cm REAL, calf_right_cm REAL,
  source TEXT NOT NULL DEFAULT 'user', import_id TEXT, notes TEXT
);
CREATE INDEX ix_body_measurements_user_date ON body_measurements(user_id, measured_at);

CREATE TABLE training_phases (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  type TEXT NOT NULL, name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT, target_weight_kg REAL, notes TEXT
);

CREATE TABLE recovery_logs (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  date TEXT NOT NULL, sleep_hours REAL, sleep_quality INTEGER, energy INTEGER, fatigue INTEGER, stress INTEGER,
  discomfort TEXT, discomfort_areas TEXT NOT NULL DEFAULT '[]', notes TEXT
);

CREATE TABLE progress_photos (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  taken_at TEXT NOT NULL, pose TEXT, file_name TEXT, has_file INTEGER NOT NULL DEFAULT 0, notes TEXT
);

CREATE TABLE notes (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  entity TEXT, entity_id TEXT, body TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_notes_entity ON notes(entity, entity_id);

-- ------------------------------------------------------------- Catálogo
CREATE TABLE muscles (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, region TEXT NOT NULL
);

CREATE TABLE equipment (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL
);

CREATE TABLE exercises (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', search_text TEXT, illustration_url TEXT,
  primary_muscle_id TEXT REFERENCES muscles(id), equipment_id TEXT REFERENCES equipment(id),
  load_type TEXT NOT NULL DEFAULT 'external', laterality TEXT NOT NULL DEFAULT 'bilateral',
  weight_entry_mode TEXT NOT NULL DEFAULT 'total', tracking_mode TEXT NOT NULL DEFAULT 'weight_reps',
  movement_pattern TEXT,
  instructions TEXT NOT NULL DEFAULT '{"preparation":[],"execution":[],"breathing":[],"commonMistakes":[],"safety":[]}',
  content_status TEXT NOT NULL DEFAULT 'pending', source TEXT NOT NULL DEFAULT 'user', external_id TEXT,
  is_custom INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ix_exercises_search ON exercises(search_text);
CREATE UNIQUE INDEX ux_exercises_external ON exercises(source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE exercise_muscles (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), muscle_id TEXT NOT NULL REFERENCES muscles(id),
  role TEXT NOT NULL CHECK (role IN ('primary','secondary'))
);
CREATE INDEX ix_exercise_muscles_ex ON exercise_muscles(exercise_id);

CREATE TABLE exercise_variants (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), variant_exercise_id TEXT NOT NULL REFERENCES exercises(id), label TEXT
);

CREATE TABLE exercise_substitutions (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), substitute_id TEXT NOT NULL REFERENCES exercises(id),
  compatibility TEXT NOT NULL DEFAULT 'similar', notes TEXT
);
CREATE INDEX ix_exercise_subs_ex ON exercise_substitutions(exercise_id);

CREATE TABLE exercise_preferences (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), classification TEXT NOT NULL, reason TEXT
);
CREATE UNIQUE INDEX ux_exercise_pref ON exercise_preferences(user_id, exercise_id) WHERE deleted_at IS NULL;

-- ------------------------------------------------------------- Gimnasios y pesos
CREATE TABLE gyms (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  name TEXT NOT NULL, notes TEXT, is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE weight_scales (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  name TEXT NOT NULL, unit TEXT NOT NULL, "values" TEXT NOT NULL DEFAULT '[]',
  secondary_unit TEXT, secondary_values TEXT
);

CREATE TABLE machines (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  gym_id TEXT REFERENCES gyms(id), name TEXT NOT NULL, exercise_id TEXT REFERENCES exercises(id),
  equipment_id TEXT REFERENCES equipment(id), kind TEXT NOT NULL DEFAULT 'weight_stack',
  weight_scale_id TEXT REFERENCES weight_scales(id), starting_resistance_kg REAL,
  resistance_verified INTEGER NOT NULL DEFAULT 0, notes TEXT
);

CREATE TABLE bars (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  gym_id TEXT REFERENCES gyms(id), name TEXT NOT NULL, weight_value REAL NOT NULL, weight_unit TEXT NOT NULL
);

CREATE TABLE plates (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  gym_id TEXT REFERENCES gyms(id), weight_value REAL NOT NULL, weight_unit TEXT NOT NULL, pairs INTEGER NOT NULL DEFAULT 1
);

-- ------------------------------------------------------------- Rutinas
CREATE TABLE routines (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  name TEXT NOT NULL, description TEXT, is_template INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'user',
  template_key TEXT, settings TEXT NOT NULL DEFAULT '{}', archived_at TEXT
);

CREATE TABLE routine_days (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  routine_id TEXT NOT NULL REFERENCES routines(id), weekday INTEGER, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
  intensity TEXT NOT NULL DEFAULT 'normal', notes TEXT
);
CREATE INDEX ix_routine_days_routine ON routine_days(routine_id);

CREATE TABLE routine_exercises (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  routine_day_id TEXT NOT NULL REFERENCES routine_days(id), exercise_id TEXT REFERENCES exercises(id),
  position INTEGER NOT NULL DEFAULT 0, section TEXT, superset_group TEXT,
  sets_min INTEGER, sets_max INTEGER, reps_min INTEGER, reps_max INTEGER,
  duration_min_seconds INTEGER, duration_max_seconds INTEGER, rest_seconds INTEGER, rir_target REAL,
  to_failure INTEGER NOT NULL DEFAULT 0, alternatives TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1, inactive_reason TEXT, original_text TEXT, notes TEXT
);
CREATE INDEX ix_routine_exercises_day ON routine_exercises(routine_day_id);

-- ------------------------------------------------------------- Entrenamientos
CREATE TABLE workouts (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  routine_day_id TEXT REFERENCES routine_days(id), title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'in_progress',
  started_at TEXT NOT NULL, ended_at TEXT, paused_seconds INTEGER NOT NULL DEFAULT 0, paused_at TEXT,
  energy INTEGER, fatigue INTEGER, difficulty INTEGER, notes TEXT,
  source TEXT NOT NULL DEFAULT 'user', import_id TEXT, summary TEXT
);
CREATE INDEX ix_workouts_user_started ON workouts(user_id, started_at);

CREATE TABLE workout_exercises (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  workout_id TEXT NOT NULL REFERENCES workouts(id), exercise_id TEXT NOT NULL REFERENCES exercises(id),
  routine_exercise_id TEXT, position INTEGER NOT NULL DEFAULT 0, superset_group TEXT,
  machine_id TEXT REFERENCES machines(id), notes TEXT
);
CREATE INDEX ix_workout_exercises_workout ON workout_exercises(workout_id);
CREATE INDEX ix_workout_exercises_exercise ON workout_exercises(exercise_id);

CREATE TABLE workout_sets (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id), position INTEGER NOT NULL DEFAULT 0,
  set_type TEXT NOT NULL DEFAULT 'normal',
  weight_value REAL, weight_unit TEXT, weight_kg REAL, weight_entry_mode TEXT NOT NULL DEFAULT 'total',
  load_type TEXT NOT NULL DEFAULT 'external', machine_level REAL, bodyweight_kg REAL, assist_kg REAL, added_kg REAL,
  effective_load_kg REAL, reps INTEGER, duration_seconds REAL, distance_meters REAL, rir REAL, rpe REAL,
  completed INTEGER NOT NULL DEFAULT 1, verification_status TEXT NOT NULL DEFAULT 'verified',
  source TEXT NOT NULL DEFAULT 'user', notes TEXT
);
CREATE INDEX ix_workout_sets_we ON workout_sets(workout_exercise_id);

CREATE TABLE personal_records (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), record_type TEXT NOT NULL, value REAL NOT NULL,
  workout_set_id TEXT NOT NULL, achieved_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_pr ON personal_records(user_id, exercise_id, record_type) WHERE deleted_at IS NULL;

-- ------------------------------------------------------------- Rotación
CREATE TABLE rotation_plans (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  routine_id TEXT NOT NULL REFERENCES routines(id), cycle_start TEXT NOT NULL, weeks INTEGER NOT NULL,
  seed TEXT NOT NULL, variant INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'proposed',
  config TEXT NOT NULL DEFAULT '{}', plan TEXT NOT NULL DEFAULT '{}'
);

-- ------------------------------------------------------------- Importaciones
CREATE TABLE imports (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  source TEXT NOT NULL, file_name TEXT, file_hash TEXT NOT NULL, status TEXT NOT NULL,
  stats TEXT NOT NULL DEFAULT '{}', issues TEXT NOT NULL DEFAULT '[]', mapping TEXT NOT NULL DEFAULT '{}',
  payload TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, committed_at TEXT, undone_at TEXT
);
CREATE INDEX ix_imports_hash ON imports(user_id, file_hash);

-- ------------------------------------------------------------- Sincronización e historial
-- change_log: historial de modificaciones Y fuente del pull incremental (seq = cursor).
CREATE TABLE change_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  version INTEGER NOT NULL,
  device_id TEXT,
  origin TEXT NOT NULL DEFAULT 'api',
  before_data TEXT,
  changed_at TEXT NOT NULL
);
CREATE INDEX ix_change_log_user_seq ON change_log(user_id, seq);
CREATE INDEX ix_change_log_entity ON change_log(entity, entity_id);

CREATE TABLE sync_operations (
  op_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  result TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE sync_conflicts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  base_version INTEGER,
  server_version INTEGER NOT NULL,
  client_data TEXT NOT NULL,
  server_data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
