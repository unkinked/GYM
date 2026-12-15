/** Copias automáticas: la próxima se calcula desde la última copia real, no desde el arranque del servidor. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase } from '../src/db/database.js';
import { createBackup, listBackups, nextAutoBackupAt, startBackupScheduler } from '../src/modules/backup.js';
import { seedCatalog } from '../src/seed/catalog.js';

const H = 3600_000;
const stops: Array<() => void> = [];
afterEach(() => { while (stops.length) stops.pop()!(); });

function env() {
  const dir = mkdtempSync(join(tmpdir(), 'tg-sched-'));
  const db = openDatabase(':memory:');
  migrate(db);
  seedCatalog(db);
  return { db, dir: join(dir, 'backups'), photos: join(dir, 'photos') };
}
/** Copia «antigua»: se crea y se reescribe la fecha del manifiesto. */
function backupAt(e: ReturnType<typeof env>, at: number) {
  const b = createBackup(e.db, e.dir, { label: 'manual' });
  const m = join(e.dir, b.name, 'manifest.json');
  const j = JSON.parse(readFileSync(m, 'utf8'));
  j.createdAt = new Date(at).toISOString();
  writeFileSync(m, JSON.stringify(j));
}
function start(e: ReturnType<typeof env>, clock: { t: number }, logs: string[], intervalHours = 24) {
  const s = startBackupScheduler(e.db, { dir: e.dir, photosDir: e.photos, intervalHours, keep: 14 }, (m) => logs.push(m), { now: () => clock.t, checkMs: 10 * 60_000, startupDelayMs: 2 * 60_000 });
  stops.push(s);
  return s;
}
const autos = (dir: string) => listBackups(dir).filter((b) => b.label === 'auto').length;

describe('programador de copias automáticas', () => {
  it('reiniciar el servidor no aplaza la copia: cuenta desde la última copia real', () => {
    const e = env(); const logs: string[] = [];
    const t0 = Date.parse('2026-12-14T20:25:00Z');
    backupAt(e, t0);
    // Reinicio 1 h después: la próxima sigue siendo t0 + 24 h (antes se movía a arranque + 24 h)
    const clock = { t: t0 + 1 * H };
    let s = start(e, clock, logs);
    expect(nextAutoBackupAt()).toBe(new Date(t0 + 24 * H).toISOString());
    s();
    // Otro reinicio 23 h después: no cambia
    clock.t = t0 + 23 * H;
    s = start(e, clock, logs);
    expect(nextAutoBackupAt()).toBe(new Date(t0 + 24 * H).toISOString());
    expect(s.tick()).toBe(false);
    clock.t = t0 + 24 * H + 60_000;
    expect(s.tick()).toBe(true);
    expect(autos(e.dir)).toBe(1);
    expect(logs.at(-1)).toMatch(/creada y verificada/);
  });

  it('si al encender el PC ya tocaba, la copia se hace poco después de arrancar (no 24 h después)', () => {
    const e = env(); const logs: string[] = [];
    const t0 = Date.parse('2026-12-14T20:25:00Z');
    backupAt(e, t0);
    const clock = { t: t0 + 30 * H }; // el PC estuvo apagado más de un día
    const s = start(e, clock, logs);
    expect(nextAutoBackupAt()).toBe(new Date(clock.t + 2 * 60_000).toISOString());
    expect(s.tick()).toBe(false); // nunca durante el arranque
    clock.t += 3 * 60_000;
    expect(s.tick()).toBe(true);
    expect(autos(e.dir)).toBe(1);
    // La siguiente vuelve a contar desde esta nueva copia (fecha real de creación)
    const last = Math.max(...listBackups(e.dir).map((b) => Date.parse(b.createdAt)));
    expect(nextAutoBackupAt()).toBe(new Date(last + 24 * H).toISOString());
  });

  it('sin copias previas hace la primera tras el arranque; con intervalo 0 está apagado', () => {
    const e = env(); const logs: string[] = [];
    const clock = { t: Date.parse('2026-12-15T12:00:00Z') };
    const s = start(e, clock, logs);
    expect(nextAutoBackupAt()).toBe(new Date(clock.t + 2 * 60_000).toISOString());
    clock.t += 2 * 60_000;
    expect(s.tick()).toBe(true);
    expect(autos(e.dir)).toBe(1);

    const e2 = env();
    const off = start(e2, clock, logs, 0);
    expect(nextAutoBackupAt()).toBeNull();
    expect(off.tick()).toBe(false);
    expect(listBackups(e2.dir)).toHaveLength(0);
  });

  it('una copia manual reciente también cuenta y retrasa la automática', () => {
    const e = env(); const logs: string[] = [];
    const t0 = Date.parse('2026-12-14T08:00:00Z');
    backupAt(e, t0);
    backupAt(e, t0 + 20 * H); // copia manual desde el panel
    const clock = { t: t0 + 25 * H };
    const s = start(e, clock, logs);
    expect(nextAutoBackupAt()).toBe(new Date(t0 + 44 * H).toISOString());
    expect(s.tick()).toBe(false);
  });
});
