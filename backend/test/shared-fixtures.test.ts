import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bestRecords, summarizeWorkout } from '../../shared/logic/summary.js';

const fx = JSON.parse(readFileSync(resolve(__dirname, '../../shared/fixtures/summary.cases.json'), 'utf8'));

describe('fixtures compartidas del resumen (shared/fixtures/summary.cases.json)', () => {
  for (const c of fx.cases) {
    it(c.name, () => {
      const s = summarizeWorkout(c.input) as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(c.expect)) expect(s[k], k).toEqual(v);
    });
  }
  it('récords: sin calentamiento, aproximación, fallidas ni no verificadas', () => {
    const r = bestRecords(fx.records.sets);
    for (const e of fx.records.expect) expect(r).toContainEqual(expect.objectContaining(e));
    expect(r.some((x: { setId: string }) => ['r2', 'r3'].includes(x.setId))).toBe(false);
  });
});
