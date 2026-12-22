import type { PersonalRecord } from '@/types/api';
import { formatWeight } from './weights';

type RecordType = PersonalRecord['recordType'];

const LABELS: Record<RecordType, string> = {
  max_weight: 'Peso máximo',
  max_reps: 'Repeticiones máximas',
  max_volume_set: 'Volumen en serie',
  est_1rm: '1RM estimado',
};

export const recordLabel = (type: RecordType): string => LABELS[type] ?? 'Récord';

/** Los récords de repeticiones se guardan como número de reps; el resto, en kg. */
export const formatRecordValue = (type: RecordType, value: number): string =>
  `${formatWeight(value, 2)} ${type === 'max_reps' ? 'reps' : 'kg'}`;
