/** Copias dañadas, retención por clase y restauración de prueba (INFORME_QA 11, 30 y 31). Todo en carpetas temporales. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase } from '../src/db/database.js';
import { createBackup, listBackups, nextAutoBackupAt, pruneBackups, resolveBackup, startBackupScheduler, verifyBackup } from '../src/modules/backup.js';
import { setup } from './helpers.js';

const stops: Array<() => void> = [];
afterEach(() => { while (stops.length) stops.pop()!(); });
const wait = () => new Promise((r) => setTimeout(r, 5)); // el nombre de la copia lleva milisegundos

function env() {
  const root = mkdtempSync(join(tmpdir(), 'tg-resil-'));
  const db = openDatabase(':memory:');
  migrate(db);
  return { db, root, dir: join(root, 'backups'), photos: join(root, 'photos') };
}

describe('copia dañada', () => {
  it('manifiesto truncado, base truncada o carpeta a medias: se marcan y el programador hace una copia nueva', async () => {
    const e = env();
    const cut = createBackup(e.db, e.dir, { label: 'auto' }); await wait();
    const noDb = createBackup(e.db, e.dir, { label: 'auto' }); await wait();
    const half = createBackup(e.db, e.dir, { label: 'auto' });
    truncateSync(join(cut.path, 'manifest.json'), 40);
    truncateSync(join(noDb.path, 'true-gym.db'), 5000);
    rmSync(join(half.path, 'manifest.json'));

    expect(listBackups(e.dir).map((b) => b.damaged)).toEqual([true, true, true]);
    for (const b of [cut, noDb, half]) {
      const v = verifyBackup(resolveBackup(e.dir, b.name)!);
      expect(v.ok).toBe(false);
      expect(v.problems.length).toBeGreaterThan(0);
    }
    // Ninguna cuenta como copia reciente: toca hacer otra ya
    const logs: string[] = [];
    const now = Date.now();
    const s = startBackupScheduler(e.db, { dir: e.dir, photosDir: e.photos, intervalHours: 24, keep: 14 }, (m) => logs.push(m), { now: () => now, startupDelayMs: 0 });
    stops.push(s);
    expect(nextAutoBackupAt()).toBe(new Date(now).toISOString());
    expect(s.tick()).toBe(true);
    expect(logs.at(-1)).toMatch(/creada y verificada/);
    expect(listBackups(e.dir).filter((b) => !b.damaged)).toHaveLength(1);
  });

  it('las dañadas no ocupan plaza de las válidas y se eliminan cuando ya hay suficientes más nuevas', async () => {
    const e = env();
    const old = createBackup(e.db, e.dir, { label: 'auto' }); await wait();
    const bad = createBackup(e.db, e.dir, { label: 'auto' });
    writeFileSync(join(bad.path, 'manifest.json'), '');
    expect(pruneBackups(e.dir, 1)).toBe(0); // la única válida se conserva aunque haya una dañada más nueva
    expect(resolveBackup(e.dir, old.name)?.damaged).toBe(false);
    await wait();
    createBackup(e.db, e.dir, { label: 'auto' });
    expect(pruneBackups(e.dir, 1)).toBe(2);
    expect(listBackups(e.dir)).toHaveLength(1);
  });

  it('la API sigue listando las copias', async () => {
    const { call, config, db } = await setup();
    const b = createBackup(db, config.BACKUP_DIR);
    writeFileSync(join(b.path, 'manifest.json'), '{"format":');
    const r = await call('GET', '/backups');
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject([{ name: b.name, damaged: true }]);
    expect((await call('POST', `/backups/${b.name}/verify`)).body.data.ok).toBe(false);
  });
});

it('retención por clase: las manuales no expulsan a las automáticas ni a la previa a una migración', async () => {
  const e = env();
  const pre = createBackup(e.db, e.dir, { label: 'pre-migracion-0003' }); await wait();
  const auto = createBackup(e.db, e.dir, { label: 'auto' });
  for (const label of ['manual', 'panel', 'mi-copia', 'manual']) { await wait(); createBackup(e.db, e.dir, { label }); }
  expect(pruneBackups(e.dir, 2)).toBe(2);
  const left = listBackups(e.dir);
  expect(left.map((b) => b.label)).toEqual(['manual', 'mi-copia', 'auto', 'pre-migracion-0003']);
  expect(left.map((b) => b.name)).toEqual(expect.arrayContaining([pre.name, auto.name]));
});

describe('npm run restore', () => {
  function restore(e: ReturnType<typeof env>, ...args: string[]) {
    const backend = resolve(import.meta.dirname, '..');
    return spawnSync(process.execPath, [join(backend, 'node_modules/tsx/dist/cli.mjs'), join(backend, 'scripts/restore.ts'), ...args], {
      cwd: e.root, encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test', DATABASE_PATH: join(e.root, 'data', 'true-gym.db'), PHOTOS_DIR: join(e.root, 'data', 'photos'), BACKUP_DIR: e.dir },
    });
  }
  function live() {
    const e = env();
    const real = join(e.root, 'data', 'photos');
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'a.jpg'), 'copiada');
    const b = createBackup(e.db, e.dir, { photosDir: real });
    writeFileSync(join(real, 'a.jpg'), 'actual');
    writeFileSync(join(e.root, 'data', 'true-gym.db'), 'base en uso');
    return { e, b, real };
  }

  it('con --target no toca las fotos ni la base reales', () => {
    const { e, b, real } = live();
    const r = restore(e, b.name, '--target', join(e.root, 'data', 'ensayo.db'));
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(real, 'a.jpg'), 'utf8')).toBe('actual');
    expect(readFileSync(join(e.root, 'data', 'true-gym.db'), 'utf8')).toBe('base en uso');
    expect(readdirSync(join(e.root, 'data')).filter((f) => f.includes('before-restore'))).toEqual([]);
    expect(readFileSync(join(e.root, 'data', 'ensayo-photos', 'a.jpg'), 'utf8')).toBe('copiada');
  });

  it('--target sin valor no restaura sobre la base real; sin --target sí restaura base y fotos', () => {
    const { e, b, real } = live();
    expect(restore(e, b.name, '--target').status).toBe(1);
    expect(readFileSync(join(e.root, 'data', 'true-gym.db'), 'utf8')).toBe('base en uso');
    expect(restore(e, b.name).status).toBe(0);
    expect(readFileSync(join(real, 'a.jpg'), 'utf8')).toBe('copiada');
    expect(existsSync(join(e.root, 'data', 'ensayo-photos'))).toBe(false);
  });
});
