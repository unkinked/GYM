/** El plan de producción del avatar es coherente con el catálogo y el inventario (archivo generado, no se edita a mano). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXERCISES, MUSCLES, exerciseId } from '../src/seed/catalog.js';

const plan = JSON.parse(readFileSync(resolve(__dirname, '../../shared/AVATAR_PRODUCTION_PLAN.json'), 'utf8'));
const coverage = JSON.parse(readFileSync(resolve(__dirname, '../../shared/RC3_MEDIA_COVERAGE.json'), 'utf8'));

describe('plan de producción del avatar', () => {
  it('cubre los principales activos menos los pilotos, sin Farmer Walk ni duplicados', () => {
    const active = new Set(coverage.items.filter((i: { category: string; status: string }) => i.category === 'principal' && i.status !== 'unavailable').map((i: { slug: string }) => i.slug));
    const slugs: string[] = plan.exercises.map((e: { slug: string }) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(plan.summary.activePrincipal).toBe(active.size);
    expect(new Set([...slugs, ...plan.pilotsDone])).toEqual(active);
    expect(slugs).not.toContain('farmer-walk');
    for (const p of plan.pilotsDone) expect(slugs).not.toContain(p);
    expect(plan.exercises.map((e: { order: number }) => e.order)).toEqual(slugs.map((_, i) => i + 1));
    expect(plan.problems).toEqual([]);
  });

  it('los datos salen del catálogo y la técnica queda por definir', () => {
    const bySlug = new Map(EXERCISES.map((e) => [e.slug, e]));
    const muscles = new Set(MUSCLES.map(([s]) => s));
    for (const e of plan.exercises) {
      const c = bySlug.get(e.slug)!;
      expect(e.exerciseId).toBe(exerciseId(e.slug));
      expect(e.muscles.primary).toEqual([c.primary]);
      expect(e.muscles.secondary).toEqual(c.secondary ?? []);
      for (const m of [...e.muscles.primary, ...e.muscles.secondary]) expect(muscles.has(m)).toBe(true);
      expect(e.equipment.catalog).toBe(c.equipment);
      expect(e.technique.status).toBe('por_definir');
      expect(e.deliverables.animation.file).toBe(`animations/${e.slug}.glb`);
      expect(e.deliverables.video.file).toBe(`rendered/${e.slug}--three_quarter--sd.mp4`);
    }
    // Primero lo que reutiliza equipo ya modelado
    const firstNew = plan.exercises.findIndex((e: { equipment: { needsNew3D: boolean } }) => e.equipment.needsNew3D);
    expect(plan.exercises.slice(firstNew).every((e: { equipment: { needsNew3D: boolean } }) => e.equipment.needsNew3D)).toBe(true);
  });
});
