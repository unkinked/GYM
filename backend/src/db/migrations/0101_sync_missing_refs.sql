-- Numerada desde 0101 para no chocar con migraciones aún sin subir de otro PC.
-- Un teléfono que venía de otro PC envía registros que apuntan a otros que este PC todavía no tiene
-- (p. ej. el día de rutina de un entrenamiento). El registro se guarda y la referencia se recuerda aquí
-- hasta que llegue el que falta; mientras tanto se devuelve intacta al sincronizar.
CREATE TABLE IF NOT EXISTS sync_missing_refs (
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  field TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  parent_table TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (entity, entity_id, field)
);
CREATE INDEX IF NOT EXISTS ix_sync_missing_refs_parent ON sync_missing_refs(parent_table, ref_id);
