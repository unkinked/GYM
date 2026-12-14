import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowIso } from '../lib/util.js';

export type DB = DatabaseSync;
export type Row = Record<string, unknown>;

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = NORMAL;');
  return db;
}

/** Aplica migraciones SQL versionadas (NNNN_nombre.sql) en orden, cada una en una transacción. */
export function migrate(db: DB): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Row[]).map((r) => Number(r.version)),
  );
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  let current = applied.size ? Math.max(...applied) : 0;
  for (const file of files) {
    const version = Number(file.slice(0, 4));
    if (applied.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    transaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(version, file, nowIso());
    });
    current = version;
  }
  return current;
}

/** Migraciones aún no aplicadas (nombres de archivo). */
export function pendingMigrations(db: DB): string[] {
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  const applied = new Set(hasTable ? (db.prepare('SELECT version FROM schema_migrations').all() as Row[]).map((r) => Number(r.version)) : []);
  return readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f) && !applied.has(Number(f.slice(0, 4)))).sort();
}

export function schemaVersion(db: DB): number {
  const r = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as Row | undefined;
  return Number(r?.v ?? 0);
}

let depth = 0;
/** Transacción reentrante (SAVEPOINT anidados). */
export function transaction<T>(db: DB, fn: () => T): T {
  const sp = `sp_${depth}`;
  if (depth === 0) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${sp}`);
  depth++;
  try {
    const result = fn();
    depth--;
    if (depth === 0) db.exec('COMMIT');
    else db.exec(`RELEASE ${sp}`);
    return result;
  } catch (err) {
    depth--;
    if (depth === 0) db.exec('ROLLBACK');
    else db.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw err;
  }
}

export const all = (db: DB, sql: string, ...params: unknown[]): Row[] =>
  db.prepare(sql).all(...(params as never[])) as Row[];
export const get = (db: DB, sql: string, ...params: unknown[]): Row | undefined =>
  db.prepare(sql).get(...(params as never[])) as Row | undefined;
export const run = (db: DB, sql: string, ...params: unknown[]) => db.prepare(sql).run(...(params as never[]));
