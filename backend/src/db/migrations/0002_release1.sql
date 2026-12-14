-- Release 1 (API v1.1). Migración ADITIVA: sólo añade tablas y columnas con valores por defecto.
-- No modifica ni elimina datos existentes. Aplicar siempre después de una copia de seguridad.

-- ------------------------------------------------------------- Columnas nuevas
ALTER TABLE preferences ADD COLUMN warmup TEXT;
ALTER TABLE preferences ADD COLUMN progression TEXT;

ALTER TABLE workouts ADD COLUMN warmup_seconds INTEGER;
ALTER TABLE workouts ADD COLUMN cooldown_seconds INTEGER;
ALTER TABLE workouts ADD COLUMN discomfort INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workouts ADD COLUMN discomfort_notes TEXT;

ALTER TABLE workout_exercises ADD COLUMN discomfort INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workout_exercises ADD COLUMN machine_setting_id TEXT;

ALTER TABLE workout_sets ADD COLUMN warmup_kind TEXT;
ALTER TABLE workout_sets ADD COLUMN side TEXT;
ALTER TABLE workout_sets ADD COLUMN rest_seconds INTEGER;

ALTER TABLE bars ADD COLUMN kind TEXT;
ALTER TABLE bars ADD COLUMN weight_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bars ADD COLUMN notes TEXT;

ALTER TABLE weight_scales ADD COLUMN kind TEXT;
ALTER TABLE weight_scales ADD COLUMN notes TEXT;

ALTER TABLE rotation_plans ADD COLUMN locked_weeks TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS ix_workout_exercises_machine ON workout_exercises(machine_id);

-- ------------------------------------------------------------- Calentamiento y movilidad
CREATE TABLE mobility_movements (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  slug TEXT NOT NULL, name TEXT NOT NULL, movement_type TEXT NOT NULL,
  focus TEXT NOT NULL DEFAULT '[]', muscle_groups TEXT NOT NULL DEFAULT '[]', joints TEXT NOT NULL DEFAULT '[]',
  default_duration_seconds INTEGER NOT NULL DEFAULT 30, default_reps INTEGER, side TEXT NOT NULL DEFAULT 'bilateral',
  start_position TEXT, steps TEXT NOT NULL DEFAULT '[]', breathing TEXT, common_errors TEXT NOT NULL DEFAULT '[]',
  warnings TEXT NOT NULL DEFAULT '[]', equipment TEXT NOT NULL DEFAULT '[]', media_path TEXT,
  sources TEXT NOT NULL DEFAULT '[]', content_status TEXT NOT NULL DEFAULT 'pending', alternatives TEXT NOT NULL DEFAULT '[]',
  intensity TEXT NOT NULL DEFAULT 'low', is_custom INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_mobility_slug ON mobility_movements(slug);

CREATE TABLE warmup_plans (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  kind TEXT NOT NULL DEFAULT 'warmup', routine_day_id TEXT REFERENCES routine_days(id), weekday INTEGER,
  mode TEXT NOT NULL DEFAULT 'normal', target_seconds INTEGER NOT NULL DEFAULT 480, estimated_seconds INTEGER NOT NULL DEFAULT 0,
  focus TEXT NOT NULL DEFAULT '[]', joints TEXT NOT NULL DEFAULT '[]', steps TEXT NOT NULL DEFAULT '[]',
  day_type TEXT NOT NULL DEFAULT 'training', generator_version INTEGER NOT NULL DEFAULT 1, notes TEXT
);
CREATE INDEX ix_warmup_plans_day ON warmup_plans(routine_day_id);

CREATE TABLE warmup_sessions (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  kind TEXT NOT NULL DEFAULT 'warmup', plan_id TEXT REFERENCES warmup_plans(id), workout_id TEXT REFERENCES workouts(id),
  status TEXT NOT NULL DEFAULT 'in_progress', started_at TEXT NOT NULL, ended_at TEXT, paused_at TEXT,
  paused_seconds INTEGER NOT NULL DEFAULT 0, active_seconds INTEGER, current_step_index INTEGER NOT NULL DEFAULT 0,
  steps TEXT NOT NULL DEFAULT '[]', step_states TEXT NOT NULL DEFAULT '[]', notes TEXT
);
CREATE INDEX ix_warmup_sessions_workout ON warmup_sessions(workout_id);

-- ------------------------------------------------------------- Rotación 2.0
CREATE TABLE exercise_ratings (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), rating TEXT NOT NULL, workout_id TEXT REFERENCES workouts(id),
  rated_at TEXT NOT NULL, notes TEXT
);
CREATE INDEX ix_exercise_ratings_ex ON exercise_ratings(user_id, exercise_id, rated_at);

-- ------------------------------------------------------------- Mi gimnasio
CREATE TABLE machine_settings (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  machine_id TEXT NOT NULL REFERENCES machines(id), exercise_id TEXT REFERENCES exercises(id),
  seat_position TEXT, backrest_position TEXT, other TEXT NOT NULL DEFAULT '{}', is_default INTEGER NOT NULL DEFAULT 0, notes TEXT
);
CREATE INDEX ix_machine_settings_machine ON machine_settings(machine_id);

CREATE TABLE scale_captures (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  machine_id TEXT REFERENCES machines(id), weight_scale_id TEXT REFERENCES weight_scales(id),
  has_file INTEGER NOT NULL DEFAULT 0, file_name TEXT, status TEXT NOT NULL DEFAULT 'pending_review',
  proposed_unit TEXT, proposed_values TEXT NOT NULL DEFAULT '[]', ocr_status TEXT NOT NULL DEFAULT 'not_available', notes TEXT
);

-- ------------------------------------------------------------- Progresión
CREATE TABLE progression_decisions (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), routine_exercise_id TEXT REFERENCES routine_exercises(id),
  machine_id TEXT REFERENCES machines(id), outcome TEXT NOT NULL, decision TEXT NOT NULL,
  suggested_weight_value REAL, suggested_weight_unit TEXT, suggested_reps_target INTEGER,
  applied_workout_id TEXT REFERENCES workouts(id), decided_at TEXT NOT NULL, notes TEXT
);
CREATE INDEX ix_progression_decisions_ex ON progression_decisions(user_id, exercise_id, decided_at);
