import { describe, it, expect } from 'vitest';
import { setup } from './helpers.js';

describe('smoke', () => {
  it('health y auth', async () => {
    const { app, call } = await setup();
    const h = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(h.statusCode).toBe(200);
    expect(h.json().data.status).toBe('ok');
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/profile' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().error.code).toBe('UNAUTHORIZED');
    const p = await call('GET', '/profile');
    expect(p.status).toBe(200);
    expect(p.body.data).toBeNull();
  });
});
