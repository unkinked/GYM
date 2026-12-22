/**
 * Copias de seguridad consistentes (Release 1).
 *
 * Formato nuevo (carpeta):  backups/true-gym-<fecha>[-<etiqueta>]/
 *   true-gym.db      copia en caliente con VACUUM INTO (incluye el WAL; consistente)
 *   photos/…         archivos privados (fotos de progreso y de escalas)
 *   manifest.json    versión de esquema, recuentos, sha256 y tamaño de cada archivo, integrity_check
 * Formato antiguo (archivo suelto true-gym-<fecha>.db): se sigue listando, verificando y restaurando.
 */
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DB } from '../db/database.js';

export interface BackupFileEntry { path: string; sizeBytes: number; sha256: string }
export interface BackupManifest {
  format: 'true-gym-backup';
  formatVersion: 1;
  createdAt: string;
  label: string | null;
  schemaVersion: number;
  integrity: string;
  counts: Record<string, number>;
  files: BackupFileEntry[];
}
export interface BackupInfo {
  name: string;
  path: string;
  kind: 'directory' | 'legacy_file';
  sizeBytes: number;
  createdAt: string;
  label: string | null;
  hasPhotos: boolean;
  /** Copia incompleta o ilegible (p. ej. corte de luz al escribirla): se lista, pero nunca cuenta como copia válida. */
  damaged: boolean;
}

const NAME_RE = /^true-gym-[0-9TZ-]+(-[a-z0-9-]{1,40})?(\.db)?$/;
const COUNT_TABLES = ['workouts', 'workout_sets', 'body_measurements', 'routines', 'progress_photos', 'warmup_sessions'];

function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}
function hasSqliteHeader(file: string): boolean {
  try {
    const head = Buffer.alloc(16);
    const fd = openSync(file, 'r');
    try { readSync(fd, head, 0, 16, 0); } finally { closeSync(fd); }
    return head.toString('latin1') === 'SQLite format 3\0';
  } catch {
    return false;
  }
}
/** Manifiesto de una copia, o null si falta, está truncado o no tiene el formato esperado. */
function readManifest(dir: string): BackupManifest | null {
  try {
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as BackupManifest;
    return Array.isArray(m.files) && Number.isFinite(Date.parse(m.createdAt)) ? m : null;
  } catch {
    return null;
  }
}
/** Comprobación barata para listar (la completa, con sha256, es verifyBackup). */
function looksComplete(dir: string, m: BackupManifest): boolean {
  try {
    return m.integrity === 'ok' && hasSqliteHeader(join(dir, 'true-gym.db'))
      && m.files.every((f) => statSync(join(dir, ...f.path.split('/'))).size === f.sizeBytes);
  } catch {
    return false;
  }
}
function dirSize(dir: string): number {
  return walk(dir).reduce((a, f) => a + statSync(f).size, 0);
}
function integrityOf(file: string): { integrity: string; schemaVersion: number; counts: Record<string, number> } {
  const check = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = String((check.prepare('PRAGMA integrity_check').get() as Record<string, unknown>).integrity_check);
    const sv = check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
      ? Number((check.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as Record<string, unknown>).v ?? 0)
      : 0;
    const counts: Record<string, number> = {};
    for (const t of COUNT_TABLES) {
      if (check.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)) {
        counts[t] = Number((check.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE deleted_at IS NULL`).get() as Record<string, unknown>).n);
      }
    }
    return { integrity, schemaVersion: sv, counts };
  } finally {
    check.close();
  }
}

/** Crea una copia consistente de la base y de los archivos privados. */
export function createBackup(db: DB, dir: string, opts: { photosDir?: string | null; label?: string | null; serverDir?: string | null } = {}): BackupInfo & { manifest: BackupManifest } {
  const abs = resolve(dir);
  mkdirSync(abs, { recursive: true });
  const createdAt = new Date().toISOString();
  const label = opts.label ? opts.label.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) : null;
  const name = `true-gym-${createdAt.replace(/[:.]/g, '-')}${label ? `-${label}` : ''}`;
  const target = join(abs, name);
  mkdirSync(target);
  const dbFile = join(target, 'true-gym.db');
  db.prepare('VACUUM INTO ?').run(dbFile);
  if (opts.photosDir && existsSync(resolve(opts.photosDir))) {
    const src = resolve(opts.photosDir);
    for (const f of walk(src)) {
      const dest = join(target, 'photos', relative(src, f));
      mkdirSync(join(dest, '..'), { recursive: true });
      copyFileSync(f, dest);
    }
  }
  // Inventario multimedia (RC3): rutas, tamaños y SHA-256 de los vídeos, SIN copiar los archivos pesados.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_assets'").get()) {
    const media = db.prepare('SELECT id, source_key, rel_path, thumb_rel_path, sha256, size_bytes, version, availability FROM media_assets WHERE deleted_at IS NULL ORDER BY rel_path').all();
    writeFileSync(join(target, 'media-manifest.json'), JSON.stringify({ note: 'Los vídeos no se duplican en cada copia; están en data/media y se re-descargan desde las fuentes de RC3_MEDIA_LICENSES.md', items: media }, null, 2));
  }
  // Identidad pública del servidor (serverId). Las claves TLS y la clave de administración NO se copian.
  if (opts.serverDir && existsSync(join(resolve(opts.serverDir), 'identity.json'))) {
    mkdirSync(join(target, 'server'), { recursive: true });
    copyFileSync(join(resolve(opts.serverDir), 'identity.json'), join(target, 'server', 'identity.json'));
  }
  const { integrity, schemaVersion, counts } = integrityOf(dbFile);
  const files = walk(target).map((f) => ({ path: relative(target, f).split(sep).join('/'), sizeBytes: statSync(f).size, sha256: sha256File(f) }));
  const manifest: BackupManifest = { format: 'true-gym-backup', formatVersion: 1, createdAt, label, schemaVersion, integrity, counts, files };
  writeFileSync(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { name, path: target, kind: 'directory', sizeBytes: dirSize(target), createdAt, label, hasPhotos: files.some((f) => f.path.startsWith('photos/')), damaged: integrity !== 'ok', manifest };
}

export function listBackups(dir: string): BackupInfo[] {
  const abs = resolve(dir);
  if (!existsSync(abs)) return [];
  const out: BackupInfo[] = [];
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (!NAME_RE.test(e.name)) continue;
    const p = join(abs, e.name);
    if (e.isDirectory()) {
      const m = readManifest(p);
      out.push({
        name: e.name, path: p, kind: 'directory', sizeBytes: dirSize(p), createdAt: m?.createdAt ?? statSync(p).mtime.toISOString(), label: m?.label ?? null,
        hasPhotos: m ? m.files.some((f) => f.path.startsWith('photos/')) : existsSync(join(p, 'photos')), damaged: !m || !looksComplete(p, m),
      });
    } else if (e.isFile() && e.name.endsWith('.db')) {
      out.push({ name: e.name, path: p, kind: 'legacy_file', sizeBytes: statSync(p).size, createdAt: statSync(p).mtime.toISOString(), label: null, hasPhotos: false, damaged: !hasSqliteHeader(p) });
    }
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** Resuelve un nombre de copia de forma segura (sin rutas arbitrarias). */
export function resolveBackup(dir: string, name: string): BackupInfo | null {
  if (!NAME_RE.test(basename(name)) || basename(name) !== name) return null;
  return listBackups(dir).find((b) => b.name === name) ?? null;
}

export interface VerifyResult { name: string; ok: boolean; integrity: string; schemaVersion: number; counts: Record<string, number>; problems: string[] }
/** Verifica integridad SQLite y, en copias de carpeta, el sha256 de cada archivo del manifiesto. */
export function verifyBackup(info: BackupInfo): VerifyResult {
  const problems: string[] = [];
  const dbFile = info.kind === 'directory' ? join(info.path, 'true-gym.db') : info.path;
  if (!existsSync(dbFile)) return { name: info.name, ok: false, integrity: 'missing', schemaVersion: 0, counts: {}, problems: ['Falta true-gym.db'] };
  let check: ReturnType<typeof integrityOf>;
  try {
    check = integrityOf(dbFile);
  } catch (e) {
    return { name: info.name, ok: false, integrity: 'unreadable', schemaVersion: 0, counts: {}, problems: [`Copia dañada: no se puede leer true-gym.db (${(e as Error).message})`] };
  }
  const { integrity, schemaVersion, counts } = check;
  if (integrity !== 'ok') problems.push(`integrity_check: ${integrity}`);
  if (info.kind === 'directory') {
    const m = readManifest(info.path);
    if (!m) problems.push('Copia dañada: falta manifest.json o no se puede leer');
    for (const f of m?.files ?? []) {
      const p = join(info.path, ...f.path.split('/'));
      if (!existsSync(p)) problems.push(`Falta ${f.path}`);
      else if (sha256File(p) !== f.sha256) problems.push(`sha256 distinto en ${f.path}`);
    }
  }
  return { name: info.name, ok: problems.length === 0, integrity, schemaVersion, counts, problems };
}

/** Clase de retención: las copias de una clase nunca expulsan a las de otra. */
function retentionClass(b: BackupInfo): string {
  if (b.kind === 'legacy_file') return 'legacy';
  if (b.label === 'auto') return 'auto';
  return b.label?.startsWith('pre-') ? 'previa' : 'manual';
}

/**
 * Rota copias antiguas conservando las N válidas más recientes DE CADA CLASE (sólo elementos con el patrón de este módulo).
 * Las dañadas no cuentan; se eliminan cuando ya hay N válidas más recientes que ellas.
 */
export function pruneBackups(dir: string, keep: number): number {
  const max = Math.max(1, keep);
  const kept = new Map<string, number>();
  let good = 0;
  let n = 0;
  for (const b of listBackups(dir)) { // de la más reciente a la más antigua
    const cls = retentionClass(b);
    const newer = b.damaged ? good : kept.get(cls) ?? 0;
    if (!b.damaged) { good++; kept.set(cls, newer + 1); }
    if (newer < max) continue;
    rmSync(b.path, { recursive: b.kind === 'directory', force: false });
    n++;
  }
  return n;
}

let schedulerHours = 0;
let schedulerDir: string | null = null;
let schedulerStart = 0;
let startupDelay = 0;
/** Fecha de la copia válida más reciente en disco (de cualquier tipo: automática, manual, pre-migración…). */
function lastBackupMs(dir: string): number | null {
  const times = listBackups(dir).filter((b) => !b.damaged).map((b) => Date.parse(b.createdAt)).filter((t) => Number.isFinite(t));
  return times.length ? Math.max(...times) : null;
}
/** Momento en que toca la próxima copia: intervalo desde la última copia real; si ya pasó, poco después de arrancar. */
function dueMs(): number | null {
  if (!(schedulerHours > 0) || !schedulerDir) return null;
  const last = lastBackupMs(schedulerDir);
  const earliest = schedulerStart + startupDelay; // nunca durante el arranque
  return last === null ? earliest : Math.max(last + schedulerHours * 3600_000, earliest);
}
/** Próxima copia automática (null si el programador está apagado). */
export function nextAutoBackupAt(): string | null {
  const due = dueMs();
  return due === null ? null : new Date(due).toISOString();
}

/**
 * Programador en proceso (sólo mientras el servidor está en marcha; no crea tareas del sistema).
 * La próxima copia se calcula desde la ÚLTIMA COPIA REAL en disco, no desde el arranque: reiniciar el
 * servidor o apagar el PC no la aplaza. Si al arrancar ya tocaba, se hace tras `startupDelayMs`.
 * Revisa el reloj cada `checkMs` (por defecto 15 min) para no depender de un temporizador largo
 * que se desajusta con la suspensión del PC. Cada copia automática se verifica al crearla.
 */
export function startBackupScheduler(
  db: DB,
  cfg: { dir: string; photosDir: string; intervalHours: number; keep: number; serverDir?: string | null },
  log: (msg: string) => void,
  opts: { now?: () => number; checkMs?: number; startupDelayMs?: number } = {},
): (() => void) & { tick: () => boolean } {
  const now = opts.now ?? Date.now;
  schedulerHours = cfg.intervalHours;
  schedulerDir = cfg.dir;
  schedulerStart = now();
  startupDelay = opts.startupDelayMs ?? 120_000;
  let running = false;
  const tick = (): boolean => {
    if (running || !(cfg.intervalHours > 0)) return false;
    running = true;
    try {
      const due = dueMs();
      if (due === null || now() < due) return false;
      const b = createBackup(db, cfg.dir, { photosDir: cfg.photosDir, label: 'auto', serverDir: cfg.serverDir ?? null });
      const info = resolveBackup(cfg.dir, b.name);
      const v = info ? verifyBackup(info) : null;
      // Sólo se rota si la nueva es buena: una copia fallida no debe expulsar a una válida
      if (v?.ok) log(`Copia automática creada y verificada (${b.name}, integridad ${v.integrity}); ${pruneBackups(cfg.dir, cfg.keep)} antiguas eliminadas`);
      else log(`ATENCIÓN: la copia automática ${b.name} no superó la verificación: ${(v?.problems ?? ['sin datos']).join('; ')}`);
      return true;
    } catch (e) {
      log(`Error en copia automática: ${(e as Error).message}`);
      return false;
    } finally {
      running = false;
    }
  };
  const stop = (() => {}) as (() => void) & { tick: () => boolean };
  if (!(cfg.intervalHours > 0)) { stop.tick = tick; return stop; }
  const timer = setInterval(tick, opts.checkMs ?? 15 * 60_000);
  timer.unref();
  const first = setTimeout(tick, startupDelay + 1_000);
  first.unref();
  const stopper = (() => { clearInterval(timer); clearTimeout(first); }) as (() => void) & { tick: () => boolean };
  stopper.tick = tick;
  return stopper;
}


/**
 * Copia consistente antes de aplicar migraciones pendientes sobre una base existente con datos.
 * Si la copia no supera integrity_check se lanza un error y NO se migra.
 */
export function backupBeforeMigrations(db: DB, opts: { dir: string; photosDir?: string | null; pending: string[] }): (BackupInfo & { manifest: BackupManifest }) | null {
  const hasData = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get());
  if (!opts.pending.length || !hasData) return null;
  const b = createBackup(db, opts.dir, { photosDir: opts.photosDir ?? null, label: `pre-migracion-${opts.pending[0]!.slice(0, 4)}` });
  if (b.manifest.integrity !== 'ok') throw new Error(`La copia previa a la migración no supera integrity_check (${b.manifest.integrity}); no se migra.`);
  return b;
}


/** Restaura una copia en un directorio NUEVO (nunca sobre la base en uso) y verifica el resultado. */
export function restoreBackupTo(info: BackupInfo, targetDir: string): { dbPath: string; photosRestored: number; verify: VerifyResult } {
  const abs = resolve(targetDir);
  if (existsSync(join(abs, 'true-gym.db'))) throw new Error('El directorio de destino ya contiene una base; elige uno vacío');
  mkdirSync(abs, { recursive: true });
  const src = info.kind === 'directory' ? join(info.path, 'true-gym.db') : info.path;
  copyFileSync(src, join(abs, 'true-gym.db'));
  let photosRestored = 0;
  if (info.kind === 'directory' && existsSync(join(info.path, 'photos'))) {
    for (const f of walk(join(info.path, 'photos'))) {
      const dest = join(abs, 'photos', relative(join(info.path, 'photos'), f));
      mkdirSync(join(dest, '..'), { recursive: true });
      copyFileSync(f, dest);
      photosRestored++;
    }
  }
  const { integrity, schemaVersion, counts } = integrityOf(join(abs, 'true-gym.db'));
  return { dbPath: join(abs, 'true-gym.db'), photosRestored, verify: { name: info.name, ok: integrity === 'ok', integrity, schemaVersion, counts, problems: integrity === 'ok' ? [] : [integrity] } };
}
