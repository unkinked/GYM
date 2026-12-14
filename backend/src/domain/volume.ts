/**
 * Clasificación de series, volumen y récords: delega en las reglas canónicas compartidas
 * (shared/logic/summary.ts) para que backend y frontend calculen lo mismo.
 */
export {
  bestRecords,
  isEffectiveSet as isWorkingSet,
  isEffectiveSet,
  isValidForStats,
  setRole,
  setVolumeKg,
  summarizeWorkout,
  summarizeWorkout as summarize,
  SUMMARY_RULES_VERSION,
  type RecordCandidate,
  type RecordType,
  type SummarySet as SetLike,
} from '../../../shared/logic/summary.js';
import { setVolumeKg, type SummarySet } from '../../../shared/logic/summary.js';

export function totalVolumeKg(sets: SummarySet[]): number {
  return sets.reduce((a, s) => a + setVolumeKg(s), 0);
}
