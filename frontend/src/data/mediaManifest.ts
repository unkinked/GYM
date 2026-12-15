import { SEED_IDS } from '@/persistence/seedData';

export type MediaContentType = 'video_mp4' | 'video_webm' | 'phase_sequence' | 'anatomy_only';
export type MediaAvailability = 'bundled_offline' | 'cached_local' | 'downloadable' | 'anatomy_fallback';
export type MediaReviewStatus = 'visual_reviewed' | 'pending_review' | 'biomechanics_verified';

export interface MediaPhaseFrame {
  label: string;
  caption: string;
  uri: string;
}

export interface MediaAngleVariant {
  angle: 'front_3_4' | 'rear_3_4' | 'side' | 'front';
  label: string;
  uri: string;
}

export interface MediaManifestEntry {
  id: string;
  targetKind: 'exercise' | 'warmup' | 'cooldown';
  /** UUID compartido de ejercicio (para targetKind === 'exercise'). */
  exerciseId?: string;
  /** Slugs de movimientos de movilidad/calentamiento compatibles. */
  movementSlugs?: string[];
  /** Slugs de respaldo para coincidencia por patrón o variantes equivalentes. */
  aliasExerciseIds?: string[];
  title: string;
  contentType: MediaContentType;
  /** URI principal (animación WebP en bucle o video MP4/WebM cuando exista). */
  uri: string;
  /** Ángulos adicionales reales (solo cuando existen archivos distintos). */
  angles?: MediaAngleVariant[];
  /** Fotogramas clave de la secuencia (Inicio / Medio / Final). */
  phases?: MediaPhaseFrame[];
  thumbnailUri: string;
  durationSeconds: number;
  angle: 'front_3_4' | 'rear_3_4' | 'side' | 'front';
  resolution: string;
  sizeBytes: number;
  author: string;
  license: string;
  attribution?: string | null;
  source: string;
  sourceUrl?: string | null;
  availability: MediaAvailability;
  reviewStatus: MediaReviewStatus;
  version: number;
  integrityHash?: string | null;
}

export interface RoutineMediaCoverageItem {
  exerciseId: string;
  slug: string;
  name: string;
  days: string[];
  muscleGroup: string;
  /** Conciliado con shared/RC3_MEDIA_COVERAGE.json: 31 principales activos + 7 variantes/sustituciones. */
  category: 'principal' | 'variante' | 'sustitucion';
  excluded?: boolean;
}

const X = SEED_IDS.exercises;

/**
 * Cobertura exacta y deduplicada conciliada por UUID con shared/RC3_MEDIA_COVERAGE.json:
 * - 31 ejercicios principales activos (Lunes–Sábado, Farmer Walk excluido).
 * - 7 variantes/sustituciones prioritarias de la rutina semanal.
 */
export const ROUTINE_MEDIA_COVERAGE: RoutineMediaCoverageItem[] = [
  // Lunes & Viernes — Pecho
  { exerciseId: X.pressInclinadoBarra, slug: 'press-inclinado-barra', name: 'Press inclinado con barra', days: ['Lunes'], muscleGroup: 'Pecho', category: 'principal' },
  { exerciseId: X.pressInclinadoMancuernas, slug: 'press-inclinado-mancuernas', name: 'Press inclinado con mancuernas', days: ['Viernes'], muscleGroup: 'Pecho', category: 'principal' },
  { exerciseId: X.pressPlanoBarra, slug: 'press-banca-barra', name: 'Press de banca con barra', days: ['Lunes'], muscleGroup: 'Pecho', category: 'principal' },
  { exerciseId: X.pressPlanoMancuernas, slug: 'press-banca-mancuernas', name: 'Press de banca con mancuernas', days: ['Lunes'], muscleGroup: 'Pecho', category: 'sustitucion' },
  { exerciseId: X.aperturasPolea, slug: 'aperturas-polea', name: 'Aperturas en polea', days: ['Lunes', 'Viernes'], muscleGroup: 'Pecho', category: 'principal' },
  { exerciseId: X.pecDeck, slug: 'peck-deck', name: 'Mariposa (Pec Deck)', days: ['Viernes'], muscleGroup: 'Pecho', category: 'sustitucion' },
  // Lunes & Viernes — Hombro
  { exerciseId: X.pressMilitarBarra, slug: 'press-militar-barra', name: 'Press militar con barra', days: ['Lunes'], muscleGroup: 'Hombro', category: 'sustitucion' },
  { exerciseId: X.pressMilitarMancuernas, slug: 'press-hombro-mancuernas', name: 'Press de hombro con mancuernas', days: ['Lunes'], muscleGroup: 'Hombro', category: 'principal' },
  { exerciseId: X.elevacionesLaterales, slug: 'elevaciones-laterales-mancuernas', name: 'Elevaciones laterales con mancuernas', days: ['Lunes', 'Viernes'], muscleGroup: 'Hombro', category: 'principal' },
  { exerciseId: X.elevacionesLateralesPolea, slug: 'elevaciones-laterales-polea', name: 'Elevación lateral en polea', days: ['Lunes', 'Viernes'], muscleGroup: 'Hombro', category: 'sustitucion' },
  { exerciseId: X.pajaritosPosteriores, slug: 'pajaritos-mancuernas', name: 'Pajaritos con mancuernas', days: ['Lunes', 'Viernes'], muscleGroup: 'Hombro', category: 'principal' },
  { exerciseId: X.posteriorMaquina, slug: 'posterior-maquina', name: 'Vuelos posteriores en máquina', days: ['Viernes'], muscleGroup: 'Hombro', category: 'sustitucion' },
  // Martes & Viernes — Tríceps
  { exerciseId: X.pressFrances, slug: 'press-frances-barra', name: 'Press francés con barra', days: ['Martes'], muscleGroup: 'Tríceps', category: 'principal' },
  { exerciseId: X.pushDownPolea, slug: 'pushdown-polea', name: 'Push down en polea', days: ['Martes', 'Viernes'], muscleGroup: 'Tríceps', category: 'principal' },
  { exerciseId: X.fondosTriceps, slug: 'fondos-triceps', name: 'Fondos para tríceps', days: ['Martes'], muscleGroup: 'Tríceps', category: 'principal' },
  { exerciseId: X.extensionTricepsCabeza, slug: 'extension-triceps-overhead-polea', name: 'Extensión de tríceps sobre la cabeza en polea', days: ['Viernes'], muscleGroup: 'Tríceps', category: 'principal' },
  // Martes & Jueves — Bíceps y Antebrazo
  { exerciseId: X.curlPolea, slug: 'curl-polea', name: 'Curl de bíceps en polea', days: ['Martes'], muscleGroup: 'Bíceps', category: 'principal' },
  { exerciseId: X.curlMancuernas, slug: 'curl-mancuernas', name: 'Curl con mancuernas', days: ['Martes'], muscleGroup: 'Bíceps', category: 'principal' },
  { exerciseId: X.curlMartillo, slug: 'curl-martillo-mancuernas', name: 'Curl martillo con mancuernas', days: ['Martes'], muscleGroup: 'Bíceps', category: 'principal' },
  { exerciseId: X.curlMuneca, slug: 'curl-muneca-barra', name: 'Curl de muñeca con barra', days: ['Martes'], muscleGroup: 'Antebrazo', category: 'principal' },
  { exerciseId: X.curlInverso, slug: 'curl-inverso-barra-z', name: 'Curl inverso con barra Z', days: ['Martes', 'Jueves'], muscleGroup: 'Antebrazo', category: 'principal' },
  { exerciseId: X.sostenEstaticoMancuernas, slug: 'sosten-estatico-mancuernas', name: 'Sostén estático con mancuernas (agarre)', days: ['Jueves'], muscleGroup: 'Antebrazo', category: 'principal' },
  // Miércoles — Pierna completa
  { exerciseId: X.sentadillaLibre, slug: 'sentadilla-barra', name: 'Sentadilla libre con barra', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.sentadillaSmith, slug: 'sentadilla-smith', name: 'Sentadilla en máquina Smith', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'variante' },
  { exerciseId: X.hipThrust, slug: 'hip-thrust', name: 'Hip thrust', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.pesoMuertoRumano, slug: 'peso-muerto-rumano', name: 'Peso muerto rumano', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.prensaPierna, slug: 'prensa-pierna', name: 'Prensa de pierna', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.extensionCuadriceps, slug: 'extension-cuadriceps', name: 'Extensión de cuádriceps', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.curlFemoral, slug: 'curl-femoral-acostado', name: 'Curl femoral acostado', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.abduccionCadera, slug: 'abduccion-maquina', name: 'Abducción de cadera en máquina', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.aduccionCadera, slug: 'aduccion-maquina', name: 'Aducción de cadera en máquina', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  { exerciseId: X.elevacionPantorrilla, slug: 'elevacion-pantorrilla', name: 'Elevación de pantorrilla', days: ['Miércoles'], muscleGroup: 'Pierna', category: 'principal' },
  // Jueves — Espalda
  { exerciseId: X.jalonPecho, slug: 'jalon-pecho-polea', name: 'Jalón al pecho en polea', days: ['Jueves'], muscleGroup: 'Espalda', category: 'principal' },
  { exerciseId: X.remoPoleaBaja, slug: 'remo-polea-baja', name: 'Remo sentado en polea baja (agarre cerrado)', days: ['Jueves'], muscleGroup: 'Espalda', category: 'principal' },
  { exerciseId: X.remoBarra, slug: 'remo-barra', name: 'Remo con barra', days: ['Jueves'], muscleGroup: 'Espalda', category: 'principal' },
  { exerciseId: X.remoMaquina, slug: 'remo-maquina', name: 'Remo en máquina', days: ['Jueves'], muscleGroup: 'Espalda', category: 'sustitucion' },
  { exerciseId: X.facePull, slug: 'face-pull', name: 'Face pull', days: ['Jueves'], muscleGroup: 'Espalda', category: 'principal' },
  // Sábado — Cardio opcional
  { exerciseId: X.caminataInclinada, slug: 'caminata', name: 'Caminata suave', days: ['Sábado'], muscleGroup: 'Cardio', category: 'principal' },
];

export const ACTIVE_PRINCIPAL_COVERAGE = ROUTINE_MEDIA_COVERAGE.filter(
  (item) => item.category === 'principal',
);

/**
 * Manifiesto real y verificable de recursos multimedia empaquetados offline en la APK.
 * Nota honesta: contiene 5 secuencias ilustradas de 3 fases para ejercicios y 2 para calentamientos
 * (contentType: 'phase_sequence'), 0 videos MP4 empaquetados; los videos MP4/WebM del servidor
 * personal del PC se descargan y almacenan de forma persistente mediante mediaService.
 */
export const MEDIA_MANIFEST: MediaManifestEntry[] = [
  {
    id: 'ex-press-inclinado-mancuernas',
    targetKind: 'exercise',
    exerciseId: X.pressInclinadoMancuernas,
    aliasExerciseIds: [X.pressInclinadoBarra],
    title: 'Press inclinado con mancuernas',
    contentType: 'phase_sequence',
    uri: '/media/exercises/press-inclinado-mancuernas/sequence.webp',
    phases: [
      {
        label: 'Posición inicial',
        caption: 'Banco a 30°–40°, escápulas retraídas y mancuernas alineadas con el pectoral superior.',
        uri: '/media/exercises/press-inclinado-mancuernas/phase-1.webp',
      },
      {
        label: 'Fase excéntrica',
        caption: 'Descenso controlado manteniendo codos a ~45° respecto al torso.',
        uri: '/media/exercises/press-inclinado-mancuernas/phase-2.webp',
      },
      {
        label: 'Posición final',
        caption: 'Empuje vertical estable sin perder la retracción escapular.',
        uri: '/media/exercises/press-inclinado-mancuernas/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/press-inclinado-mancuernas.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 86732,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'ex-press-plano-barra',
    targetKind: 'exercise',
    exerciseId: X.pressPlanoBarra,
    aliasExerciseIds: [X.pressPlanoMancuernas],
    title: 'Press plano con barra',
    contentType: 'phase_sequence',
    uri: '/media/exercises/press-plano-barra/sequence.webp',
    phases: [
      {
        label: 'Posición inicial',
        caption: 'Pies firmes, glúteos apoyados y barra bloqueada sobre la línea del pecho.',
        uri: '/media/exercises/press-plano-barra/phase-1.webp',
      },
      {
        label: 'Punto más bajo',
        caption: 'Barra controlada hacia la línea media del pectoral con codos a ~45°.',
        uri: '/media/exercises/press-plano-barra/phase-2.webp',
      },
      {
        label: 'Extensión final',
        caption: 'Empuje firme y trayectoria constante hasta la extensión controlada.',
        uri: '/media/exercises/press-plano-barra/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/press-plano-barra.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 74752,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'ex-press-hombro-mancuernas',
    targetKind: 'exercise',
    exerciseId: X.pressMilitarMancuernas,
    aliasExerciseIds: [X.pressMilitarBarra],
    title: 'Press de hombro con mancuernas',
    contentType: 'phase_sequence',
    uri: '/media/exercises/press-hombro-mancuernas/sequence.webp',
    phases: [
      {
        label: 'Posición inicial',
        caption: 'Espalda estable, muñecas alineadas sobre los codos en el plano escapular.',
        uri: '/media/exercises/press-hombro-mancuernas/phase-1.webp',
      },
      {
        label: 'Recorrido medio',
        caption: 'Empuje fluido manteniendo el core firme sin arquear en exceso la lumbar.',
        uri: '/media/exercises/press-hombro-mancuernas/phase-2.webp',
      },
      {
        label: 'Posición final',
        caption: 'Extensión controlada sobre la cabeza sin chocar las mancuernas.',
        uri: '/media/exercises/press-hombro-mancuernas/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/press-hombro-mancuernas.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 93388,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'ex-elevaciones-laterales',
    targetKind: 'exercise',
    exerciseId: X.elevacionesLaterales,
    aliasExerciseIds: [X.elevacionesLateralesPolea],
    title: 'Elevaciones laterales con mancuernas',
    contentType: 'phase_sequence',
    uri: '/media/exercises/elevaciones-laterales/sequence.webp',
    phases: [
      {
        label: 'Posición inicial',
        caption: 'Torso estable y mancuernas a los costados con ligera flexión de codos.',
        uri: '/media/exercises/elevaciones-laterales/phase-1.webp',
      },
      {
        label: 'Elevación media',
        caption: 'Eleva en el plano escapular dirigiendo el movimiento desde los codos.',
        uri: '/media/exercises/elevaciones-laterales/phase-2.webp',
      },
      {
        label: 'Máxima contracción',
        caption: 'Llega a la altura de los hombros sin encoger el trapecio superior.',
        uri: '/media/exercises/elevaciones-laterales/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/elevaciones-laterales.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 73728,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'ex-jalon-pecho',
    targetKind: 'exercise',
    exerciseId: X.jalonPecho,
    aliasExerciseIds: [X.dominadas],
    title: 'Jalón al pecho en polea',
    contentType: 'phase_sequence',
    uri: '/media/exercises/jalon-pecho/sequence.webp',
    phases: [
      {
        label: 'Estiramiento inicial',
        caption: 'Muslos firmes bajo los rodillos y brazos extendidos estirando dorsales.',
        uri: '/media/exercises/jalon-pecho/phase-1.webp',
      },
      {
        label: 'Tracción media',
        caption: 'Deprime escápulas y dirige los codos hacia abajo y ligeramente hacia delante.',
        uri: '/media/exercises/jalon-pecho/phase-2.webp',
      },
      {
        label: 'Contracción final',
        caption: 'Lleva la barra a la parte superior del pecho con el pecho erguido.',
        uri: '/media/exercises/jalon-pecho/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/jalon-pecho.webp',
    durationSeconds: 3.4,
    angle: 'rear_3_4',
    resolution: '480x768',
    sizeBytes: 98816,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'wu-shoulder-circles',
    targetKind: 'warmup',
    movementSlugs: ['wu-shoulder-circles', 'arm-swings', 'wall-slides', 'wu-scap-control', 'wu-band-pull'],
    title: 'Círculos de hombros y movilidad escapular',
    contentType: 'phase_sequence',
    uri: '/media/warmups/wu-shoulder-circles/sequence.webp',
    phases: [
      {
        label: 'Elevación frontal',
        caption: 'Sube los brazos con control manteniendo el cuello relajado.',
        uri: '/media/warmups/wu-shoulder-circles/phase-1.webp',
      },
      {
        label: 'Apertura lateral',
        caption: 'Abre amplio a la altura de los hombros movilizando la articulación.',
        uri: '/media/warmups/wu-shoulder-circles/phase-2.webp',
      },
      {
        label: 'Retracción posterior',
        caption: 'Rota hacia atrás acercando suavemente las escápulas sin forzar.',
        uri: '/media/warmups/wu-shoulder-circles/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/wu-shoulder-circles.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 80998,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
  {
    id: 'wu-hip-mobility',
    targetKind: 'warmup',
    movementSlugs: [
      'wu-hip-opener',
      'wu-hip-mobility',
      'wu-leg-swing',
      'wu-squat-pry',
      'wu-lunge-reach',
      'wu-bodyweight-squat',
      'wu-ankle-mob',
      'hip-circles',
      'leg-swings',
      'glute-bridge',
      'general-march',
    ],
    title: 'Movilidad dinámica de cadera y piernas',
    contentType: 'phase_sequence',
    uri: '/media/warmups/wu-hip-mobility/sequence.webp',
    phases: [
      {
        label: 'Paso activo',
        caption: 'Inicia de pie con tronco erguido y da una zancada controlada hacia delante.',
        uri: '/media/warmups/wu-hip-mobility/phase-1.webp',
      },
      {
        label: 'Apertura de cadera',
        caption: 'Desciende en zancada profunda apoyando las manos para movilizar cadera y tobillo.',
        uri: '/media/warmups/wu-hip-mobility/phase-2.webp',
      },
      {
        label: 'Rotación torácica',
        caption: 'Abre el pecho elevando el brazo del lado adelantado acompañando con la mirada.',
        uri: '/media/warmups/wu-hip-mobility/phase-3.webp',
      },
    ],
    thumbnailUri: '/media/thumbnails/wu-hip-mobility.webp',
    durationSeconds: 3.4,
    angle: 'front_3_4',
    resolution: '480x768',
    sizeBytes: 71372,
    author: 'TRUE Gym Studio',
    license: 'TRUE-Gym-Original',
    source: 'local-bundled',
    availability: 'bundled_offline',
    reviewStatus: 'visual_reviewed',
    version: 1,
    integrityHash: null,
  },
];

export function findExerciseMedia(
  exerciseId: string | undefined | null,
): { entry: MediaManifestEntry; exactMatch: boolean } | null {
  if (!exerciseId) return null;
  const exact = MEDIA_MANIFEST.find(
    (m) => m.targetKind === 'exercise' && m.exerciseId === exerciseId,
  );
  if (exact) return { entry: exact, exactMatch: true };
  return null;
}

export function findWarmupMedia(movementSlug: string | undefined | null): {
  entry: MediaManifestEntry;
  exactMatch: boolean;
} | null {
  if (!movementSlug) return null;
  const exact = MEDIA_MANIFEST.find(
    (m) => m.targetKind !== 'exercise' && m.movementSlugs?.[0] === movementSlug,
  );
  if (exact) return { entry: exact, exactMatch: true };
  const related = MEDIA_MANIFEST.find(
    (m) => m.targetKind !== 'exercise' && m.movementSlugs?.includes(movementSlug),
  );
  if (related) return { entry: related, exactMatch: false };
  return null;
}

export function getBundledMediaStats() {
  const exercises = MEDIA_MANIFEST.filter((m) => m.targetKind === 'exercise');
  const warmups = MEDIA_MANIFEST.filter((m) => m.targetKind === 'warmup');
  const cooldowns = MEDIA_MANIFEST.filter((m) => m.targetKind === 'cooldown');
  const totalBytes = MEDIA_MANIFEST.reduce((acc, m) => acc + m.sizeBytes, 0);
  return {
    totalItems: MEDIA_MANIFEST.length,
    exerciseSequences: exercises.length,
    warmupSequences: warmups.length,
    cooldownSequences: cooldowns.length,
    mp4Videos: MEDIA_MANIFEST.filter((m) => m.contentType === 'video_mp4').length,
    totalBytes,
  };
}
