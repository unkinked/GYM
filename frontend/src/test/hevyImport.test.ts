import { beforeEach, describe, expect, it } from 'vitest';
import type { Exercise, Workout } from '@/types/api';
import { db } from '@/persistence/db';
import { ensureSeededDatabase } from '@/persistence/seedData';
import { upsertSynced } from '@/repositories/baseRepo';
import { catalogRepo } from '@/repositories/catalogRepo';
import { hevyImportRepo } from '@/repositories/hevyImportRepo';
import { workoutRepo } from '@/repositories/workoutRepo';
import {
  analyzeHevyCsvLocally,
  inferDateOrder,
  matchHevyExercise,
  parseCsv,
  parseHevyDate,
  withIsoDates,
} from '@/utils/csv';

const HEADER =
  'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe';
const row = (start: string, exercise: string, index: number, weight: string, reps = '8', type = 'normal', title = 'Lunes') =>
  `"${title}","${start}","${start}","","${exercise}",,"",${index},"${type}","${weight}",${reps},,,`;
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n');

let catalog: Exercise[];
const run = async (text: string, options: Partial<Parameters<typeof hevyImportRepo.commit>[1]> = {}) => {
  const analysis = analyzeHevyCsvLocally(text, null, catalog);
  return hevyImportRepo.commit(analysis, {
    mapping: Object.fromEntries(analysis.preview.exercises.map((e) => [e.hevyName, e.suggestedExerciseId])),
    resolutions: Object.fromEntries(analysis.preview.issues.map((i) => [i.id, i.resolution])),
    ...options,
  });
};
const liveWorkouts = async () => (await db.workouts.toArray()).filter((w) => !w.deletedAt);
const liveSets = async () => (await db.workoutSets.toArray()).filter((s) => !s.deletedAt);

describe('Importación de Hevy en el teléfono', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await ensureSeededDatabase();
    catalog = await catalogRepo.listExercises();
  });

  it('fechas: deduce el orden con todo el archivo y nunca inventa la de hoy', () => {
    expect(inferDateOrder(['03/04/2026 10:00', '25/04/2026 10:00'])).toBe('dmy');
    expect(inferDateOrder(['03/04/2026 10:00', '04/25/2026 10:00'])).toBe('mdy');
    expect(inferDateOrder(['03/04/2026 10:00', '05/04/2026 10:00'])).toBe('ask');
    expect(inferDateOrder(['25/04/2026', '04/25/2026'])).toBe('ask');
    expect(inferDateOrder(['11 dic 2026, 17:40', '2026-12-11 17:40'])).toBe('dmy');

    expect(parseHevyDate('03/04/2026 10:30', 'dmy')).toBe(new Date(2026, 3, 3, 10, 30).toISOString());
    expect(parseHevyDate('03/04/2026 10:30', 'mdy')).toBe(new Date(2026, 2, 4, 10, 30).toISOString());
    expect(parseHevyDate('11 dic 2026, 17:40')).toBe(new Date(2026, 11, 11, 17, 40).toISOString());
    expect(parseHevyDate('Dec 11, 2026, 5:40 PM')).toBe(new Date(2026, 11, 11, 17, 40).toISOString());
    for (const bad of ['', 'ayer', '31/02/2026 10:00', '11 foo 2026, 10:00']) expect(parseHevyDate(bad)).toBeNull();
  });

  it('las filas con fecha ilegible se avisan y no se importan', () => {
    const { sessions, preview } = analyzeHevyCsvLocally(csv(row('ayer', 'Press de Banca (Barra)', 0, '60')), null, catalog);
    expect(sessions).toHaveLength(0);
    expect(preview.stats.sets).toBe(0);
    expect(preview.issues).toMatchObject([{ kind: 'parse_error', row: 2 }]);
  });

  it('acepta coma decimal, también en archivos separados por punto y coma', () => {
    const a = analyzeHevyCsvLocally(csv(row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '62,5')), null, catalog);
    expect(a.sessions[0].sets[0].weight).toBe(62.5);
    expect(parseCsv('title;weight_kg\nLunes;62,5')).toEqual([{ title: 'Lunes', weight_kg: '62,5' }]);
  });

  it('envía al PC fechas sin ambigüedad', () => {
    const sent = parseCsv(withIsoDates(csv(row('03/25/2026 10:00', 'Press', 0, '60')), 'mdy'))[0];
    expect(sent.start_time).toBe(new Date(2026, 2, 25, 10, 0).toISOString());
    expect(sent.weight_kg).toBe('60');
  });

  it('empareja por nombre o alias completo, no por trozos', () => {
    const list = [
      { id: 'curl', name: 'Curl', aliases: [] },
      { id: 'banca', name: 'Press plano con barra', aliases: ['Press de Banca (Barra)'] },
      { id: 'lateral', name: 'Elevación lateral', aliases: ['Elevaciones laterales'] },
    ];
    expect(matchHevyExercise('Curl femoral', list)).toBeNull();
    expect(matchHevyExercise('PRESS DE BANCA - BARRA', list)).toBe('banca');
    expect(matchHevyExercise('Elevación laterales', list)).toBe('lateral');
    expect(matchHevyExercise('Press', list)).toBeNull();
  });

  it('lista todas las series dudosas, no sólo 40', () => {
    const rows = Array.from({ length: 65 }, (_, i) => row('10 dic 2026, 17:00', 'Mariposa (Pec Deck)', i, '100'));
    const { preview } = analyzeHevyCsvLocally(csv(...rows), null, catalog);
    expect(preview.issues).toHaveLength(65);
  });

  it('reimportar el mismo archivo o uno más nuevo no duplica', async () => {
    const old = row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '60');
    expect((await run(csv(old))).workouts).toHaveLength(1);
    expect((await run(csv(old))).skippedWorkouts).toBe(1);
    // El archivo nuevo pone la sesión reciente arriba y desplaza las filas
    const newer = await run(csv(row('17 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '62,5'), old));
    expect(newer).toMatchObject({ skippedWorkouts: 1 });
    expect(newer.workouts).toHaveLength(1);
    expect(await liveWorkouts()).toHaveLength(2);
    expect(await liveSets()).toHaveLength(2);
  });

  it('reconoce lo importado por versiones anteriores con identificador aleatorio', async () => {
    await upsertSynced<Workout>(db.workouts, 'workouts', 'workouts', {
      routineDayId: null, title: 'Lunes', status: 'finished',
      startedAt: new Date(2026, 11, 10, 17, 0).toISOString(), endedAt: null,
      pausedSeconds: 0, pausedAt: null, energy: null, fatigue: null, difficulty: null, notes: null,
      source: 'hevy_import', importId: null, summary: null,
    });
    const res = await run(csv(row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '60')));
    expect(res).toMatchObject({ workouts: [], skippedWorkouts: 1 });
  });

  it('dos sesiones distintas a la misma hora no se confunden dentro del mismo archivo', async () => {
    const text = csv(
      row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '60', '8', 'normal', 'Pecho'),
      row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '60', '8', 'normal', 'Brazo'),
    );
    expect((await run(text.split('\n').filter((l) => !l.includes('Pecho')).join('\n'))).workouts).toHaveLength(1);
    expect(await run(text)).toMatchObject({ workouts: [expect.any(String)], skippedWorkouts: 1 });
    expect((await liveWorkouts()).map((w) => w.title).sort()).toEqual(['Brazo', 'Pecho']);
    expect(await run(text)).toMatchObject({ workouts: [], skippedWorkouts: 2 });
  });

  it('deshacer borra todo a través de la cola de sincronización y permite volver a importar', async () => {
    const text = csv(row('10 dic 2026, 17:00', 'Press de Banca (Barra)', 0, '60'));
    const first = await run(text);
    const [set] = await liveSets();
    await db.syncOutbox.clear();
    await hevyImportRepo.undo(first);

    expect(await liveWorkouts()).toHaveLength(0);
    expect(await liveSets()).toHaveLength(0);
    const queued = (await db.syncOutbox.toArray()).filter((o) => o.op === 'delete').map((o) => o.entityId);
    expect(queued).toEqual(expect.arrayContaining([first.workouts[0], set.workoutExerciseId, set.id]));

    expect(await run(text)).toMatchObject({ workouts: [], skippedWorkouts: 1 });
    expect((await run(text, { includeDeleted: true })).workouts).toHaveLength(1);
    expect(await liveSets()).toHaveLength(1);
  });

  it('las series toman el tipo de carga del ejercicio y sirven como sesión anterior', async () => {
    const dumbbell = catalog.find((e) => e.loadType === 'dumbbell' && e.weightEntryMode === 'per_hand' && e.laterality === 'bilateral')!;
    await run(csv(row('10 dic 2026, 17:00', dumbbell.name, 0, '20', '10')));
    const [prev] = await workoutRepo.getPreviousExerciseSets(dumbbell.id);
    expect(prev).toMatchObject({
      weightValue: 20, weightUnit: 'kg', loadType: 'dumbbell', weightEntryMode: 'per_hand', effectiveLoadKg: 40, reps: 10,
    });
    expect((await liveWorkouts())[0].summary?.validVolumeKg).toBe(400);
  });

  it('lo dudoso sin revisar queda sin verificar; en libras se conserva la unidad original', async () => {
    const text = csv(
      row('10 dic 2026, 17:00', 'Mariposa (Pec Deck)', 0, '100'),
      row('10 dic 2026, 17:00', 'Mariposa (Pec Deck)', 1, '110'),
      row('10 dic 2026, 17:00', 'Mariposa (Pec Deck)', 2, '120'),
    );
    await run(text, { resolutions: { 'unit-2': 'pending', 'unit-3': 'as_lb', 'unit-4': 'reject' } });
    const sets = (await liveSets()).sort((a, b) => a.position - b.position);
    expect(sets).toHaveLength(2);
    expect(sets[0].verificationStatus).toBe('unverified');
    expect(sets[1]).toMatchObject({ verificationStatus: 'verified', weightValue: 110, weightUnit: 'lb' });
    expect(sets[1].weightKg).toBeCloseTo(49.895, 2);
  });
});
