import { expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

it('el servidor real no arranca con la clave de ejemplo de .env.example', () => {
  const real = { NODE_ENV: 'production', DATABASE_PATH: './data/x.db' };
  expect(() => loadConfig({ ...real, JWT_SECRET: 'cambia-esto-por-un-secreto-largo-y-aleatorio-de-48-bytes' })).toThrow(/JWT_SECRET/);
  expect(loadConfig({ ...real, JWT_SECRET: 'una-clave-propia-una-clave-propia-1234' }).NODE_ENV).toBe('production');
});
