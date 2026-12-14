/**
 * Registro de errores recientes del servidor para el panel local.
 * Sin datos personales: sólo ruta (sin query), método, código y mensaje técnico.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface ServerEvent { at: string; level: 'error' | 'warn' | 'info'; surface: string; message: string; route?: string; status?: number }
const RING: ServerEvent[] = [];
let logDir: string | null = null;

export function initEvents(dir: string): void {
  logDir = resolve(dir);
  mkdirSync(logDir, { recursive: true });
}

const scrub = (s: string) => s.replace(/Bearer\s+[\w.-]+/gi, 'Bearer ***').replace(/(token|password|code|key)=([^&\s]+)/gi, '$1=***').slice(0, 500);

export function recordEvent(e: Omit<ServerEvent, 'at'>): void {
  const ev: ServerEvent = { ...e, message: scrub(e.message), route: e.route?.split('?')[0], at: new Date().toISOString() };
  RING.push(ev);
  if (RING.length > 200) RING.shift();
  if (!logDir) return;
  try {
    const f = join(logDir, 'server-events.log');
    if (existsSync(f) && statSync(f).size > 1024 * 1024) renameSync(f, join(logDir, 'server-events.1.log'));
    appendFileSync(f, `${JSON.stringify(ev)}\n`);
  } catch { /* el registro nunca debe tumbar el servidor */ }
}

export function recentEvents(limit = 50, level?: ServerEvent['level']): ServerEvent[] {
  return RING.filter((e) => !level || e.level === level).slice(-limit).reverse();
}
