-- RC3 (revisión «avatar 3D»): la biblioteca multimedia pasa a admitir el avatar anatómico propio de TRUE Gym:
-- avatar base compartido, esqueleto, animaciones por ejercicio, equipamiento reutilizable, texturas/materiales,
-- vídeos prerenderizados (MP4/WebM) y miniaturas. Los archivos siguen fuera de SQLite.
-- Reconstruye media_assets (vacía en la base real al aplicar esta migración) para ampliar sus restricciones.

CREATE TABLE media_assets_new (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  asset_type TEXT NOT NULL DEFAULT 'rendered_video' CHECK (asset_type IN (
    'rendered_video',   -- MP4 H.264 / WebM renderizado desde Blender
    'animation',        -- GLB/glTF con la animación esquelética de un ejercicio (sin malla del avatar)
    'avatar',           -- malla + materiales del avatar base (GLB), compartido
    'skeleton',         -- esqueleto/rig base (GLB), compartido
    'equipment',        -- banco, barra, mancuerna, discos, máquinas (GLB), reutilizable
    'texture',          -- texturas (WebP/PNG/KTX2)
    'material',         -- definición de materiales musculares (JSON)
    'thumbnail'         -- miniatura WebP/JPEG independiente
  )),
  origin TEXT NOT NULL DEFAULT 'avatar_3d' CHECK (origin IN ('avatar_3d', 'third_party')),
  kind TEXT NOT NULL CHECK (kind IN ('exercise', 'warmup', 'cooldown', 'shared')),
  exercise_id TEXT REFERENCES exercises(id),
  movement_slug TEXT,
  title TEXT NOT NULL,
  description TEXT,
  variant TEXT,
  angle TEXT,                                    -- front | side | back | three_quarter | top | orbit
  quality TEXT NOT NULL DEFAULT 'sd' CHECK (quality IN ('sd', 'hd', 'lod0', 'lod1', 'lod2')),
  format TEXT,                                   -- mp4 | webm | glb | gltf | webp | png | jpg | ktx2 | json
  content_type TEXT NOT NULL,
  codec TEXT,
  rel_path TEXT NOT NULL UNIQUE,
  thumb_rel_path TEXT,
  duration_seconds REAL,
  frame_rate REAL,
  repetitions INTEGER,
  loopable INTEGER,
  size_bytes INTEGER,
  width INTEGER,
  height INTEGER,
  orientation TEXT,
  has_audio INTEGER,
  avatar_asset_id TEXT,                          -- avatar con el que se renderizó/anima
  skeleton_asset_id TEXT,                        -- esqueleto que usa la animación
  muscles TEXT,                                  -- JSON {primary:[slug], secondary:[slug]}
  equipment TEXT,                                -- JSON [equipmentKey]
  materials TEXT,                                -- JSON {primary:'#c4ff3a', secondary:'#2f6b1f', body:'#3a3d40'}
  extra TEXT,                                    -- JSON libre (bones, clips, cámara…)
  sha256 TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  manifest_version INTEGER NOT NULL DEFAULT 0,
  source_name TEXT,
  source_url TEXT,
  author TEXT,
  license_id TEXT REFERENCES media_licenses(id),
  attribution TEXT,
  availability TEXT NOT NULL DEFAULT 'missing' CHECK (availability IN ('available', 'missing', 'corrupt', 'disabled')),
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'technical_ok', 'visual_reviewed', 'rejected')),
  review_notes TEXT,
  published INTEGER NOT NULL DEFAULT 0,          -- sólo lo publicado aparece en el manifiesto de la app
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
INSERT INTO media_assets_new (id, source_key, asset_type, origin, kind, exercise_id, movement_slug, title, description, variant, angle, quality, content_type, codec,
  rel_path, thumb_rel_path, duration_seconds, size_bytes, width, height, orientation, has_audio, sha256, version, manifest_version, source_name, source_url, author,
  license_id, attribution, availability, review_status, review_notes, published, created_at, updated_at, deleted_at)
SELECT id, source_key, 'rendered_video', 'third_party', kind, exercise_id, movement_slug, title, description, variant, angle, quality, content_type, codec,
  rel_path, thumb_rel_path, duration_seconds, size_bytes, width, height, orientation, has_audio, sha256, version, manifest_version, source_name, source_url, author,
  license_id, attribution, availability, review_status, review_notes, 0, created_at, updated_at, deleted_at
FROM media_assets;
DROP TABLE media_assets;
ALTER TABLE media_assets_new RENAME TO media_assets;
CREATE INDEX ix_media_assets_exercise ON media_assets(exercise_id);
CREATE INDEX ix_media_assets_movement ON media_assets(movement_slug);
CREATE INDEX ix_media_assets_type ON media_assets(asset_type);

-- Enlaces recurso ↔ ejercicio/movimiento (una animación o un render puede servir a varios ejercicios/variantes)
CREATE TABLE exercise_media (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES media_assets(id),
  exercise_id TEXT REFERENCES exercises(id),
  movement_slug TEXT,
  role TEXT NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'also_shows')),
  segment_start_seconds REAL,
  segment_end_seconds REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (asset_id, exercise_id, movement_slug)
);
CREATE INDEX ix_exercise_media_exercise ON exercise_media(exercise_id);
CREATE INDEX ix_exercise_media_movement ON exercise_media(movement_slug);

-- Dependencias: una animación necesita el esqueleto y el avatar; un render procede de una animación.
-- La app descarga cada dependencia compartida UNA sola vez (mismo id + sha256).
CREATE TABLE media_dependencies (
  asset_id TEXT NOT NULL REFERENCES media_assets(id),
  depends_on_id TEXT NOT NULL REFERENCES media_assets(id),
  role TEXT NOT NULL CHECK (role IN ('avatar', 'skeleton', 'equipment', 'texture', 'material', 'rendered_from')),
  required INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (asset_id, depends_on_id)
);
CREATE INDEX ix_media_dependencies_dep ON media_dependencies(depends_on_id);
