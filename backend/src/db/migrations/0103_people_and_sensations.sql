-- Numerada desde 0101 para no chocar con migraciones aún sin subir de otro PC.
-- Varias personas en el mismo servidor. `scoped_ids` = 1: sus plantillas de fábrica llevan los mismos
-- identificadores que las del dueño y el servidor los distingue (ver modules/people.ts).
ALTER TABLE users ADD COLUMN name TEXT;
ALTER TABLE users ADD COLUMN scoped_ids INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pairing_codes ADD COLUMN user_id TEXT REFERENCES users(id);

CREATE TABLE IF NOT EXISTS sensation_reports (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  workout_id TEXT NOT NULL, workout_exercise_id TEXT NOT NULL, workout_set_id TEXT, exercise_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL, set_number INTEGER, quick_answer TEXT, zones TEXT NOT NULL DEFAULT '[]', machine_id TEXT,
  weight_value REAL, weight_unit TEXT, reps INTEGER, weight_entry_mode TEXT, rir REAL, notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_sensation_reports_workout ON sensation_reports(user_id, workout_id);

CREATE TABLE IF NOT EXISTS app_feedback (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  category TEXT NOT NULL, body TEXT NOT NULL, sent_at TEXT NOT NULL, app_version TEXT
);
