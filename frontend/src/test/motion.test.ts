import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOBILITY_MOVEMENTS } from '@shared/data/mobility-movements';
import { motionForExercise, motionForMovement } from '@/motion/motionLookup';
import { MOTION_KEYS, getMotion } from '@/motion/motions';
import { BONES, solve } from '@/motion/rig';
import { db } from '@/persistence/db';
import { ensureSeededDatabase } from '@/persistence/seedData';

const root = resolve(__dirname, '../../..');

describe('Demostraciones 3D', () => {
  it('cada movimiento de calentamiento y enfriamiento tiene su animación', () => {
    expect(MOBILITY_MOVEMENTS.length).toBeGreaterThan(30);
    for (const { slug } of MOBILITY_MOVEMENTS) expect(MOTION_KEYS, slug).toContain(motionForMovement(slug));
  });

  it('cada ejercicio de los catálogos del teléfono y del PC tiene su animación', async () => {
    await ensureSeededDatabase();
    const phone = (await db.exercises.toArray()).map((e) => e.name);
    // El catálogo del PC importa node:sqlite; aquí sólo interesan los nombres
    const src = readFileSync(resolve(root, 'backend/src/seed/catalog.ts'), 'utf8');
    const pc = [...src.slice(src.indexOf('export const EXERCISES')).matchAll(/(?:name: |^ {2}\w+_?\('[\w-]+', )'([^']+)'/gm)].map((m) => m[1]);
    expect(phone.length).toBeGreaterThan(10);
    expect(pc.length).toBeGreaterThan(55);
    const missing = [...new Set([...phone, ...pc])].filter((name) => !MOTION_KEYS.includes(motionForExercise({ name }) ?? ''));
    expect(missing).toEqual([]);
  });

  it('distingue variantes que se parecen y no inventa la de un ejercicio desconocido', () => {
    expect(motionForExercise({ name: 'Press inclinado con mancuernas' })).toBe('incline-db');
    expect(motionForExercise({ name: 'Press inclinado en máquina Smith' })).toBe('incline-smith');
    expect(motionForExercise({ name: 'Curl femoral sentado' })).toBe('leg-curl-seated');
    expect(motionForExercise({ name: 'Curl martillo cruzado' })).toBe('hammer-cross');
    expect(motionForExercise({ name: 'Mi invento raro' })).toBeNull();
    expect(motionForMovement('wu-ramp-sets')).toBeNull();
  });

  it('todas las posturas son válidas, no atraviesan el suelo y el ciclo cierra sin saltos', () => {
    for (const key of MOTION_KEYS) {
      const m = getMotion(key)!;
      expect(m.cues.length, key).toBeGreaterThan(0);
      for (let i = 0; i <= 24; i++) {
        const f = solve(m.pose(i / 24));
        expect(f.bones, key).toHaveLength(BONES.length);
        for (const b of f.bones) expect([...b.pos.toArray(), ...b.q.toArray()].every(Number.isFinite), `${key} ${i}`).toBe(true);
        for (const s of ['L', 'R'] as const) {
          expect(f.foot[s].pos.y, `${key} pie ${s} ${i}`).toBeGreaterThan(-0.03);
          expect(f.knee[s].y, `${key} rodilla ${s} ${i}`).toBeGreaterThan(-0.01);
          expect(f.hand[s].pos.y, `${key} mano ${s} ${i}`).toBeGreaterThan(-0.03);
        }
      }
      // Ningún miembro salta ni gira de golpe, tampoco al volver a empezar
      let prev = solve(m.pose(0));
      for (let i = 1; i <= 600; i++) {
        const f = solve(m.pose((i % 600) / 600));
        f.bones.forEach((b, j) => {
          if (b.pos.distanceTo(prev.bones[j].pos) > 0.03 || b.q.angleTo(prev.bones[j].q) > 0.5) throw new Error(`${key}: salto en ${BONES[j]} (${i}/600)`);
        });
        prev = f;
      }
    }
  });
});
