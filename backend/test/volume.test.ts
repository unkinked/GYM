import { describe, it, expect } from 'vitest';
import { bestRecords, summarize, totalVolumeKg, type SetLike } from '../src/domain/volume.js';

let n = 0;
const s = (o: Partial<SetLike>): SetLike => ({ id: `s${n++}`, exerciseId: 'e1', setType: 'normal', reps: 10, weightKg: 50, effectiveLoadKg: 50, completed: true, verificationStatus: 'verified', ...o });

describe('volumen', () => {
  it('suma sólo series válidas', () => {
    const sets = [s({}), s({ reps: 8, effectiveLoadKg: 60, weightKg: 60 }), s({ setType: 'failed_attempt', reps: 0, effectiveLoadKg: 100 }), s({ setType: 'warmup', reps: 10, effectiveLoadKg: 20 }), s({ setType: 'skipped', reps: null }), s({ verificationStatus: 'suspect', effectiveLoadKg: 217.5, reps: 10 })];
    expect(totalVolumeKg(sets)).toBe(500 + 480);
  });
  it('intentos fallidos con 0 repeticiones se conservan pero no cuentan', () => {
    const failed = s({ setType: 'failed_attempt', reps: 0, weightKg: 120, effectiveLoadKg: 120 });
    const recs = bestRecords([s({}), failed]);
    expect(recs.find((r) => r.recordType === 'max_weight')?.value).toBe(50);
    const sum = summarize({ startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T11:00:00Z', pausedSeconds: 300, sets: [s({}), failed], plannedSets: 4, previous: null, feelings: { energy: 7, fatigue: 5, difficulty: 6 } });
    expect(sum.failedAttempts).toBe(1);
    expect(sum.completedSets).toBe(1);
    expect(sum.durationSeconds).toBe(3300);
    expect(sum.routineCompliance).toBe(0.25);
  });
  it('series sospechosas no alteran récords', () => {
    const recs = bestRecords([s({ weightKg: 22.5, effectiveLoadKg: 22.5 }), s({ weightKg: 217.5, effectiveLoadKg: 217.5, verificationStatus: 'suspect' })]);
    expect(recs.find((r) => r.recordType === 'max_weight')?.value).toBe(22.5);
  });
  it('compara con sesión equivalente', () => {
    const sum = summarize({ startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T11:00:00Z', pausedSeconds: 0, sets: [s({})], plannedSets: null, previous: { workoutId: 'w0', sets: [s({ reps: 8 })] }, feelings: { energy: null, fatigue: null, difficulty: null } });
    expect(sum.comparison?.volumeDeltaKg).toBe(100);
    expect(sum.comparison?.repsDelta).toBe(2);
  });
  it('en asistidos el récord usa la carga neta, no la asistencia', () => {
    const recs = bestRecords([s({ loadType: 'assisted', weightKg: 25, effectiveLoadKg: 52 }), s({ loadType: 'assisted', weightKg: 10, effectiveLoadKg: 67 })]);
    expect(recs.find((r) => r.recordType === 'max_weight')?.value).toBe(67);
  });
});
