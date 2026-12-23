-- Numerada desde 0101 para no chocar con migraciones aún sin subir de otro PC.
-- Cambios de tipos que este servidor aún no conoce (app más nueva que el servidor). Se guardan completos,
-- sin interpretar, para no bloquear la cola del teléfono ni perderlos.
CREATE TABLE IF NOT EXISTS sync_parked_operations (
  op_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  base_version INTEGER,
  data TEXT NOT NULL,
  client_updated_at TEXT,
  received_at TEXT NOT NULL
);
