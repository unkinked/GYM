import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createPairingCode } from '../src/modules/auth.js';
import type { CoachAiProvider } from '../src/modules/coach-ai.js';

export async function setup(opts: { config?: Record<string, string | number>; coachAiProvider?: CoachAiProvider | null } = {}) {
  const db = openDatabase(':memory:');
  // Directorios temporales del sistema: las pruebas nunca escriben en backups/ ni data/ del proyecto
  const tmp = mkdtempSync(join(tmpdir(), 'true-gym-test-'));
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret-test-secret-test-secret-123', RATE_LIMIT_MAX: 100000, BACKUP_DIR: join(tmp, 'backups'), PHOTOS_DIR: join(tmp, 'photos'), SERVER_DATA_DIR: join(tmp, 'server'), MEDIA_DIR: join(tmp, 'media'), LOG_DIR: join(tmp, 'logs'), ...(opts.config ?? {}) });
  const { app } = await buildApp({ config, db, logger: false, ...('coachAiProvider' in opts ? { coachAiProvider: opts.coachAiProvider } : {}) });
  const deviceId = randomUUID();
  const { code } = createPairingCode(db);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/pair', payload: { pairingCode: code, deviceId, deviceName: 'Test' } });
  const tokens = res.json().data;
  const call = async (method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method: method as 'GET', url: `/api/v1${url}`, payload: payload as never, headers: { authorization: `Bearer ${tokens.accessToken}`, ...headers } });
    return { status: r.statusCode, body: r.body ? r.json() : null };
  };
  return { app, db, config, deviceId, tokens, call, tmp };
}
