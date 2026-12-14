import type { Resource, SyncBase } from '@/types/api';
import { nativeSqlite } from '@/persistence/sqliteAdapter';
import { syncEngine } from '@/services/syncEngine';
import { generateUUID, nowIso } from '@/utils/uuid';

interface DexieLikeTable<T extends SyncBase> {
  get(id: string): Promise<T | undefined>;
  put(item: T): Promise<string>;
}

/**
 * Escritura offline-first estándar:
 * 1. Actualiza IndexedDB (Dexie) inmediatamente.
 * 2. Replica en SQLite nativo cuando corre en Android.
 * 3. Encola operación idempotente en SyncOutbox para sincronizar con el PC.
 */
export async function upsertSynced<T extends SyncBase>(
  table: DexieLikeTable<T>,
  tableName: string,
  resource: Resource,
  input: Omit<T, keyof SyncBase> & Partial<SyncBase>,
): Promise<T> {
  const ts = nowIso();
  const id = input.id ?? generateUUID();
  const existing = await table.get(id);
  const baseVersion = existing ? existing.version : null;

  const record = {
    ...existing,
    ...input,
    id,
    version: existing ? existing.version + 1 : 1,
    createdAt: existing?.createdAt ?? input.createdAt ?? ts,
    updatedAt: ts,
    deletedAt: input.deletedAt ?? null,
  } as T;

  await table.put(record);
  await nativeSqlite.put(tableName, id, record, ts);
  await syncEngine.enqueue(
    resource,
    id,
    'upsert',
    baseVersion,
    record as unknown as Record<string, unknown>,
  );

  return record;
}

export async function softDeleteSynced<T extends SyncBase>(
  table: DexieLikeTable<T>,
  tableName: string,
  resource: Resource,
  id: string,
): Promise<T | null> {
  const existing = await table.get(id);
  if (!existing) return null;
  const ts = nowIso();
  const updated: T = {
    ...existing,
    version: existing.version + 1,
    updatedAt: ts,
    deletedAt: ts,
  };
  await table.put(updated);
  await nativeSqlite.put(tableName, id, updated, ts);
  await syncEngine.enqueue(resource, id, 'delete', existing.version, {
    deletedAt: ts,
  });
  return updated;
}
