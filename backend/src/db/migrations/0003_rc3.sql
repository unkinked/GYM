-- RC3: biblioteca multimedia, vinculación con QR y estado del servidor.
-- Aditiva: no modifica ni elimina datos existentes.

ALTER TABLE pairing_codes ADD COLUMN id TEXT;
ALTER TABLE pairing_codes ADD COLUMN method TEXT;              -- 'qr' | 'manual' | 'cli'
ALTER TABLE pairing_codes ADD COLUMN used_by_device_id TEXT;
CREATE TABLE pairing_failures (at TEXT NOT NULL);

ALTER TABLE devices ADD COLUMN paired_via TEXT;
ALTER TABLE devices ADD COLUMN last_pull_at TEXT;
ALTER TABLE devices ADD COLUMN last_push_summary TEXT;   -- JSON {applied,duplicate,conflict,rejected}
ALTER TABLE devices ADD COLUMN media_wanted TEXT;        -- JSON [assetId] del último plan de descarga

CREATE TABLE media_licenses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                     -- p. ej. 'CC-BY-3.0', 'PD-USGov'
  name TEXT NOT NULL,
  url TEXT,
  attribution_required INTEGER NOT NULL DEFAULT 1,
  share_alike INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,               -- clave estable del origen (id = stableUuid('media:'+source_key))
  kind TEXT NOT NULL CHECK (kind IN ('exercise', 'warmup', 'cooldown')),
  exercise_id TEXT REFERENCES exercises(id),
  movement_slug TEXT,
  title TEXT NOT NULL,
  description TEXT,
  variant TEXT,                                  -- 'demo' | 'errores' | 'explicacion' | 'maquina' …
  angle TEXT,
  quality TEXT NOT NULL DEFAULT 'sd' CHECK (quality IN ('sd', 'hd')),
  content_type TEXT NOT NULL,
  codec TEXT,
  rel_path TEXT NOT NULL UNIQUE,                 -- relativo a MEDIA_DIR; nunca absoluto
  thumb_rel_path TEXT,
  duration_seconds REAL,
  size_bytes INTEGER,
  width INTEGER,
  height INTEGER,
  orientation TEXT,
  has_audio INTEGER,
  sha256 TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  manifest_version INTEGER NOT NULL DEFAULT 0,   -- versión del manifiesto en la que cambió por última vez
  source_name TEXT,
  source_url TEXT,
  author TEXT,
  license_id TEXT REFERENCES media_licenses(id),
  attribution TEXT,
  availability TEXT NOT NULL DEFAULT 'missing' CHECK (availability IN ('available', 'missing', 'corrupt', 'disabled')),
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'technical_ok', 'visual_reviewed', 'rejected')),
  review_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX ix_media_assets_exercise ON media_assets(exercise_id);
CREATE INDEX ix_media_assets_movement ON media_assets(movement_slug);

CREATE TABLE media_versions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES media_assets(id),
  version INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (asset_id, version)
);

CREATE TABLE media_downloads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES media_assets(id),
  version INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  UNIQUE (device_id, asset_id, version)
);

CREATE TABLE media_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO media_meta (key, value) VALUES ('manifestVersion', '0');
