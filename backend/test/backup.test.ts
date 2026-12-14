import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, openDatabase } from '../src/db/database.js';
import { seedCatalog } from '../src/seed/catalog.js';
import { backupBeforeMigrations, createBackup, listBackups, pruneBackups, resolveBackup, verifyBackup } from '../src/modules/backup.js';

describe('copias de seguridad (directorio temporal aislado)', () => {
  it('crea BD + fotos + manifiesto, verifica, detecta corrupción y rota', () => {
    const dir = mkdtempSync(join(tmpdir(), 'true-gym-test-'));
    const db = openDatabase(join(dir, 'gym.db'));
    try {
      migrate(db);
      seedCatalog(db);
      const photos = join(dir, 'photos', 'u1');
      mkdirSync(photos, { recursive: true });
      writeFileSync(join(photos, 'a.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0x00]));
      const b = createBackup(db, join(dir, 'backups'), { photosDir: join(dir, 'photos'), label: 'prueba' });
      expect(b.manifest.integrity).toBe('ok');
      expect(b.manifest.files.some((f) => f.path.endsWith('a.jpg'))).toBe(true);
      const info = resolveBackup(join(dir, 'backups'), b.name)!;
      expect(verifyBackup(info).ok).toBe(true);
      // Nombre malicioso: no se resuelve fuera del directorio
      expect(resolveBackup(join(dir, 'backups'), '../gym.db')).toBeNull();
      // Alterar una foto ⇒ la verificación lo detecta
      writeFileSync(join(info.path, 'photos', 'u1', 'a.jpg'), 'x');
      const v = verifyBackup(info);
      expect(v.ok).toBe(false);
      expect(v.problems.join(' ')).toContain('a.jpg');
      // Sin migraciones pendientes no se crea copia previa
      expect(backupBeforeMigrations(db, { dir: join(dir, 'backups'), pending: [] })).toBeNull();
      const b2 = backupBeforeMigrations(db, { dir: join(dir, 'backups'), pending: ['0003_x.sql'] })!;
      expect(b2.name).toContain('pre-migracion-0003');
      expect(listBackups(join(dir, 'backups'))).toHaveLength(2);
      const pruned = pruneBackups(join(dir, 'backups'), 1);
      expect(pruned).toBe(1);
      expect(listBackups(join(dir, 'backups'))).toHaveLength(1);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    expect(existsSync(dir)).toBe(false);
  });
});
