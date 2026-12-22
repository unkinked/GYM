/** Reimportar un CSV de Hevy más nuevo (filas desplazadas): ni duplica ni revive lo eliminado (INFORME_QA 9). */
import { describe, expect, it } from 'vitest';
import { stableUuid } from '../src/lib/util.js';
import { setup } from './helpers.js';

const H = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const row = (title: string, start: string, idx: number, w: number, reps: number, end = '59') => `"${title}","${start}","${start.replace(/\d\d$/, end)}","","Press de Banca (Barra)",,"",${idx},"normal",${w},${reps},,,`;
const lunes = [row('Lunes', '7 dic 2026, 10:00', 0, 60, 10), row('Lunes', '7 dic 2026, 10:00', 1, 70, 6)];
const martes = [row('Martes', '8 dic 2026, 10:00', 0, 62.5, 8)];
const nuevo = [row('Jueves', '10 dic 2026, 10:00', 0, 65, 5), row('Jueves', '10 dic 2026, 10:00', 1, 65, 4)];
const viejoCsv = [H, ...martes, ...lunes].join('\n');
const nuevoCsv = [H, ...nuevo, ...martes, ...lunes].join('\n'); // Hevy pone lo más reciente primero

async function env() {
  const t = await setup();
  const importCsv = async (workoutCsv: string, measurementCsv?: string) => {
    const p = (await t.call('POST', '/imports/hevy/preview', { workoutCsv, measurementCsv })).body.data;
    const c = await t.call('POST', `/imports/${p.id}/commit`);
    expect(c.status).toBe(200);
    return { id: p.id as string, issues: p.issues as Array<{ kind: string; message: string }>, counts: c.body.data.stats.committed };
  };
  const workouts = async () => (await t.call('GET', '/workouts')).body.data as Array<{ id: string; title: string }>;
  const sets = () => (t.db.prepare(`SELECT w.title, s.id, s.weight_value AS kg, s.reps FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id JOIN workouts w ON w.id = we.workout_id
    WHERE s.deleted_at IS NULL AND we.deleted_at IS NULL AND w.deleted_at IS NULL ORDER BY w.started_at, s.position, s.weight_value`).all() as Array<{ title: string; id: string; kg: number; reps: number }>);
  const brief = () => sets().map((s) => `${s.title} ${s.kg}x${s.reps}`);
  /** Deja la base como la dejaban las versiones anteriores: id de serie calculado con el número de fila. */
  const toLegacyIds = () => {
    t.db.exec('PRAGMA foreign_keys = OFF');
    for (const s of t.db.prepare('SELECT s.id, s.position, s.notes, we.workout_id FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id').all() as Array<Record<string, unknown>>) {
      const fila = /^Hevy fila (\d+):/.exec(String(s.notes))![1];
      const id = stableUuid(`hevy-set:${s.workout_id}:${fila}:Press de Banca (Barra):${s.position}`);
      t.db.prepare('UPDATE workout_sets SET id = ? WHERE id = ?').run(id, s.id as string);
      t.db.prepare('UPDATE change_log SET entity_id = ? WHERE entity_id = ?').run(id, s.id as string);
      t.db.prepare('UPDATE personal_records SET workout_set_id = ? WHERE workout_set_id = ?').run(id, s.id as string);
    }
    t.db.exec('PRAGMA foreign_keys = ON');
  };
  return { ...t, importCsv, workouts, sets, brief, toLegacyIds };
}
const TODO = ['Lunes 60x10', 'Lunes 70x6', 'Martes 62.5x8', 'Jueves 65x5', 'Jueves 65x4'];

describe('reimportar un CSV más nuevo', () => {
  it('sólo añade lo nuevo', async () => {
    const { importCsv, brief } = await env();
    await importCsv(viejoCsv);
    expect((await importCsv(nuevoCsv)).counts).toMatchObject({ workouts: 1, skippedDuplicateWorkouts: 2, sets: 2 });
    expect(brief()).toEqual(TODO);
  });

  it('no revive un entrenamiento ni una medición que el usuario eliminó, y lo avisa', async () => {
    const { call, importCsv, workouts, brief } = await env();
    const medidas = '"date","weight_kg"\n"7 dic 2026, 09:00",80';
    await importCsv(viejoCsv, medidas);
    const lunesId = (await workouts()).find((w) => w.title === 'Lunes')!.id;
    await call('DELETE', `/workouts/${lunesId}`);
    await call('DELETE', `/body-measurements/${(await call('GET', '/body-measurements')).body.data[0].id}`);
    const r = await importCsv(nuevoCsv, medidas);
    expect(r.counts).toMatchObject({ workouts: 1, skippedDeletedWorkouts: 1, skippedDuplicateWorkouts: 1, measurements: 0 });
    expect(r.issues.some((i) => i.kind === 'duplicate_workout' && i.message.includes('eliminaste'))).toBe(true);
    expect(brief()).toEqual(['Martes 62.5x8', 'Jueves 65x5', 'Jueves 65x4']);
    expect((await call('GET', '/body-measurements')).body.data).toHaveLength(0);
  });

  it('reconoce el entrenamiento si se cambió el título en la app o en Hevy', async () => {
    const { call, importCsv, workouts, brief } = await env();
    await importCsv(viejoCsv);
    await call('PATCH', `/workouts/${(await workouts()).find((w) => w.title === 'Lunes')!.id}`, { title: 'Pecho' });
    await importCsv(nuevoCsv.replaceAll('Martes', 'Espalda'));
    expect(brief()).toEqual(['Pecho 60x10', 'Pecho 70x6', 'Martes 62.5x8', 'Jueves 65x5', 'Jueves 65x4']);
  });

  it('tras deshacer, reutiliza las series guardadas con los ids antiguos (por fila)', async () => {
    const { call, importCsv, sets, brief, toLegacyIds } = await env();
    const first = await importCsv(viejoCsv);
    toLegacyIds();
    const legacy = sets().map((s) => s.id);
    expect((await call('POST', `/imports/${first.id}/undo`)).status).toBe(200);
    expect(brief()).toEqual([]);
    await importCsv(nuevoCsv);
    expect(brief()).toEqual(TODO);
    expect(sets().slice(0, 3).map((s) => s.id)).toEqual(legacy);
  });
});
