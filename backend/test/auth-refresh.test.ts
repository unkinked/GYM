/** Renovación de sesión con respuesta perdida y reutilización de tokens (INFORME_QA 29). */
import { afterEach, expect, it, vi } from 'vitest';
import { REFRESH_GRACE_MS } from '../src/modules/auth.js';
import { setup } from './helpers.js';

afterEach(() => vi.useRealTimers());

async function env() {
  const t = await setup();
  const refresh = async (refreshToken: string) => {
    const r = await t.app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken } });
    return { status: r.statusCode, data: r.json().data as { accessToken: string; refreshToken: string } };
  };
  const active = () => Number((t.db.prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE revoked_at IS NULL').get() as { n: number }).n);
  return { ...t, refresh, active };
}

it('si se perdió la respuesta, repetir con el token anterior funciona y no abre una segunda sesión', async () => {
  const { app, tokens, refresh, active } = await env();
  const lost = await refresh(tokens.refreshToken);
  const retry = await refresh(tokens.refreshToken);
  expect(retry.status).toBe(200);
  expect(retry.data.refreshToken).toBe(lost.data.refreshToken);
  expect(active()).toBe(1);
  const me = await app.inject({ method: 'GET', url: '/api/v1/auth/devices', headers: { authorization: `Bearer ${retry.data.accessToken}` } });
  expect(me.statusCode).toBe(200);
  expect((await refresh(retry.data.refreshToken)).status).toBe(200);
});

it('pasado el margen, reutilizar un token antiguo revoca la sesión y la revocación se guarda', async () => {
  const { tokens, refresh, active } = await env();
  const next = await refresh(tokens.refreshToken);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + REFRESH_GRACE_MS + 1000 });
  expect((await refresh(tokens.refreshToken)).status).toBe(401);
  expect(active()).toBe(0);
  expect((await refresh(next.data.refreshToken)).status).toBe(401);
});

it('dentro del margen sólo vale el token inmediatamente anterior', async () => {
  const { tokens, refresh, active } = await env();
  const second = await refresh(tokens.refreshToken);
  await refresh(second.data.refreshToken);
  expect((await refresh(tokens.refreshToken)).status).toBe(401);
  expect(active()).toBe(0);
});
