import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseCsv, parseHevyDate } from '../src/domain/hevy/parser.js';
import { setup } from './helpers.js';

const DIR = process.env.HEVY_DIR ?? '';
const WORKOUT = `${DIR}/workout_data.csv`;
const MEASURE = `${DIR}/measurement_data.csv`;
const hasReal = Boolean(DIR) && existsSync(WORKOUT) && existsSync(MEASURE);

const H = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const row = (title: string, start: string, ex: string, idx: number, w: number | string, reps: number, type = 'normal') => `"${title}","${start}","${start.replace(/\d\d$/, '59')}","","${ex}",,"",${idx},"${type}",${w},${reps},,,`;
const synthetic = [
  H,
  row('Lunes', '1 sept 2026, 10:00', 'Press de Banca (Barra)', 0, 60, 10),
  row('Lunes', '1 sept 2026, 10:00', 'Press de Banca (Barra)', 1, 70, 6),
  row('Lunes', '1 sept 2026, 10:00', 'Extensión de tríceps por encima de la cabeza (cable)', 0, 20, 12),
  row('Viernes', '5 sept 2026, 10:00', 'Extensión de tríceps por encima de la cabeza (cable)', 0, 22.5, 10),
  row('Viernes', '5 sept 2026, 10:00', 'Extensión de tríceps por encima de la cabeza (cable)', 1, 217.5, 10),
  row('Viernes', '5 sept 2026, 10:00', 'Mi ejercicio raro', 0, 10, 10),
].join('\n');

describe('parser', () => {
  it('fechas en español a UTC con zona America/Bogota', () => {
    expect(parseHevyDate('11 dic 2026, 17:40', 'America/Bogota')).toBe('2026-12-11T22:40:00.000Z');
    expect(parseHevyDate('14 ago 2026, 00:00', 'America/Bogota')).toBe('2026-08-14T05:00:00.000Z');
    expect(parseHevyDate('xx', 'America/Bogota')).toBeNull();
  });
  it('CSV con comillas y campos vacíos', () => {
    expect(parseCsv('"a","b, c",,3\n"x""y",1,,')).toEqual([['a', 'b, c', '', '3'], ['x"y', '1', '', '']]);
  });
});

describe('importador sintético', () => {
  it('vista previa, sospechosos, confirmación, duplicados y deshacer', async () => {
    const { call } = await setup();
    const p = await call('POST', '/imports/hevy/preview', { workoutCsv: synthetic });
    expect(p.status).toBe(201);
    const prev = p.body.data;
    expect(prev.stats).toMatchObject({ workouts: 2, sets: 6, distinctExercises: 3 });
    const sus = prev.issues.filter((i: { kind: string }) => i.kind === 'suspect_outlier');
    expect(sus.some((i: { message: string }) => i.message.includes('217.5'))).toBe(true);
    // La vista previa no escribe entrenamientos
    expect((await call('GET', '/workouts')).body.data).toHaveLength(0);
    // Re-enviar el mismo archivo reutiliza la vista previa
    expect((await call('POST', '/imports/hevy/preview', { workoutCsv: synthetic })).status).toBe(200);

    const c = await call('POST', `/imports/${prev.id}/commit`);
    expect(c.status).toBe(200);
    expect(c.body.data.stats.committed.workouts).toBe(2);
    expect(c.body.data.stats.committed.suspectSets).toBe(1);
    expect(c.body.data.stats.committed.createdExercises).toBe(1);

    // Récord del tríceps ignora 217.5
    const recs = (await call('GET', '/stats/records')).body.data as Array<{ recordType: string; value: number; exerciseId: string }>;
    const maxW = recs.filter((r) => r.recordType === 'max_weight').map((r) => r.value);
    expect(maxW).toContain(22.5);
    expect(maxW).not.toContain(217.5);
    expect(maxW).toContain(70); // press de banca 70 kg total (incluye barra)

    // Importación duplicada bloqueada
    const dup = await call('POST', '/imports/hevy/preview', { workoutCsv: synthetic });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_IMPORT');

    // Deshacer
    const u = await call('POST', `/imports/${prev.id}/undo`);
    expect(u.body.data.status).toBe('undone');
    expect((await call('GET', '/workouts')).body.data).toHaveLength(0);
    expect((await call('GET', '/stats/records')).body.data).toHaveLength(0);

    // Reimportar tras deshacer no duplica
    const p2 = (await call('POST', '/imports/hevy/preview', { workoutCsv: synthetic })).body.data;
    // Aceptar manualmente el sospechoso esta vez
    const susId = p2.issues.find((i: { kind: string }) => i.kind === 'suspect_outlier').id;
    await call('PUT', `/imports/${p2.id}/mapping`, { issueResolutions: { [susId]: 'reject' } });
    const c2 = await call('POST', `/imports/${p2.id}/commit`);
    expect(c2.body.data.stats.committed.rejectedSets).toBe(1);
    expect((await call('GET', '/workouts')).body.data).toHaveLength(2);
  });

  it('corrige un decimal mal puesto confirmado por el usuario y recalcula récords', async () => {
    const { call, db } = await setup();
    const p = (await call('POST', '/imports/hevy/preview', { workoutCsv: synthetic })).body.data;
    await call('POST', `/imports/${p.id}/commit`);
    const userId = String((db.prepare('SELECT id FROM users').get() as { id: string }).id);
    const { applyCorrections } = await import('../src/domain/hevy/importer.js');
    // Fila 6 del CSV sintético = 217.5 kg
    const done = applyCorrections({ db, userId }, p.id, { '6': { weightValue: 21.75, weightUnit: 'kg', reason: 'decimal' } });
    expect(done).toHaveLength(1);
    expect(applyCorrections({ db, userId }, p.id, { '6': { weightValue: 21.75 } })).toHaveLength(0); // idempotente
    const set = db.prepare("SELECT weight_value, weight_kg, verification_status, notes FROM workout_sets WHERE notes LIKE 'Hevy fila 6:%'").get() as Record<string, unknown>;
    expect(set).toMatchObject({ weight_value: 21.75, weight_kg: 21.75, verification_status: 'verified' });
    expect(String(set.notes)).toContain('217.5 kg → 21.75 kg');
    const recs = (await call('GET', '/stats/records')).body.data as Array<{ recordType: string; value: number }>;
    expect(recs.filter((r) => r.recordType === 'max_weight').map((r) => r.value)).toContain(22.5);
  });
});

describe.skipIf(!hasReal)('importador con los archivos reales de Hevy (sólo lectura)', () => {
  it('verifica cantidades, sospechosos y unidades', async () => {
    const workoutCsv = readFileSync(WORKOUT, 'utf8');
    const measurementCsv = readFileSync(MEASURE, 'utf8');
    const { call } = await setup();
    const p = await call('POST', '/imports/hevy/preview', { workoutCsv, measurementCsv });
    expect(p.status).toBe(201);
    const d = p.body.data;
    expect(d.stats).toMatchObject({ workouts: 41, sets: 704, reps: 6830, distinctExercises: 25, measurements: 1, parseErrors: 0 });
    const issues = d.issues as Array<{ id: string; kind: string; message: string; exerciseName?: string; row: number | null }>;
    const tri = issues.filter((i) => i.kind === 'suspect_outlier' && i.message.includes('217.5'));
    expect(tri).toHaveLength(2);
    expect(tri.every((i) => i.message.includes('2026-08-29'))).toBe(true);
    const unit = issues.filter((i) => i.kind === 'possible_unit_error');
    expect(unit.some((i) => i.exerciseName === 'Vuelos Posteriores (Máquina)')).toBe(true);
    // Press de banca 70 kg NO se marca como libras (barra, no máquina)
    expect(unit.some((i) => i.exerciseName?.startsWith('Press de Banca'))).toBe(false);
    const c = await call('POST', `/imports/${d.id}/commit`);
    expect(c.status).toBe(200);
    expect(c.body.data.stats.committed.workouts).toBe(41);
    expect(c.body.data.stats.committed.sets).toBe(704);
    const m = (await call('GET', '/body-measurements')).body.data;
    expect(m).toHaveLength(1);
    expect(m[0].weightKg).toBe(77);
    expect(m[0].measuredAt.startsWith('2026-08-14')).toBe(true);
    const recs = (await call('GET', '/stats/records')).body.data as Array<{ value: number; recordType: string }>;
    expect(recs.filter((r) => r.recordType === 'max_weight').some((r) => r.value === 217.5)).toBe(false);
  });
});
