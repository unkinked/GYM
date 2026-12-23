import { formatShortDateEs } from './dates';

type Rec = Record<string, unknown>;

const ENTITY_LABELS: Record<string, string> = {
  profiles: 'Perfil', preferences: 'Preferencias', 'body-measurements': 'Medición corporal', 'recovery-logs': 'Bienestar del día',
  'training-phases': 'Etapa', gyms: 'Gimnasio', 'weight-scales': 'Escala de pesos', machines: 'Máquina', 'machine-settings': 'Ajuste de máquina',
  bars: 'Barra', plates: 'Disco', 'dumbbell-racks': 'Mancuernas', exercises: 'Ejercicio', 'exercise-preferences': 'Preferencia de ejercicio',
  routines: 'Rutina', 'routine-days': 'Día de rutina', 'routine-exercises': 'Ejercicio de rutina', workouts: 'Entrenamiento',
  'workout-exercises': 'Ejercicio del entrenamiento', 'workout-sets': 'Serie', 'personal-records': 'Récord',
  'sensation-reports': 'Músculos sentidos', 'app-feedback': 'Sugerencia',
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Nombre', title: 'Título', notes: 'Notas', reps: 'Repeticiones', rir: 'RIR', rpe: 'RPE', weightValue: 'Peso', weightUnit: 'Unidad',
  weightKg: 'Peso (kg)', completed: 'Completada', setType: 'Tipo de serie', durationSeconds: 'Duración (s)', restSeconds: 'Descanso (s)',
  position: 'Orden', status: 'Estado', startedAt: 'Inicio', endedAt: 'Fin', energy: 'Energía', fatigue: 'Fatiga', difficulty: 'Dificultad',
  heightCm: 'Altura (cm)', goal: 'Objetivo', experience: 'Experiencia', targetWeightKg: 'Peso meta (kg)', birthDate: 'Nacimiento',
  weeklyFrequency: 'Días por semana', bodyFatPercent: 'Grasa corporal (%)', waistCm: 'Cintura (cm)', values: 'Pesos', unit: 'Unidad',
  setsMin: 'Series mín.', setsMax: 'Series máx.', repsMin: 'Reps mín.', repsMax: 'Reps máx.', restNormalSeconds: 'Descanso normal (s)',
  restHeavySeconds: 'Descanso pesado (s)', restWarmupSeconds: 'Descanso calentamiento (s)', sleepHours: 'Horas de sueño', deletedAt: 'Borrado',
  machineLevel: 'Nivel', discomfort: 'Molestia', description: 'Descripción', value: 'Valor', achievedAt: 'Fecha', measuredAt: 'Fecha',
};

export const entityLabel = (entity: string): string => ENTITY_LABELS[entity] ?? 'Registro';

/** «Serie · 16,25 kg × 10», «Rutina · Push»: algo que el usuario reconozca, nunca un identificador. */
export function recordLabel(entity: string, data: Rec | null | undefined): string {
  const d = data ?? {};
  const date = d.startedAt ?? d.measuredAt ?? d.date;
  const name = typeof d.name === 'string' ? d.name : typeof d.title === 'string' ? d.title : '';
  const set = entity === 'workout-sets' ? `${d.weightValue ?? '—'} ${d.weightUnit ?? 'kg'} × ${d.reps ?? '—'}` : '';
  return [entityLabel(entity), name || set, typeof date === 'string' ? formatShortDateEs(date) : ''].filter(Boolean).join(' · ');
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'vacío';
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  if (Array.isArray(value)) return value.every((v) => typeof v !== 'object') ? value.join(', ') : `${value.length} elementos`;
  if (typeof value === 'object') return 'otros ajustes';
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}T/.test(text) ? formatShortDateEs(text) : text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

export interface FieldDifference { label: string; phone: string; pc: string }

/** Sólo lo que cambia entre las dos versiones. `others` cuenta los campos técnicos sin nombre propio. */
export function describeDifferences(phone: Rec, pc: Rec): { fields: FieldDifference[]; others: number } {
  const fields: FieldDifference[] = [];
  let others = 0;
  for (const key of Object.keys(phone)) {
    if (['id', 'version', 'createdAt', 'updatedAt', 'userId'].includes(key)) continue;
    if (JSON.stringify(phone[key] ?? null) === JSON.stringify(pc[key] ?? null)) continue;
    const label = FIELD_LABELS[key];
    if (label) fields.push({ label, phone: key === 'deletedAt' ? show(Boolean(phone[key])) : show(phone[key]), pc: key === 'deletedAt' ? show(Boolean(pc[key])) : show(pc[key]) });
    else others++;
  }
  return { fields, others };
}
