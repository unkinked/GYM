/**
 * Plantilla de la rutina personal inicial, transcrita del archivo de texto original del usuario.
 * Se respetan ejercicios, orden, series, repeticiones, alternativas y descansos.
 * `originalText` conserva la línea original para trazabilidad.
 */
import type { DayIntensity } from '../../../shared/types.js';

export interface TemplateItem {
  section: string;
  text: string;
  exercise: string; // slug del catálogo
  alternatives?: string[];
  sets: [number, number];
  reps?: [number, number];
  durationSeconds?: [number, number];
  heavy?: boolean;
  toFailure?: boolean;
  superset?: string;
  active?: boolean;
  inactiveReason?: string;
  notes?: string;
}
export interface TemplateDay {
  weekday: number;
  name: string;
  intensity: DayIntensity;
  notes?: string;
  items: TemplateItem[];
}

export const PERSONAL_TEMPLATE_KEY = 'rutina-personal-inicial-v1';

export const PERSONAL_ROUTINE = {
  name: 'Rutina semanal personal',
  description: 'Objetivo: hipertrofia muscular, aumento de fuerza y mejora física general. Plantilla importada del texto original del usuario.',
  settings: {
    warmupMinutes: { min: 5, max: 10 },
    restNormalSeconds: { min: 60, max: 90 },
    restHeavySeconds: { min: 120, max: 180 },
    rirTarget: { min: 1, max: 2 },
    generalNotes: [
      'Calentar de 5 a 10 minutos antes de entrenar.',
      'Trabajar cerca del fallo muscular, dejando 1 o 2 repeticiones en reserva.',
      'El viernes debe ser de baja intensidad, sin llegar al fallo en todos los ejercicios.',
      'No entrenar todos los ejercicios al fallo.',
    ],
  },
};

export const PERSONAL_DAYS: TemplateDay[] = [
  {
    weekday: 1, name: 'Lunes: pecho y hombro', intensity: 'normal',
    items: [
      { section: 'Pecho', text: 'Press inclinado con barra o mancuernas — 4 series de 8 a 12', exercise: 'press-inclinado-barra', alternatives: ['press-inclinado-mancuernas'], sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Pecho', text: 'Press plano con barra o mancuernas — 3 a 4 series de 8 a 12', exercise: 'press-banca-barra', alternatives: ['press-banca-mancuernas'], sets: [3, 4], reps: [8, 12], heavy: true },
      { section: 'Pecho', text: 'Aperturas en polea, sentado o de pie — 3 series de 12 a 15', exercise: 'aperturas-polea', sets: [3, 3], reps: [12, 15] },
      { section: 'Hombro', text: 'Press militar o press de hombro con mancuernas — 4 series de 8 a 12', exercise: 'press-hombro-mancuernas', alternatives: ['press-militar-barra'], sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Hombro', text: 'Elevaciones laterales — 4 series de 12 a 15', exercise: 'elevaciones-laterales-mancuernas', sets: [4, 4], reps: [12, 15] },
      { section: 'Hombro', text: 'Pajaritos o elevaciones posteriores — 3 series de 12 a 15', exercise: 'pajaritos-mancuernas', alternatives: ['posterior-maquina'], sets: [3, 3], reps: [12, 15] },
    ],
  },
  {
    weekday: 2, name: 'Martes: tríceps, bíceps y antebrazo', intensity: 'normal',
    notes: 'El antebrazo se puede hacer en biserie: curl de muñeca + curl inverso, descansando al final de ambos ejercicios.',
    items: [
      { section: 'Tríceps', text: 'Press francés — 3 a 4 series de 8 a 12', exercise: 'press-frances-barra', alternatives: ['press-frances-mancuernas'], sets: [3, 4], reps: [8, 12] },
      { section: 'Tríceps', text: 'Push down en polea — 4 series de 10 a 15', exercise: 'pushdown-polea', sets: [4, 4], reps: [10, 15] },
      { section: 'Tríceps', text: 'Fondos para tríceps — 3 series de 8 a 12 o al fallo controlado', exercise: 'fondos-triceps', alternatives: ['fondos-asistidos'], sets: [3, 3], reps: [8, 12], toFailure: true, notes: 'O al fallo controlado' },
      { section: 'Bíceps', text: 'Curl en polea — 4 series de 10 a 12', exercise: 'curl-polea', sets: [4, 4], reps: [10, 12] },
      { section: 'Bíceps', text: 'Curl con mancuernas — 3 a 4 series de 8 a 12', exercise: 'curl-mancuernas', sets: [3, 4], reps: [8, 12] },
      { section: 'Bíceps', text: 'Curl martillo — 3 series de 10 a 12', exercise: 'curl-martillo-mancuernas', sets: [3, 3], reps: [10, 12] },
      { section: 'Antebrazo', text: 'Curl de muñeca con barra o mancuerna — 3 series de 15 a 20', exercise: 'curl-muneca-barra', alternatives: ['curl-muneca-mancuerna'], sets: [3, 3], reps: [15, 20], superset: 'antebrazo-A' },
      { section: 'Antebrazo', text: 'Curl inverso o contracciones de antebrazo — 3 series de 12 a 15', exercise: 'curl-inverso-barra-z', alternatives: ['curl-inverso-polea'], sets: [3, 3], reps: [12, 15], superset: 'antebrazo-A' },
    ],
  },
  {
    weekday: 3, name: 'Miércoles: pierna completa', intensity: 'normal',
    items: [
      { section: 'Pierna', text: 'Sentadilla libre o en máquina Smith — 4 series de 8 a 12', exercise: 'sentadilla-barra', alternatives: ['sentadilla-smith'], sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Pierna', text: 'Hip thrust — 4 series de 8 a 12', exercise: 'hip-thrust', sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Pierna', text: 'Peso muerto rumano — 4 series de 8 a 12', exercise: 'peso-muerto-rumano', sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Pierna', text: 'Prensa de pierna — 3 a 4 series de 10 a 15', exercise: 'prensa-pierna', sets: [3, 4], reps: [10, 15], heavy: true },
      { section: 'Pierna', text: 'Extensión de cuádriceps — 3 series de 12 a 15', exercise: 'extension-cuadriceps', sets: [3, 3], reps: [12, 15] },
      { section: 'Pierna', text: 'Curl femoral acostado o sentado — 3 series de 12 a 15', exercise: 'curl-femoral-acostado', alternatives: ['curl-femoral-sentado'], sets: [3, 3], reps: [12, 15] },
      { section: 'Pierna', text: 'Abducción — 3 series de 15 a 20', exercise: 'abduccion-maquina', sets: [3, 3], reps: [15, 20] },
      { section: 'Pierna', text: 'Aducción — 3 series de 15 a 20', exercise: 'aduccion-maquina', sets: [3, 3], reps: [15, 20] },
      { section: 'Pierna', text: 'Elevación de pantorrilla — 4 series de 12 a 20', exercise: 'elevacion-pantorrilla', sets: [4, 4], reps: [12, 20] },
    ],
  },
  {
    weekday: 4, name: 'Jueves: espalda completa y antebrazo', intensity: 'normal',
    items: [
      { section: 'Dorsales', text: 'Jalón al pecho en polea — 4 series de 8 a 12', exercise: 'jalon-pecho-polea', sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Dorsales', text: 'Remo con agarre cerrado o remo en polea baja — 4 series de 8 a 12', exercise: 'remo-polea-baja', sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Espalda alta', text: 'Remo con barra, mancuerna o máquina — 4 series de 8 a 12', exercise: 'remo-barra', alternatives: ['remo-mancuerna', 'remo-maquina'], sets: [4, 4], reps: [8, 12], heavy: true },
      { section: 'Espalda alta', text: 'Face pull o remo alto en polea — 3 series de 12 a 15', exercise: 'face-pull', alternatives: ['remo-alto-polea'], sets: [3, 3], reps: [12, 15] },
      { section: 'Antebrazo', text: 'Curl inverso con barra Z o polea — 3 series de 12 a 15', exercise: 'curl-inverso-barra-z', alternatives: ['curl-inverso-polea'], sets: [3, 3], reps: [12, 15] },
      {
        section: 'Antebrazo', text: 'Farmer walk o caminata con mancuernas pesadas — 3 rondas de 30 a 45 segundos', exercise: 'farmer-walk',
        sets: [3, 3], durationSeconds: [30, 45], active: false, inactiveReason: 'El usuario no desea realizar Farmer Walk (se conserva por trazabilidad).',
      },
      {
        section: 'Antebrazo', text: 'Sustitución de Farmer walk: sostén estático con mancuernas — 3 rondas de 30 a 45 segundos', exercise: 'sosten-estatico-mancuernas',
        alternatives: ['colgarse-barra', 'curl-muneca-inverso'], sets: [3, 3], durationSeconds: [30, 45],
        notes: 'Sustitución de agarre propuesta por el sistema (mismo formato por tiempo, sin desplazamiento). Editable.',
      },
    ],
  },
  {
    weekday: 5, name: 'Viernes: pecho, hombro y tríceps (baja intensidad)', intensity: 'light',
    notes: 'Baja intensidad, sin llegar al fallo en todos los ejercicios. Debe sentirse más liviano que el lunes y martes.',
    items: [
      { section: 'Pecho', text: 'Press inclinado con mancuernas liviano — 3 series de 10 a 12', exercise: 'press-inclinado-mancuernas', sets: [3, 3], reps: [10, 12] },
      { section: 'Pecho', text: 'Aperturas en polea o máquina peck deck — 3 series de 12 a 15', exercise: 'aperturas-polea', alternatives: ['peck-deck'], sets: [3, 3], reps: [12, 15] },
      { section: 'Hombro', text: 'Elevaciones laterales — 3 series de 12 a 15', exercise: 'elevaciones-laterales-mancuernas', sets: [3, 3], reps: [12, 15] },
      { section: 'Hombro', text: 'Pajaritos o posterior en máquina — 3 series de 12 a 15', exercise: 'pajaritos-mancuernas', alternatives: ['posterior-maquina'], sets: [3, 3], reps: [12, 15] },
      { section: 'Tríceps', text: 'Push down en polea — 3 series de 12 a 15', exercise: 'pushdown-polea', sets: [3, 3], reps: [12, 15] },
      { section: 'Tríceps', text: 'Extensión de tríceps por encima de la cabeza — 3 series de 10 a 12', exercise: 'extension-triceps-overhead-polea', alternatives: ['extension-triceps-overhead-mancuerna'], sets: [3, 3], reps: [10, 12] },
    ],
  },
  {
    weekday: 6, name: 'Sábado: descanso o cardio suave (opcional)', intensity: 'optional',
    notes: 'Opcional: caminata suave, bicicleta suave, movilidad o estiramientos. Duración recomendada 20 a 30 minutos.',
    items: [
      { section: 'Opcional', text: 'Caminata suave — 20 a 30 minutos', exercise: 'caminata', alternatives: ['bicicleta', 'movilidad', 'estiramientos'], sets: [1, 1], durationSeconds: [1200, 1800] },
    ],
  },
  { weekday: 7, name: 'Domingo: descanso', intensity: 'rest', notes: 'Día de recuperación completa.', items: [] },
];
