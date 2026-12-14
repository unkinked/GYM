import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { setup } from './helpers.js';
import { ENTITIES } from '../src/db/entities.js';

const spec = parse(readFileSync(resolve(__dirname, '../../shared/openapi.yaml'), 'utf8'));

describe('contrato compartido (shared/openapi.yaml)', () => {
  it('es válido: versión 1.2, todas las $ref resuelven y el enum Resource coincide con el registro', () => {
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.version).toBe('1.2.0');
    for (const p of ['/server/info', '/sync/initial/plan', '/media/manifest', '/media/files/{id}', '/media/download-plan']) expect(spec.paths).toHaveProperty([p]);
    const refs: string[] = [];
    const walk = (o: unknown) => {
      if (Array.isArray(o)) o.forEach(walk);
      else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) k === '$ref' ? refs.push(String(v)) : walk(v);
    };
    walk(spec);
    expect(refs.length).toBeGreaterThan(50);
    for (const r of refs) {
      const node = r.replace('#/', '').split('/').reduce((a: Record<string, unknown> | undefined, k) => a?.[k] as Record<string, unknown> | undefined, spec);
      expect(node, r).toBeDefined();
    }
    expect([...spec.components.schemas.Resource.enum].sort()).toEqual(ENTITIES.map((e) => e.resource).sort());
  });

  it('cada ruta documentada existe en el servidor (no responde 404 de ruta)', async () => {
    const { app, tokens } = await setup();
    const sample = '00000000-0000-4000-8000-000000000000';
    const missing: string[] = [];
    for (const [path, ops] of Object.entries(spec.paths as Record<string, Record<string, unknown>>)) {
      const url = `/api/v1${path.replace('{resource}', 'gyms').replace(/\{week\}/g, '1').replace(/\{[^}]+\}/g, sample)}`;
      for (const method of Object.keys(ops).filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))) {
        const r = await app.inject({ method: method.toUpperCase() as 'GET', url, headers: { authorization: `Bearer ${tokens.accessToken}` } });
        // Una ruta inexistente da 404 con code NOT_FOUND y mensaje de ruta; un recurso inexistente da 404 con el nombre del recurso
        if (r.statusCode === 404 && /Route|Ruta/i.test(r.body)) missing.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
