import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';

const DB_NAME = 'true_gym_native';

/**
 * Adaptador SQLite nativo para Android mediante @capacitor-community/sqlite.
 * En Android garantiza persistencia durable en SQLite fuera del caché del WebView.
 * En vista previa web/tests opera en modo no-op delegando en Dexie (IndexedDB).
 */
class NativeSQLiteBridge {
  private sqlite: SQLiteConnection | null = null;
  private conn: SQLiteDBConnection | null = null;
  private ready = false;
  private lastError: string | null = null;

  async init(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) {
      return false;
    }
    if (this.ready && this.conn) return true;

    try {
      this.sqlite = new SQLiteConnection(CapacitorSQLite);
      const ret = await this.sqlite.checkConnectionsConsistency();
      const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result;
      if (ret.result && isConn) {
        this.conn = await this.sqlite.retrieveConnection(DB_NAME, false);
      } else {
        this.conn = await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
      }
      await this.conn.open();
      await this.conn.execute(`
        CREATE TABLE IF NOT EXISTS tg_records (
          table_name TEXT NOT NULL,
          id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (table_name, id)
        );
        CREATE INDEX IF NOT EXISTS idx_tg_records_table ON tg_records(table_name);
      `);
      this.ready = true;
      this.lastError = null;
      return true;
    } catch (err) {
      this.ready = false;
      this.lastError = err instanceof Error ? err.message : 'Error al abrir SQLite nativo';
      console.warn('[TRUE Gym SQLite] Fallback a IndexedDB:', this.lastError);
      return false;
    }
  }

  async put(tableName: string, id: string, record: unknown, updatedAt: string): Promise<void> {
    if (!this.ready || !this.conn) return;
    try {
      await this.conn.run(
        `INSERT OR REPLACE INTO tg_records (table_name, id, payload, updated_at) VALUES (?, ?, ?, ?)`,
        [tableName, id, JSON.stringify(record), updatedAt],
      );
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Error escribiendo en SQLite nativo';
      console.warn('[TRUE Gym SQLite] Error en escritura:', this.lastError);
    }
  }

  async remove(tableName: string, id: string): Promise<void> {
    if (!this.ready || !this.conn) return;
    try {
      await this.conn.run(`DELETE FROM tg_records WHERE table_name = ? AND id = ?`, [tableName, id]);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Error eliminando en SQLite nativo';
      console.warn('[TRUE Gym SQLite] Error al eliminar:', this.lastError);
    }
  }

  async getAll<T>(tableName: string): Promise<T[]> {
    if (!this.ready || !this.conn) return [];
    try {
      const res = await this.conn.query(`SELECT payload FROM tg_records WHERE table_name = ?`, [
        tableName,
      ]);
      return (res.values ?? []).map((row) => JSON.parse(String(row.payload)) as T);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Error leyendo SQLite nativo';
      console.warn('[TRUE Gym SQLite] Error en lectura:', this.lastError);
      return [];
    }
  }

  isNativeActive(): boolean {
    return this.ready;
  }

  getLastError(): string | null {
    return this.lastError;
  }
}

export const nativeSqlite = new NativeSQLiteBridge();
