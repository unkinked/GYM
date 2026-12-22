import type {
  Bar,
  Equipment,
  Exercise,
  ExerciseMuscle,
  ExercisePreference,
  ExerciseSubstitution,
  Gym,
  Machine,
  Muscle,
  Plate,
  Preferences,
  Routine,
  RoutineDay,
  RoutineExercise,
  WeightScale,
} from '@/types/api';
import { db } from './db';
import { storageService } from '@/services/storageService';
import { nowIso, generateUUID } from '@/utils/uuid';
import type { Resource } from '@/types/api';

async function queueTemplate(entity: Resource, rows: {id:string; updatedAt:string}[]) {
  // Los UUID del catálogo común ya existen en el PC. Enviar solo extensiones locales, el gimnasio y la rutina.
  await db.syncOutbox.bulkPut(rows.filter(row=>/^(?:[123]0|4\d)000000-0000-4000-8000-/.test(row.id) || entity.startsWith('routine')).map(row => ({
    opId: generateUUID(), entity, entityId: row.id, baseVersion: null,
    op: 'upsert' as const, data: {...row}, clientUpdatedAt: row.updatedAt,
    attempts: 0, lastError: null, createdAt: row.updatedAt,
  })));
}

const SEED_VERSION = '2026-12-14-v1';

// UUIDs deterministas para semillas offline (evita duplicados entre inicializaciones)
export const SEED_IDS = {
  muscles: {
    pecho: '488cd473-c1b5-4e48-9062-492ecca308aa',
    hombro: '10000000-0000-4000-8000-000000000002',
    triceps: '5a185ff3-aee9-4955-9956-100e4d76b692',
    biceps: '02221c79-7176-4de8-9a89-45a71bedfc7f',
    antebrazo: '10000000-0000-4000-8000-000000000005',
    espalda: '10000000-0000-4000-8000-000000000006',
    cuadriceps: 'cfc20c1f-3393-49b8-b992-eeb8716a369e',
    femorales: '10000000-0000-4000-8000-000000000008',
    gluteos: '2c28bae1-3adc-4d7c-9fb0-a5361c43b731',
    pantorrillas: 'de821263-1858-449f-b3d3-b2c71e728bb2',
    abductores: 'efb838ff-2b6e-48d3-8e46-06f279398311',
    aductores: 'ca06f6b0-08c1-470f-91a5-ece78f17ad17',
    core: '10000000-0000-4000-8000-000000000013',
    cardio: '10000000-0000-4000-8000-000000000014',
  },
  equipment: {
    barra: '00d060c5-8047-4394-808d-671e3ce3c7af',
    mancuernas: 'fa66584f-fa43-4e0c-9bb5-c9472b4eb6de',
    polea: '1bd89bf0-b694-426b-85a1-5c6fc4052d6f',
    maquina_placas: '20000000-0000-4000-8000-000000000004',
    maquina_discos: '20000000-0000-4000-8000-000000000005',
    smith: '20000000-0000-4000-8000-000000000006',
    peso_corporal: 'fba5a9bc-3d30-4c0e-a6c8-cebcad0571fd',
    cardio: '20000000-0000-4000-8000-000000000008',
  },
  exercises: {
    pressInclinadoMancuernas: 'db305d9d-8507-4b6b-8712-e020d319f5bc',
    pressInclinadoBarra: '57156847-2477-4d70-a5e3-bf5171b11ae9',
    pressPlanoBarra: 'ec97a970-ba17-4a36-a8ec-2f8dfb343588',
    pressPlanoMancuernas: '7e8e5ef9-088b-4d80-9008-f95ebb063947',
    aperturasPolea: '68c00ea0-4da8-47be-a3e6-23a6f704f597',
    pecDeck: '142037f8-2067-4a69-ae91-1e154373e2c3',
    pressMilitarMancuernas: '657e65c4-2324-4630-a670-4cf332f4f1e4',
    pressMilitarBarra: 'bcbe1c9e-8fe4-450d-ba72-56e6f8165cf2',
    elevacionesLaterales: '2f252397-f08b-4e62-bb3d-f9afe11e01a9',
    elevacionesLateralesPolea: '94e1080b-ddd1-46df-935f-3f192c5125ed',
    pajaritosPosteriores: '0da592f6-55fe-4c6c-a3ed-3b5a690dc7d2',
    posteriorMaquina: '4d3299a1-9025-45c7-a564-9b4db7a9aead',
    pressFrances: '5f0e3bd3-a9e3-4ce9-a41a-2e25d20a6f1c',
    pushDownPolea: 'a226ac21-dd90-4e3c-9d85-7ad2b05d9207',
    fondosTriceps: '99b7eb33-852f-4a62-8031-ab5a0ca00532',
    extensionTricepsCabeza: 'f1a72a62-8517-414a-a600-a36c54c7f7d7',
    curlPolea: '32a7a21d-170a-40f0-b790-c2e9cec512ab',
    curlMancuernas: '44324785-bc6c-4168-9028-f6b38e6e555c',
    curlMartillo: '55493769-9884-435a-9bfa-4adc96355d80',
    curlPredicador: '30000000-0000-4000-8000-000000000020',
    curlMuneca: 'a892db05-b618-4b01-a3db-045e838efe37',
    curlInverso: '5e754c47-9a2a-47ef-98e0-1f2406b3f624',
    farmerWalk: 'fef19f93-6aba-4bb7-8469-bc9768b9ff01',
    sostenEstaticoMancuernas: '165194f4-76d3-4aab-8c0f-e96fcfd984ec',
    sentadillaLibre: 'a8011433-e425-45c4-b517-80e7ba22b182',
    sentadillaSmith: '82698af9-eefe-4593-ba2c-121fc8e39e58',
    hipThrust: 'fffb438e-afde-463b-b3db-eb24fc18b796',
    pesoMuertoRumano: 'c909b72a-9dc0-4b35-8940-9c080b6dd0e7',
    prensaPierna: 'e23ff908-481e-4953-8569-873a0916aced',
    extensionCuadriceps: '87f972d0-4895-4fca-88b1-c368a5923b9f',
    curlFemoral: '9eac98b5-5a17-47da-8c2d-e7ff2a76c94a',
    abduccionCadera: '38933c7e-a42b-47dd-8468-7bf6b0e9705c',
    aduccionCadera: 'e6b3bc05-e81d-42a9-94a6-e3688f7a5e3e',
    elevacionPantorrilla: '1db519c0-de6f-42d6-8cb8-500303d72c37',
    jalonPecho: 'a2cb53fb-3ca0-4f45-b541-7ca8b65e383b',
    dominadas: '30000000-0000-4000-8000-000000000035',
    remoPoleaBaja: '06fb3737-4ac1-41ed-9ca6-cec86ce30b0d',
    remoBarra: 'c0e83399-8bac-4f91-91c9-488000998dac',
    remoMaquina: '3e09266c-e217-4a53-bad3-73eda1da722b',
    facePull: '83a32355-965a-4785-b0a6-1812acfcb50e',
    caminataInclinada: '72ec2ec1-5202-47ce-bcce-67bc1297a8b4',
    movilidadEstiramientos: '30000000-0000-4000-8000-000000000041',
  },
  gym: '40000000-0000-4000-8000-000000000001',
  scales: {
    lbTower15: '41000000-0000-4000-8000-000000000001',
    kgTower5: '41000000-0000-4000-8000-000000000002',
    levels: '41000000-0000-4000-8000-000000000003',
    kgPerHandle: '41000000-0000-4000-8000-000000000004',
  },
  routinePersonal: '50000000-0000-4000-8000-000000000001',
  days: {
    lunes: '51000000-0000-4000-8000-000000000001',
    martes: '51000000-0000-4000-8000-000000000002',
    miercoles: '51000000-0000-4000-8000-000000000003',
    jueves: '51000000-0000-4000-8000-000000000004',
    viernes: '51000000-0000-4000-8000-000000000005',
    sabado: '51000000-0000-4000-8000-000000000006',
    domingo: '51000000-0000-4000-8000-000000000007',
  },
} as const;

function base(id: string, ts: string) {
  return { id, version: 1, createdAt: ts, updatedAt: ts, deletedAt: null };
}

export function buildSeedMuscles(ts: string): Muscle[] {
  const m = SEED_IDS.muscles;
  const rows: Array<[string, string, string, string]> = [
    [m.pecho, 'pecho', 'Pecho', 'Tren superior'],
    [m.hombro, 'hombro', 'Hombro', 'Tren superior'],
    [m.triceps, 'triceps', 'Tríceps', 'Brazos'],
    [m.biceps, 'biceps', 'Bíceps', 'Brazos'],
    [m.antebrazo, 'antebrazo', 'Antebrazo', 'Brazos'],
    [m.espalda, 'espalda', 'Espalda', 'Tren superior'],
    [m.cuadriceps, 'cuadriceps', 'Cuádriceps', 'Tren inferior'],
    [m.femorales, 'femorales', 'Femorales', 'Tren inferior'],
    [m.gluteos, 'gluteos', 'Glúteos', 'Tren inferior'],
    [m.pantorrillas, 'pantorrillas', 'Pantorrillas', 'Tren inferior'],
    [m.abductores, 'abductores', 'Abductores', 'Tren inferior'],
    [m.aductores, 'aductores', 'Aductores', 'Tren inferior'],
    [m.core, 'core', 'Core', 'Zona media'],
    [m.cardio, 'cardio', 'Cardio y Movilidad', 'General'],
  ];
  return rows.map(([id, slug, name, region]) => ({ ...base(id, ts), slug, name, region }));
}

export function buildSeedEquipment(ts: string): Equipment[] {
  const e = SEED_IDS.equipment;
  const rows: Array<[string, string, string]> = [
    [e.barra, 'barra', 'Barra'],
    [e.mancuernas, 'mancuernas', 'Mancuernas'],
    [e.polea, 'polea', 'Polea / Cables'],
    [e.maquina_placas, 'maquina_placas', 'Máquina de placas'],
    [e.maquina_discos, 'maquina_discos', 'Máquina de discos'],
    [e.smith, 'smith', 'Máquina Smith'],
    [e.peso_corporal, 'peso_corporal', 'Peso corporal'],
    [e.cardio, 'cardio', 'Cardio / Movilidad'],
  ];
  return rows.map(([id, slug, name]) => ({ ...base(id, ts), slug, name }));
}

export function buildSeedExercises(ts: string): Exercise[] {
  const M = SEED_IDS.muscles;
  const E = SEED_IDS.equipment;
  const X = SEED_IDS.exercises;

  const makeEx = (
    id: string,
    name: string,
    primaryMuscleId: string,
    equipmentId: string,
    loadType: Exercise['loadType'],
    weightEntryMode: Exercise['weightEntryMode'],
    aliases: string[],
    instructions: Exercise['instructions'],
    options?: Partial<Pick<Exercise, 'laterality' | 'trackingMode' | 'movementPattern'>>,
  ): Exercise => ({
    ...base(id, ts),
    name,
    aliases,
    illustrationUrl: null,
    primaryMuscleId,
    equipmentId,
    loadType,
    laterality: options?.laterality ?? 'bilateral',
    weightEntryMode,
    trackingMode: options?.trackingMode ?? 'weight_reps',
    movementPattern: options?.movementPattern ?? null,
    instructions,
    contentStatus: 'pending',
    source: 'seed',
    externalId: null,
    isCustom: false,
  });

  return [
    makeEx(
      X.pressInclinadoMancuernas,
      'Press inclinado con mancuernas',
      M.pecho,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Press de Banca Inclinado (Mancuerna)', 'Incline Dumbbell Press'],
      {
        preparation: [
          'Ajusta el banco entre 30° y 40° de inclinación.',
          'Apoya pies firmes en el suelo, retrae escápulas y abre el pecho.',
        ],
        execution: [
          'Desciende las mancuernas con control a unos 45° respecto al torso.',
          'Empuja de forma explosiva manteniendo las muñecas neutras hasta casi extender.',
        ],
        breathing: ['Inhala al bajar las mancuernas.', 'Exhala al superar el punto de mayor esfuerzo.'],
        commonMistakes: [
          'Abrir los codos a 90° sobrecargando el hombro anterior.',
          'Inclinación excesiva (>45°) que traslada el estímulo al deltoides.',
        ],
        safety: ['Controla la bajada en 2 segundos; evita rebotar en el pecho.'],
      },
      { movementPattern: 'empuje_inclinado' },
    ),
    makeEx(
      X.pressInclinadoBarra,
      'Press inclinado con barra',
      M.pecho,
      E.barra,
      'barbell',
      'total',
      ['Press de Banca Inclinado (Barra)', 'Incline Barbell Press'],
      {
        preparation: [
          'Coloca el banco a 30° debajo de la barra y fija las escápulas.',
          'Agarra la barra ligeramente más ancho que los hombros.',
        ],
        execution: [
          'Baja la barra de forma controlada hacia la parte alta del pecho (clavícula).',
          'Empuja arriba manteniendo el arco torácico estable.',
        ],
        breathing: ['Inhala profundo antes de descender.', 'Exhala al completar el empuje.'],
        commonMistakes: ['Despegar glúteos del banco.', 'Bajar la barra hacia el cuello.'],
        safety: ['Usa seguros en la barra y rack a una altura cómoda.'],
      },
      { movementPattern: 'empuje_inclinado' },
    ),
    makeEx(
      X.pressPlanoBarra,
      'Press plano con barra',
      M.pecho,
      E.barra,
      'barbell',
      'total',
      ['Press de Banca (Barra)', 'Bench Press'],
      {
        preparation: [
          'Ojos alineados bajo la barra, pies apoyados con firmeza.',
          'Retrae y deprime las escápulas formando un arco dorsal natural.',
        ],
        execution: [
          'Desciende la barra con control hacia la línea media-baja del esternón.',
          'Empuja en una ligera diagonal hacia arriba sobre los hombros.',
        ],
        breathing: ['Inhala y bloquea el core al bajar.', 'Exhala al pasar el punto crítico.'],
        commonMistakes: ['Rebotar la barra en el pecho.', 'Perder la retracción escapular arriba.'],
        safety: ['En series pesadas utiliza topes de seguridad o compañero.'],
      },
      { movementPattern: 'empuje_horizontal' },
    ),
    makeEx(
      X.pressPlanoMancuernas,
      'Press plano con mancuernas',
      M.pecho,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Press de Banca (Mancuerna)', 'Dumbbell Bench Press'],
      {
        preparation: ['Apoya las mancuernas en los muslos para recostarte con seguridad.'],
        execution: [
          'Desciende con codos a 45° buscando buen estiramiento pectoral.',
          'Empuja sin chocar bruscamente las mancuernas arriba.',
        ],
        breathing: ['Inhala en la bajada, exhala en el empuje.'],
        commonMistakes: ['Dejar caer los codos demasiado abajo con dolor en hombro.'],
        safety: ['Al terminar, vuelve con rodillas arriba para incorporarte sin forzar el hombro.'],
      },
      { movementPattern: 'empuje_horizontal' },
    ),
    makeEx(
      X.aperturasPolea,
      'Aperturas en polea',
      M.pecho,
      E.polea,
      'cable',
      'per_side',
      ['Cruces en polea', 'Cable Fly', 'Aperturas en polea sentado o de pie'],
      {
        preparation: ['Ajusta las poleas a la altura del pecho o ligeramente arriba.', 'Da un paso adelante con estabilidad.'],
        execution: ['Junta las manos frente al pecho manteniendo codos semiflexionados.', 'Regresa abriendo el pecho con tensión constante.'],
        breathing: ['Exhala al cerrar los brazos, inhala al abrir.'],
        commonMistakes: ['Convertir el movimiento en un press doblando mucho los codos.'],
        safety: ['Evita hiperextender los hombros en la parte trasera del recorrido.'],
      },
      { movementPattern: 'aduccion_pecho' },
    ),
    makeEx(
      X.pecDeck,
      'Mariposa (Pec Deck)',
      M.pecho,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Pec Deck', 'Aperturas en máquina'],
      {
        preparation: ['Ajusta el asiento para que los agarres queden a la altura media del pecho.'],
        execution: ['Aproxima los brazos pensando en acercar los bíceps al centro.', 'Haz una pausa breve de contracción y vuelve lento.'],
        breathing: ['Exhala al juntar, inhala al abrir.'],
        commonMistakes: ['Encoger los hombros hacia las orejas.', 'Soltar la carga de golpe.'],
        safety: ['Regula el tope de apertura inicial si sientes tirantez anterior en el hombro.'],
      },
      { movementPattern: 'aduccion_pecho' },
    ),
    makeEx(
      X.pressMilitarMancuernas,
      'Press de hombro con mancuernas',
      M.hombro,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Press Militar (Mancuerna)', 'Shoulder Press', 'Press militar o press de hombro con mancuernas'],
      {
        preparation: ['Banco a 75°–85° de respaldo, abdomen firme y espalda apoyada.'],
        execution: ['Empuja las mancuernas sobre la cabeza con codos ligeramente adelantados (plano escapular).', 'Baja de forma controlada hasta la altura de las orejas.'],
        breathing: ['Inhala antes de empujar, exhala arriba.'],
        commonMistakes: ['Hiperextender la zona lumbar.', 'Abrir codos completamente alineados a los lados.'],
        safety: ['Mantén el cuello relajado y no golpees las mancuernas entre sí.'],
      },
      { movementPattern: 'empuje_vertical' },
    ),
    makeEx(
      X.pressMilitarBarra,
      'Press militar con barra',
      M.hombro,
      E.barra,
      'barbell',
      'total',
      ['Overhead Press', 'Press Militar (Barra)'],
      {
        preparation: ['Sujeta la barra a la altura de la clavícula con agarre ligeramente más ancho que los hombros.', 'Aprieta glúteos y abdomen.'],
        execution: ['Empuja verticalmente retirando suavemente la barbilla para dejar pasar la barra.', 'Bloquea sobre la línea media del cuerpo.'],
        breathing: ['Inhala abajo con presión abdominal, exhala tras pasar la cabeza.'],
        commonMistakes: ['Arquear la espalda baja en exceso.'],
        safety: ['Evita impulsarte con piernas si buscas press estricto.'],
      },
      { movementPattern: 'empuje_vertical' },
    ),
    makeEx(
      X.elevacionesLaterales,
      'Elevaciones laterales con mancuernas',
      M.hombro,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Elevaciones laterales', 'Lateral Raise'],
      {
        preparation: ['De pie o sentado, ligera inclinación del torso hacia adelante y codos semiflexionados.'],
        execution: ['Eleva las mancuernas en plano escapular (15° adelante) hasta la altura del hombro.', 'Controla el descenso en 2 segundos.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Balancear el tronco con impulso.', 'Subir las manos más alto que los codos.'],
        safety: ['Prioriza peso moderado y recorrido limpio sobre carga excesiva.'],
      },
      { movementPattern: 'abduccion_hombro' },
    ),
    makeEx(
      X.elevacionesLateralesPolea,
      'Elevaciones laterales en polea',
      M.hombro,
      E.polea,
      'cable',
      'per_side',
      ['Cable Lateral Raise'],
      {
        preparation: ['Coloca la polea a la altura de la muñeca o muslo y sitúate de perfil.'],
        execution: ['Eleva el brazo lateralmente manteniendo tensión constante desde el inicio.'],
        breathing: ['Exhala en la subida, inhala en la bajada.'],
        commonMistakes: ['Rotar el torso para ayudar al brazo.'],
        safety: ['Mantén el hombro deprimido lejos de la oreja.'],
      },
      { laterality: 'unilateral', movementPattern: 'abduccion_hombro' },
    ),
    makeEx(
      X.pajaritosPosteriores,
      'Pajaritos / elevaciones posteriores',
      M.hombro,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Elevaciones posteriores', 'Rear Delt Fly', 'Pajaritos o elevaciones posteriores'],
      {
        preparation: ['Inclina el torso hacia adelante o apóyate pecho abajo en banco inclinado.'],
        execution: ['Abre los brazos hacia los lados liderando con los codos hacia atrás.', 'Pausa breve arriba y baja sin perder tensión.'],
        breathing: ['Exhala al abrir, inhala al volver.'],
        commonMistakes: ['Juntar demasiado las escápulas convirtiéndolo en remo de trapecio.'],
        safety: ['Mantén la columna neutra si lo haces inclinado de pie.'],
      },
      { movementPattern: 'deltoides_posterior' },
    ),
    makeEx(
      X.posteriorMaquina,
      'Posterior en máquina (Reverse Pec Deck)',
      M.hombro,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Reverse Pec Deck', 'Pajaritos en máquina'],
      {
        preparation: ['Siéntate de frente al respaldo y ajusta los brazos atrás.'],
        execution: ['Empuja hacia afuera y atrás en arco amplio con agarre neutro o prono.'],
        breathing: ['Exhala al abrir, inhala al regresar.'],
        commonMistakes: ['Despegar el pecho del apoyo para generar impulso.'],
        safety: ['Controla el retorno sin golpear las placas.'],
      },
      { movementPattern: 'deltoides_posterior' },
    ),
    makeEx(
      X.pressFrances,
      'Press francés',
      M.triceps,
      E.barra,
      'barbell',
      'total',
      ['Rompecráneos', 'Skullcrusher', 'Press Francés Barra Z'],
      {
        preparation: ['Recuéstate en banco plano con barra Z o mancuernas y codos apuntando ligeramente atrás.'],
        execution: ['Flexiona los codos llevando la barra detrás de la frente con control.', 'Extiende el tríceps sin abrir en exceso los codos.'],
        breathing: ['Inhala al flexionar, exhala al extender.'],
        commonMistakes: ['Abrir mucho los codos o mover los hombros en cada repetición.'],
        safety: ['Si sientes molestia en codos, reduce carga o usa polea/mancuernas neutras.'],
      },
      { movementPattern: 'extension_triceps' },
    ),
    makeEx(
      X.pushDownPolea,
      'Push down en polea',
      M.triceps,
      E.polea,
      'cable',
      'total',
      ['Extensión de tríceps en polea', 'Triceps Pushdown'],
      {
        preparation: ['Polea alta con cuerda o barra V, codos pegados a los costados.'],
        execution: ['Extiende los antebrazos hacia abajo hasta bloquear suavemente.', 'Sube controladamente sin despegar los codos del torso.'],
        breathing: ['Exhala al empujar abajo, inhala al subir.'],
        commonMistakes: ['Inclinarse sobre la barra para empujar con el peso corporal.'],
        safety: ['Mantén muñecas firmes en línea con los antebrazos.'],
      },
      { movementPattern: 'extension_triceps' },
    ),
    makeEx(
      X.fondosTriceps,
      'Fondos para tríceps',
      M.triceps,
      E.peso_corporal,
      'bodyweight_plus',
      'total',
      ['Dips', 'Fondos en paralelas', 'Fondos en máquina'],
      {
        preparation: ['Sujeta paralelas con torso más vertical y escápulas deprimidas.'],
        execution: ['Baja flexionando codos cerca del cuerpo hasta unos 90°.', 'Empuja extendiendo codos sin encoger los hombros.'],
        breathing: ['Inhala al descender, exhala al subir.'],
        commonMistakes: ['Bajar en exceso causando pinzamiento anterior en hombro.'],
        safety: ['Usa asistencia o banco si aún no completas el rango con control.'],
      },
      { movementPattern: 'empuje_fondos' },
    ),
    makeEx(
      X.extensionTricepsCabeza,
      'Extensión de tríceps por encima de la cabeza',
      M.triceps,
      E.polea,
      'cable',
      'total',
      ['Overhead Triceps Extension', 'Copa de tríceps'],
      {
        preparation: ['De espaldas a la polea con cuerda o con mancuerna, codos elevados y firmes.'],
        execution: ['Flexiona llevando el agarre detrás de la cabeza para estirar la cabeza larga.', 'Extiende suavemente hacia adelante/arriba.'],
        breathing: ['Inhala al estirar, exhala al extender.'],
        commonMistakes: ['Arquear la espalda baja al fatigarse.'],
        safety: ['Controla la fase de estiramiento, especialmente al iniciar la serie.'],
      },
      { movementPattern: 'extension_triceps_overhead' },
    ),
    makeEx(
      X.curlPolea,
      'Curl de bíceps en polea',
      M.biceps,
      E.polea,
      'cable',
      'total',
      ['Curl en polea', 'Cable Curl'],
      {
        preparation: ['Polea baja con barra recta, Z o cuerda. Codos estables a los lados.'],
        execution: ['Flexiona los codos llevando el agarre hacia los hombros sin balancear.', 'Desciende resistiendo la tracción del cable.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Llevar los codos muy atrás o balancear la cadera.'],
        safety: ['Evita hiperextender las muñecas.'],
      },
      { movementPattern: 'flexion_biceps' },
    ),
    makeEx(
      X.curlMancuernas,
      'Curl con mancuernas',
      M.biceps,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Curl de Bíceps (Mancuerna)', 'Dumbbell Curl'],
      {
        preparation: ['De pie o sentado con mancuernas a los lados y hombros atrás.'],
        execution: ['Flexiona supinando progresivamente la palma hacia arriba.', 'Baja hasta extensión casi completa con control.'],
        breathing: ['Exhala al contraer, inhala al bajar.'],
        commonMistakes: ['Impulsar con la espalda baja.'],
        safety: ['Controla el recorrido final para proteger el tendón distal.'],
      },
      { laterality: 'alternating', movementPattern: 'flexion_biceps' },
    ),
    makeEx(
      X.curlMartillo,
      'Curl martillo',
      M.biceps,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Hammer Curl', 'Curl Martillo (Mancuerna)'],
      {
        preparation: ['Sujeta mancuernas en agarre neutro (palmas mirándose).'],
        execution: ['Flexiona manteniendo las palmas neutras durante todo el recorrido.', 'Desciende en 2 segundos.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Girar las muñecas o balancear los hombros.'],
        safety: ['Excelente opción amigable para muñecas y braquiorradial.'],
      },
      { laterality: 'alternating', movementPattern: 'flexion_neutra' },
    ),
    makeEx(
      X.curlPredicador,
      'Curl predicador',
      M.biceps,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Preacher Curl', 'Curl Scott'],
      {
        preparation: ['Ajusta el asiento para apoyar cómodamente la parte posterior de los brazos en el cojín.'],
        execution: ['Flexiona hasta contracción máxima y desciende lento sin rebotar abajo.'],
        breathing: ['Exhala al subir, inhala al descender.'],
        commonMistakes: ['Levantar los codos del banco al final de la serie.'],
        safety: ['No dejes caer el peso al extender completamente el codo.'],
      },
      { movementPattern: 'flexion_biceps' },
    ),
    makeEx(
      X.curlMuneca,
      'Curl de muñeca',
      M.antebrazo,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Curl de muñeca con barra o mancuerna', 'Wrist Curl'],
      {
        preparation: ['Apoya los antebrazos sobre un banco o tus muslos con palmas hacia arriba.'],
        execution: ['Flexiona las muñecas subiendo la carga de forma controlada.', 'Deja rodar suavemente hacia los dedos y repite.'],
        breathing: ['Respiración fluida y constante.'],
        commonMistakes: ['Mover los codos en vez de aislar la muñeca.'],
        safety: ['Usa cargas moderadas para cuidar tendones flexores.'],
      },
      { movementPattern: 'flexion_muneca' },
    ),
    makeEx(
      X.curlInverso,
      'Curl inverso de antebrazo',
      M.antebrazo,
      E.barra,
      'barbell',
      'total',
      ['Curl inverso con barra Z o polea', 'Reverse Curl'],
      {
        preparation: ['Sujeta barra Z o polea en agarre prono (palmas hacia abajo).'],
        execution: ['Flexiona codos manteniendo muñecas rectas y firmes.', 'Desciende controladamente.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Doblar la muñeca hacia atrás al subir.'],
        safety: ['La barra Z reduce tensión en muñecas frente a barra recta.'],
      },
      { movementPattern: 'extension_antebrazo' },
    ),
    makeEx(
      X.farmerWalk,
      'Farmer Walk (Caminata del granjero)',
      M.antebrazo,
      E.mancuernas,
      'dumbbell',
      'per_hand',
      ['Farmer walk o caminata con mancuernas pesadas', 'Caminata con mancuernas'],
      {
        preparation: ['Toma mancuernas pesadas con espalda neutra y pecho erguido.'],
        execution: ['Camina con pasos controlados manteniendo core firme y hombros estables.'],
        breathing: ['Respira corto y constante manteniendo tensión abdominal.'],
        commonMistakes: ['Encorvar hombros o inclinar el torso hacia un lado.'],
        safety: ['Ejercicio excluido por defecto según preferencia personal del usuario.'],
      },
      { trackingMode: 'weight_time', movementPattern: 'acarreo' },
    ),
    makeEx(
      X.sentadillaLibre,
      'Sentadilla libre con barra',
      M.cuadriceps,
      E.barra,
      'barbell',
      'total',
      ['Sentadilla', 'Back Squat', 'Sentadilla libre o en máquina Smith'],
      {
        preparation: ['Apoya la barra en trapecios, pies al ancho de hombros y puntas ligeramente hacia afuera.'],
        execution: ['Flexiona cadera y rodillas simultáneamente manteniendo rodillas alineadas con pies.', 'Sube empujando el suelo con toda la planta del pie.'],
        breathing: ['Inhala y estabiliza el core antes de bajar, exhala al superar la subida.'],
        commonMistakes: ['Colapsar rodillas hacia adentro (valgo).', 'Levantar talones.'],
        safety: ['Configura siempre las barras de seguridad del rack.'],
      },
      { movementPattern: 'sentadilla' },
    ),
    makeEx(
      X.sentadillaSmith,
      'Sentadilla en máquina Smith',
      M.cuadriceps,
      E.smith,
      'smith',
      'total',
      ['Smith Squat'],
      {
        preparation: ['Coloca los pies ligeramente adelantados respecto a la barra guiada.'],
        execution: ['Desciende controlado buscando buena flexión de rodilla.', 'Empuja firme hacia arriba sin bloquear bruscamente.'],
        breathing: ['Inhala antes de bajar, exhala subiendo.'],
        commonMistakes: ['Bajar demasiado rápido perdiendo control lumbar.'],
        safety: ['Fija los topes inferiores de la máquina Smith.'],
      },
      { movementPattern: 'sentadilla' },
    ),
    makeEx(
      X.hipThrust,
      'Hip thrust',
      M.gluteos,
      E.barra,
      'barbell',
      'total',
      ['Empuje de cadera', 'Hip Thrust (Barra)', 'Hip Thrust (Máquina)'],
      {
        preparation: ['Apoya la base de las escápulas en el banco, usa almohadilla sobre la pelvis y pies firmes.'],
        execution: ['Empuja la cadera arriba hasta alinear torso y muslos con retroversión pélvica sutil.', 'Pausa 1 segundo arriba y baja controlado.'],
        breathing: ['Inhala abajo, exhala al extender la cadera.'],
        commonMistakes: ['Hiperextender la zona lumbar mirando hacia atrás.'],
        safety: ['Mantén la mirada al frente (mentón ligeramente recogido).'],
      },
      { movementPattern: 'bisagra_gluteo' },
    ),
    makeEx(
      X.pesoMuertoRumano,
      'Peso muerto rumano',
      M.femorales,
      E.barra,
      'barbell',
      'total',
      ['RDL', 'Peso Muerto Rumano (Barra)', 'Peso Muerto Rumano (Mancuernas)'],
      {
        preparation: ['Barra pegada a los muslos, rodillas ligeramente flexionadas y espalda neutra.'],
        execution: ['Empuja la cadera hacia atrás deslizando la barra pegada a las piernas hasta sentir estiramiento femoral.', 'Regresa empujando la cadera adelante con glúteos.'],
        breathing: ['Inhala al iniciar la bisagra, exhala al extender cadera.'],
        commonMistakes: ['Redondear la espalda baja.', 'Alejar la barra de las piernas.'],
        safety: ['Detén el descenso cuando tu cadera deje de desplazarse hacia atrás.'],
      },
      { movementPattern: 'bisagra_cadera' },
    ),
    makeEx(
      X.prensaPierna,
      'Prensa de pierna',
      M.cuadriceps,
      E.maquina_discos,
      'machine_weight',
      'total',
      ['Leg Press', 'Prensa inclinada'],
      {
        preparation: ['Apoya espalda baja y glúteos firmes en el respaldo, pies simétricos en la plataforma.'],
        execution: ['Baja controlando hasta máxima flexión sin despegar la pelvis del asiento.', 'Empuja sin hiperextender completamente las rodillas.'],
        breathing: ['Inhala al bajar, exhala al empujar.'],
        commonMistakes: ['Despegar la cadera del respaldo abajo.', 'Bloquear rodillas con golpe arriba.'],
        safety: ['Asegura los seguros laterales antes y después de la serie.'],
      },
      { movementPattern: 'prensa_pierna' },
    ),
    makeEx(
      X.extensionCuadriceps,
      'Extensión de cuádriceps',
      M.cuadriceps,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Leg Extension', 'Extensión de pierna'],
      {
        preparation: ['Alinea el eje de la máquina con tus rodillas y el rodillo sobre los tobillos.'],
        execution: ['Extiende las piernas hasta contracción completa, pausa breve y baja lento.'],
        breathing: ['Exhala al extender, inhala al bajar.'],
        commonMistakes: ['Patear con impulso y dejar caer el peso.'],
        safety: ['Sujétate de las asas laterales para mantener la cadera pegada al asiento.'],
      },
      { movementPattern: 'extension_rodilla' },
    ),
    makeEx(
      X.curlFemoral,
      'Curl femoral',
      M.femorales,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Curl femoral acostado o sentado', 'Leg Curl', 'Curl de isquiotibiales'],
      {
        preparation: ['Ajusta el eje a tus rodillas y fija el soporte sobre los muslos (sentado) o cadera firme (acostado).'],
        execution: ['Flexiona con fuerza llevando talones atrás y regresa controladamente.'],
        breathing: ['Exhala al flexionar, inhala al extender.'],
        commonMistakes: ['Levantar la cadera en la variante acostada.'],
        safety: ['No sueltes el peso en la extensión final.'],
      },
      { movementPattern: 'flexion_rodilla' },
    ),
    makeEx(
      X.abduccionCadera,
      'Abducción de cadera en máquina',
      M.abductores,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Abducción', 'Hip Abduction'],
      {
        preparation: ['Siéntate con espalda estable y cojines en la cara externa de las rodillas.'],
        execution: ['Abre las piernas de forma controlada, pausa un instante y regresa lento.'],
        breathing: ['Exhala al abrir, inhala al cerrar.'],
        commonMistakes: ['Rebotar en las placas entre repeticiones.'],
        safety: ['Mantén control del rango sin golpes bruscos.'],
      },
      { movementPattern: 'abduccion_cadera' },
    ),
    makeEx(
      X.aduccionCadera,
      'Aducción de cadera en máquina',
      M.aductores,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Aducción', 'Hip Adduction'],
      {
        preparation: ['Regula la apertura a un rango cómodo que no genere tirantez dolorosa en ingles.'],
        execution: ['Cierra los muslos con suavidad, aprieta 1 segundo y abre controlado.'],
        breathing: ['Exhala al cerrar, inhala al abrir.'],
        commonMistakes: ['Abrir bruscamente con demasiado peso al iniciar.'],
        safety: ['Usa una serie de calentamiento ligera antes de subir carga.'],
      },
      { movementPattern: 'aduccion_cadera' },
    ),
    makeEx(
      X.elevacionPantorrilla,
      'Elevación de pantorrilla',
      M.pantorrillas,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Gemelos de pie', 'Gemelos sentado', 'Calf Raise'],
      {
        preparation: ['Apoya la punta de los pies en la plataforma dejando talones libres.'],
        execution: ['Baja los talones para estiramiento completo (pausa 1 s) y sube al máximo.', 'Evita rebotar en el tendón de Aquiles.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Hacer repeticiones muy cortas y rápidas rebotando.'],
        safety: ['Mantén rodillas estables (semiflexionadas en variante de pie).'],
      },
      { movementPattern: 'flexion_plantar' },
    ),
    makeEx(
      X.jalonPecho,
      'Jalón al pecho en polea',
      M.espalda,
      E.polea,
      'cable',
      'total',
      ['Lat Pulldown', 'Jalón dorsal'],
      {
        preparation: ['Ajusta el soporte de muslos y toma la barra un poco más ancho que los hombros.'],
        execution: ['Deprime escápulas y tira los codos hacia abajo llevando la barra hacia el pecho alto.', 'Sube estirando dorsales por completo.'],
        breathing: ['Exhala al jalar, inhala al extender arriba.'],
        commonMistakes: ['Tirar la espalda muy hacia atrás convirtiéndolo en remo.'],
        safety: ['Nunca hagas jalón tras nuca si genera incomodidad en hombros.'],
      },
      { movementPattern: 'traccion_vertical' },
    ),
    makeEx(
      X.dominadas,
      'Dominadas',
      M.espalda,
      E.peso_corporal,
      'bodyweight_plus',
      'total',
      ['Pull Ups', 'Dominadas asistidas'],
      {
        preparation: ['Cuélgate con agarre prono o neutro y activa escápulas.'],
        execution: ['Eleva el pecho hacia la barra dirigiendo los codos hacia tus costillas.', 'Desciende controlado hasta extensión.'],
        breathing: ['Exhala al subir, inhala al bajar.'],
        commonMistakes: ['Balancear piernas (kipping) o acortar el rango.'],
        safety: ['Puedes usar modo asistido o lastre desde el selector de pesos.'],
      },
      { movementPattern: 'traccion_vertical' },
    ),
    makeEx(
      X.remoPoleaBaja,
      'Remo en polea baja (agarre cerrado)',
      M.espalda,
      E.polea,
      'cable',
      'total',
      ['Remo con agarre cerrado o remo en polea baja', 'Seated Cable Row'],
      {
        preparation: ['Siéntate con rodillas ligeramente flexionadas, torso erguido y agarre V.'],
        execution: ['Tira el agarre hacia la zona baja del abdomen llevando los codos pegados al cuerpo.', 'Estira con control sin encorvar la zona lumbar.'],
        breathing: ['Exhala al remar, inhala al extender.'],
        commonMistakes: ['Balancearse adelante y atrás excesivamente.'],
        safety: ['Mantén el pecho erguido en todo el recorrido.'],
      },
      { movementPattern: 'traccion_horizontal' },
    ),
    makeEx(
      X.remoBarra,
      'Remo con barra',
      M.espalda,
      E.barra,
      'barbell',
      'total',
      ['Remo con barra, mancuerna o máquina', 'Barbell Row'],
      {
        preparation: ['Bisagra de cadera estable a 45° con columna neutra y abdomen firme.'],
        execution: ['Remar llevando la barra hacia la parte baja del esternón o cintura.', 'Controla la bajada sin perder postura.'],
        breathing: ['Inhala antes de remar, exhala arriba.'],
        commonMistakes: ['Ergirse demasiado durante la serie usando impulso lumbar.'],
        safety: ['Si sientes fatiga lumbar, cambia a remo en máquina con pecho apoyado.'],
      },
      { movementPattern: 'traccion_horizontal' },
    ),
    makeEx(
      X.remoMaquina,
      'Remo en máquina con pecho apoyado',
      M.espalda,
      E.maquina_placas,
      'machine_weight',
      'total',
      ['Chest Supported Row', 'Remo en máquina'],
      {
        preparation: ['Ajusta el soporte pectoral y el asiento para alinear los agarres con tu pecho medio.'],
        execution: ['Tira llevando los codos hacia atrás y juntando escápulas.', 'Vuelve estirando bien la espalda alta.'],
        breathing: ['Exhala al tirar, inhala al estirar.'],
        commonMistakes: ['Despegar el pecho del cojín.'],
        safety: ['Ideal para máxima estabilidad y menor fatiga lumbar.'],
      },
      { movementPattern: 'traccion_horizontal' },
    ),
    makeEx(
      X.facePull,
      'Face pull en polea',
      M.espalda,
      E.polea,
      'cable',
      'total',
      ['Face pull o remo alto en polea', 'Remo alto en polea'],
      {
        preparation: ['Polea a la altura de la frente o pecho alto con cuerda larga.'],
        execution: ['Tira la cuerda hacia el rostro separando las manos y rotando externamente los hombros.', 'Mantén 1 segundo de contracción atrás.'],
        breathing: ['Exhala al abrir atrás, inhala al volver.'],
        commonMistakes: ['Usar demasiado peso perdiendo la rotación externa.'],
        safety: ['Excelente ejercicio para salud escapular y deltoides posterior.'],
      },
      { movementPattern: 'rotacion_externa' },
    ),
    makeEx(
      X.caminataInclinada,
      'Caminata suave o bicicleta',
      M.cardio,
      E.cardio,
      'time_distance',
      'total',
      ['Cardio suave', 'Caminata', 'Bicicleta estática'],
      {
        preparation: ['Mantén un ritmo conversacional (Zona 2 suave).'],
        execution: ['20 a 30 minutos continuos para recuperación activa y salud cardiovascular.'],
        breathing: ['Respiración nasal o fluida sin ahogo.'],
        commonMistakes: ['Convertir el día de recuperación en una sesión extenuante.'],
        safety: ['Hidrátate y usa calzado cómodo.'],
      },
      { trackingMode: 'time_distance', movementPattern: 'cardio' },
    ),
    makeEx(
      X.movilidadEstiramientos,
      'Movilidad y estiramientos',
      M.cardio,
      E.peso_corporal,
      'time_distance',
      'total',
      ['Movilidad', 'Estiramientos', 'Recuperación activa'],
      {
        preparation: ['Dedica atención a hombros, cadera, columna torácica y tobillos.'],
        execution: ['Movimientos articulares controlados y estiramientos suaves de 30–45 segundos.'],
        breathing: ['Respiración lenta y profunda en cada exhalación.'],
        commonMistakes: ['Forzar estiramientos hasta sentir dolor agudo.'],
        safety: ['Debe dejarte con sensación de ligereza y amplitud.'],
      },
      { trackingMode: 'time', movementPattern: 'movilidad' },
    ),
  ];
}

export function buildSeedSubstitutions(ts: string): ExerciseSubstitution[] {
  const X = SEED_IDS.exercises;
  const pairs: Array<[string, string, ExerciseSubstitution['compatibility'], string]> = [
    [X.pressInclinadoMancuernas, X.pressInclinadoBarra, 'equivalent', 'Mismo ángulo superior con barra'],
    [X.pressPlanoBarra, X.pressPlanoMancuernas, 'equivalent', 'Mayor libertad articular para hombros'],
    [X.aperturasPolea, X.pecDeck, 'equivalent', 'Estímulo pectoral estable en máquina'],
    [X.pressMilitarMancuernas, X.pressMilitarBarra, 'equivalent', 'Empuje vertical equivalente'],
    [X.elevacionesLaterales, X.elevacionesLateralesPolea, 'equivalent', 'Tensión constante en deltoides lateral'],
    [X.pajaritosPosteriores, X.posteriorMaquina, 'equivalent', 'Aislamiento estable del deltoides posterior'],
    [X.pressFrances, X.extensionTricepsCabeza, 'similar', 'Menor estrés en codos manteniendo énfasis en cabeza larga'],
    [X.fondosTriceps, X.pushDownPolea, 'similar', 'Alternativa regulable si hay fatiga en hombros'],
    [X.curlMancuernas, X.curlPredicador, 'similar', 'Aislamiento estricto sin impulso'],
    [X.curlPolea, X.curlMancuernas, 'equivalent', 'Alternativa directa cuando la polea está ocupada'],
    [X.sentadillaLibre, X.sentadillaSmith, 'equivalent', 'Patrón guiado muy estable para cuádriceps'],
    [X.sentadillaLibre, X.prensaPierna, 'similar', 'Reduce carga axial manteniendo trabajo de pierna'],
    [X.jalonPecho, X.dominadas, 'equivalent', 'Tracción vertical equivalente'],
    [X.remoBarra, X.remoMaquina, 'equivalent', 'Pecho apoyado para menor fatiga lumbar'],
    [X.remoPoleaBaja, X.remoMaquina, 'similar', 'Tracción horizontal controlada'],
    [X.facePull, X.posteriorMaquina, 'similar', 'Trabajo de espalda alta y deltoides posterior'],
    [X.farmerWalk, X.curlInverso, 'similar', 'Alternativa de antebrazo sin Farmer Walk'],
  ];

  const results: ExerciseSubstitution[] = [];
  let idx = 1;
  for (const [a, b, compatibility, notes] of pairs) {
    results.push({
      ...base(`32000000-0000-4000-8000-${String(idx++).padStart(12, '0')}`, ts),
      exerciseId: a,
      substituteId: b,
      compatibility,
      notes,
    });
    results.push({
      ...base(`32000000-0000-4000-8000-${String(idx++).padStart(12, '0')}`, ts),
      exerciseId: b,
      substituteId: a,
      compatibility,
      notes,
    });
  }
  return results;
}

export function buildPersonalRoutineTemplate(ts: string): {
  routine: Routine;
  days: RoutineDay[];
  exercises: RoutineExercise[];
} {
  const X = SEED_IDS.exercises;
  const D = SEED_IDS.days;

  const routine: Routine = {
    ...base(SEED_IDS.routinePersonal, ts),
    name: 'Rutina Semanal TRUE Gym',
    description:
      'Hipertrofia, fuerza y progresión estructurada. Lunes a viernes con viernes ligero, sábado opcional y domingo descanso.',
    isTemplate: false,
    source: 'template',
    templateKey: 'personal_v1',
    settings: {
      restNormalSeconds: 90,
      restHeavySeconds: 150,
      fridayLightMode: true,
    },
    archivedAt: null,
  };

  const days: RoutineDay[] = [
    {
      ...base(D.lunes, ts),
      routineId: routine.id,
      weekday: 1,
      name: 'Pecho y Hombro',
      position: 0,
      intensity: 'normal',
      notes: 'Calentar 5-10 min. Trabajar a RIR 1-2.',
    },
    {
      ...base(D.martes, ts),
      routineId: routine.id,
      weekday: 2,
      name: 'Tríceps, Bíceps y Antebrazo',
      position: 1,
      intensity: 'normal',
      notes: 'Antebrazo configurado en biserie: descanso al completar ambos ejercicios.',
    },
    {
      ...base(D.miercoles, ts),
      routineId: routine.id,
      weekday: 3,
      name: 'Pierna Completa',
      position: 2,
      intensity: 'normal',
      notes: 'Ejercicios pesados con 2-3 min de descanso.',
    },
    {
      ...base(D.jueves, ts),
      routineId: routine.id,
      weekday: 4,
      name: 'Espalda Completa y Antebrazo',
      position: 3,
      intensity: 'normal',
      notes: 'Farmer Walk excluido de la programación activa por preferencia.',
    },
    {
      ...base(D.viernes, ts),
      routineId: routine.id,
      weekday: 5,
      name: 'Pecho, Hombro y Tríceps (Ligero)',
      position: 4,
      intensity: 'light',
      notes: 'Baja intensidad: no llegar al fallo muscular, enfocarse en técnica y bombeo.',
    },
    {
      ...base(D.sabado, ts),
      routineId: routine.id,
      weekday: 6,
      name: 'Cardio o Movilidad Opcional',
      position: 5,
      intensity: 'optional',
      notes: 'Opcional: 20-30 min de caminata suave, bicicleta, movilidad o estiramientos.',
    },
    {
      ...base(D.domingo, ts),
      routineId: routine.id,
      weekday: 7,
      name: 'Descanso',
      position: 6,
      intensity: 'rest',
      notes: 'Día de recuperación completa.',
    },
  ];

  let exIdx = 1;
  const re = (
    routineDayId: string,
    exerciseId: string,
    position: number,
    cfg: {
      section: string;
      setsMin: number;
      setsMax: number;
      repsMin?: number | null;
      repsMax?: number | null;
      durationMinSeconds?: number | null;
      durationMaxSeconds?: number | null;
      restSeconds: number;
      rirTarget?: number | null;
      supersetGroup?: string | null;
      alternatives?: string[];
      isActive?: boolean;
      inactiveReason?: string | null;
      notes?: string | null;
    },
  ): RoutineExercise => ({
    ...base(`52000000-0000-4000-8000-${String(exIdx++).padStart(12, '0')}`, ts),
    routineDayId,
    exerciseId,
    position,
    section: cfg.section,
    supersetGroup: cfg.supersetGroup ?? null,
    setsMin: cfg.setsMin,
    setsMax: cfg.setsMax,
    repsMin: cfg.repsMin ?? null,
    repsMax: cfg.repsMax ?? null,
    durationMinSeconds: cfg.durationMinSeconds ?? null,
    durationMaxSeconds: cfg.durationMaxSeconds ?? null,
    restSeconds: cfg.restSeconds,
    rirTarget: cfg.rirTarget ?? 2,
    toFailure: false,
    alternatives: cfg.alternatives ?? [],
    isActive: cfg.isActive ?? true,
    inactiveReason: cfg.inactiveReason ?? null,
    originalText: null,
    notes: cfg.notes ?? null,
  });

  const exercises: RoutineExercise[] = [
    // LUNES
    re(D.lunes, X.pressInclinadoMancuernas, 0, {
      section: 'Pecho',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 120,
      alternatives: [X.pressInclinadoBarra],
    }),
    re(D.lunes, X.pressPlanoBarra, 1, {
      section: 'Pecho',
      setsMin: 3,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 150,
      alternatives: [X.pressPlanoMancuernas],
    }),
    re(D.lunes, X.aperturasPolea, 2, {
      section: 'Pecho',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
      alternatives: [X.pecDeck],
    }),
    re(D.lunes, X.pressMilitarMancuernas, 3, {
      section: 'Hombro',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 120,
      alternatives: [X.pressMilitarBarra],
    }),
    re(D.lunes, X.elevacionesLaterales, 4, {
      section: 'Hombro',
      setsMin: 4,
      setsMax: 4,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      alternatives: [X.elevacionesLateralesPolea],
    }),
    re(D.lunes, X.pajaritosPosteriores, 5, {
      section: 'Hombro',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      alternatives: [X.posteriorMaquina],
    }),

    // MARTES
    re(D.martes, X.pressFrances, 0, {
      section: 'Tríceps',
      setsMin: 3,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 90,
      alternatives: [X.extensionTricepsCabeza],
    }),
    re(D.martes, X.pushDownPolea, 1, {
      section: 'Tríceps',
      setsMin: 4,
      setsMax: 4,
      repsMin: 10,
      repsMax: 15,
      restSeconds: 75,
    }),
    re(D.martes, X.fondosTriceps, 2, {
      section: 'Tríceps',
      setsMin: 3,
      setsMax: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 90,
      rirTarget: 1,
      alternatives: [X.pushDownPolea],
    }),
    re(D.martes, X.curlPolea, 3, {
      section: 'Bíceps',
      setsMin: 4,
      setsMax: 4,
      repsMin: 10,
      repsMax: 12,
      restSeconds: 75,
      alternatives: [X.curlPredicador],
    }),
    re(D.martes, X.curlMancuernas, 4, {
      section: 'Bíceps',
      setsMin: 3,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 75,
      alternatives: [X.curlPredicador],
    }),
    re(D.martes, X.curlMartillo, 5, {
      section: 'Bíceps',
      setsMin: 3,
      setsMax: 3,
      repsMin: 10,
      repsMax: 12,
      restSeconds: 75,
    }),
    re(D.martes, X.curlMuneca, 6, {
      section: 'Antebrazo',
      supersetGroup: 'B1',
      setsMin: 3,
      setsMax: 3,
      repsMin: 15,
      repsMax: 20,
      restSeconds: 75,
      notes: 'Biserie con Curl inverso: descansar tras completar ambos.',
    }),
    re(D.martes, X.curlInverso, 7, {
      section: 'Antebrazo',
      supersetGroup: 'B1',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
      notes: 'Descanso al terminar esta parte de la biserie.',
    }),

    // MIÉRCOLES
    re(D.miercoles, X.sentadillaLibre, 0, {
      section: 'Pierna',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 180,
      alternatives: [X.sentadillaSmith],
    }),
    re(D.miercoles, X.hipThrust, 1, {
      section: 'Pierna',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 150,
    }),
    re(D.miercoles, X.pesoMuertoRumano, 2, {
      section: 'Pierna',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 150,
    }),
    re(D.miercoles, X.prensaPierna, 3, {
      section: 'Pierna',
      setsMin: 3,
      setsMax: 4,
      repsMin: 10,
      repsMax: 15,
      restSeconds: 120,
    }),
    re(D.miercoles, X.extensionCuadriceps, 4, {
      section: 'Pierna',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
    }),
    re(D.miercoles, X.curlFemoral, 5, {
      section: 'Pierna',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
    }),
    re(D.miercoles, X.abduccionCadera, 6, {
      section: 'Pierna',
      setsMin: 3,
      setsMax: 3,
      repsMin: 15,
      repsMax: 20,
      restSeconds: 60,
    }),
    re(D.miercoles, X.aduccionCadera, 7, {
      section: 'Pierna',
      setsMin: 3,
      setsMax: 3,
      repsMin: 15,
      repsMax: 20,
      restSeconds: 60,
    }),
    re(D.miercoles, X.elevacionPantorrilla, 8, {
      section: 'Pierna',
      setsMin: 4,
      setsMax: 4,
      repsMin: 12,
      repsMax: 20,
      restSeconds: 60,
    }),

    // JUEVES (Farmer Walk excluido de la programación activa)
    re(D.jueves, X.jalonPecho, 0, {
      section: 'Dorsales',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 120,
      alternatives: [X.dominadas],
    }),
    re(D.jueves, X.remoPoleaBaja, 1, {
      section: 'Dorsales',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 120,
      alternatives: [X.remoMaquina],
    }),
    re(D.jueves, X.remoBarra, 2, {
      section: 'Espalda alta',
      setsMin: 4,
      setsMax: 4,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 120,
      alternatives: [X.remoMaquina],
    }),
    re(D.jueves, X.facePull, 3, {
      section: 'Espalda alta',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
      alternatives: [X.posteriorMaquina],
    }),
    re(D.jueves, X.curlInverso, 4, {
      section: 'Antebrazo',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 75,
    }),
    re(D.jueves, X.farmerWalk, 5, {
      section: 'Antebrazo',
      setsMin: 3,
      setsMax: 3,
      durationMinSeconds: 30,
      durationMaxSeconds: 45,
      restSeconds: 90,
      isActive: false,
      inactiveReason: 'Excluido por preferencia del usuario (sin Farmer Walk).',
      alternatives: [X.curlMuneca],
    }),

    // VIERNES (BAJA INTENSIDAD)
    re(D.viernes, X.pressInclinadoMancuernas, 0, {
      section: 'Pecho',
      setsMin: 3,
      setsMax: 3,
      repsMin: 10,
      repsMax: 12,
      restSeconds: 90,
      rirTarget: 3,
      notes: 'Carga liviana y técnica fluida sin llegar al fallo.',
    }),
    re(D.viernes, X.pecDeck, 1, {
      section: 'Pecho',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      rirTarget: 3,
      alternatives: [X.aperturasPolea],
    }),
    re(D.viernes, X.elevacionesLaterales, 2, {
      section: 'Hombro',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      rirTarget: 3,
      alternatives: [X.elevacionesLateralesPolea],
    }),
    re(D.viernes, X.posteriorMaquina, 3, {
      section: 'Hombro',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      rirTarget: 3,
      alternatives: [X.pajaritosPosteriores],
    }),
    re(D.viernes, X.pushDownPolea, 4, {
      section: 'Tríceps',
      setsMin: 3,
      setsMax: 3,
      repsMin: 12,
      repsMax: 15,
      restSeconds: 60,
      rirTarget: 3,
    }),
    re(D.viernes, X.extensionTricepsCabeza, 5, {
      section: 'Tríceps',
      setsMin: 3,
      setsMax: 3,
      repsMin: 10,
      repsMax: 12,
      restSeconds: 60,
      rirTarget: 3,
    }),

    // SÁBADO (OPCIONAL)
    re(D.sabado, X.caminataInclinada, 0, {
      section: 'Cardio suave',
      setsMin: 1,
      setsMax: 1,
      durationMinSeconds: 1200,
      durationMaxSeconds: 1800,
      restSeconds: 0,
      rirTarget: null,
    }),
    re(D.sabado, X.movilidadEstiramientos, 1, {
      section: 'Movilidad',
      setsMin: 1,
      setsMax: 1,
      durationMinSeconds: 600,
      durationMaxSeconds: 900,
      restSeconds: 0,
      rirTarget: null,
    }),
  ];

  return { routine, days, exercises };
}

const PER_HANDLE_MACHINE_ID = '42000000-0000-4000-8000-000000000004';

/** Gimnasio de fábrica. Se envía al PC: las series que usan estas máquinas dependen de que existan allí. */
function buildDefaultGym(ts: string) {
  const defaultGym: Gym = {
    ...base(SEED_IDS.gym, ts),
    name: 'Mi Gimnasio',
    notes: 'Configura aquí tus torres de placas, barras y máquinas reales.',
    isDefault: true,
  };

  const defaultScales: WeightScale[] = [
    {
      ...base(SEED_IDS.scales.lbTower15, ts),
      name: 'Torre estándar en libras (salto 15 lb)',
      unit: 'lb',
      values: [25, 40, 55, 70, 85, 100, 115, 130, 145, 160, 175, 190, 205, 220],
      secondaryUnit: 'kg',
      secondaryValues: null,
    },
    {
      ...base(SEED_IDS.scales.kgTower5, ts),
      name: 'Torre métrica en kilogramos (salto 5 kg)',
      unit: 'kg',
      values: [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 100],
      secondaryUnit: 'lb',
      secondaryValues: null,
    },
    {
      ...base(SEED_IDS.scales.levels, ts),
      name: 'Niveles numéricos (1 a 16)',
      unit: 'level',
      values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
      secondaryUnit: null,
      secondaryValues: null,
    },
    {
      ...base(SEED_IDS.scales.kgPerHandle, ts),
      name: 'Polea por agarradera (1,25 a 48,75 kg)',
      unit: 'kg',
      // Columna de 20 placas: la primera marca 1,25 y cada una suma 2,5
      values: Array.from({ length: 20 }, (_, i) => 1.25 + i * 2.5),
      secondaryUnit: 'lb',
      secondaryValues: null,
    },
  ];

  const defaultMachines: Machine[] = [
    {
      ...base('42000000-0000-4000-8000-000000000001', ts),
      gymId: defaultGym.id,
      name: 'Mariposa / Pec Deck',
      exerciseId: SEED_IDS.exercises.pecDeck,
      equipmentId: SEED_IDS.equipment.maquina_placas,
      kind: 'weight_stack',
      weightScaleId: SEED_IDS.scales.lbTower15,
      startingResistanceKg: null,
      resistanceVerified: false,
      notes: 'Ajusta el asiento a tu altura cómoda.',
    },
    {
      ...base('42000000-0000-4000-8000-000000000002', ts),
      gymId: defaultGym.id,
      name: 'Torre de Poleas Alta / Baja',
      exerciseId: SEED_IDS.exercises.jalonPecho,
      equipmentId: SEED_IDS.equipment.polea,
      kind: 'cable',
      weightScaleId: SEED_IDS.scales.lbTower15,
      startingResistanceKg: null,
      resistanceVerified: false,
      notes: 'Comparte escala en libras con el resto de poleas.',
    },
    {
      ...base('42000000-0000-4000-8000-000000000003', ts),
      gymId: defaultGym.id,
      name: 'Extensión de Cuádriceps',
      exerciseId: SEED_IDS.exercises.extensionCuadriceps,
      equipmentId: SEED_IDS.equipment.maquina_placas,
      kind: 'weight_stack',
      weightScaleId: SEED_IDS.scales.kgTower5,
      startingResistanceKg: null,
      resistanceVerified: false,
      notes: 'Respaldo posición 3.',
    },
    {
      ...base(PER_HANDLE_MACHINE_ID, ts),
      gymId: defaultGym.id,
      name: 'Polea con peso por agarradera (kg)',
      exerciseId: SEED_IDS.exercises.jalonPecho,
      equipmentId: SEED_IDS.equipment.polea,
      kind: 'cable',
      weightScaleId: SEED_IDS.scales.kgPerHandle,
      startingResistanceKg: null,
      resistanceVerified: false,
      notes: 'La etiqueta indica la resistencia de cada agarradera, no la suma de las dos.',
    },
  ];

  const defaultBars: Bar[] = [
    { ...base('43000000-0000-4000-8000-000000000001', ts), gymId: defaultGym.id, name: 'Barra Olímpica 20 kg', weightValue: 20, weightUnit: 'kg' },
    { ...base('43000000-0000-4000-8000-000000000002', ts), gymId: defaultGym.id, name: 'Barra Olímpica 15 kg', weightValue: 15, weightUnit: 'kg' },
    { ...base('43000000-0000-4000-8000-000000000003', ts), gymId: defaultGym.id, name: 'Barra Z (10 kg)', weightValue: 10, weightUnit: 'kg' },
    { ...base('43000000-0000-4000-8000-000000000004', ts), gymId: defaultGym.id, name: 'Barra estándar 45 lb', weightValue: 45, weightUnit: 'lb' },
  ];

  const defaultPlates: Plate[] = [
    { ...base('44000000-0000-4000-8000-000000000001', ts), gymId: defaultGym.id, weightValue: 25, weightUnit: 'kg', pairs: 2 },
    { ...base('44000000-0000-4000-8000-000000000002', ts), gymId: defaultGym.id, weightValue: 20, weightUnit: 'kg', pairs: 4 },
    { ...base('44000000-0000-4000-8000-000000000003', ts), gymId: defaultGym.id, weightValue: 15, weightUnit: 'kg', pairs: 2 },
    { ...base('44000000-0000-4000-8000-000000000004', ts), gymId: defaultGym.id, weightValue: 10, weightUnit: 'kg', pairs: 4 },
    { ...base('44000000-0000-4000-8000-000000000005', ts), gymId: defaultGym.id, weightValue: 5, weightUnit: 'kg', pairs: 4 },
    { ...base('44000000-0000-4000-8000-000000000006', ts), gymId: defaultGym.id, weightValue: 2.5, weightUnit: 'kg', pairs: 4 },
    { ...base('44000000-0000-4000-8000-000000000007', ts), gymId: defaultGym.id, weightValue: 1.25, weightUnit: 'kg', pairs: 4 },
  ];
  return { gym: defaultGym, scales: defaultScales, machines: defaultMachines, bars: defaultBars, plates: defaultPlates };
}

/**
 * Inicializa el catálogo base, escalas de ejemplo del gimnasio, preferencias por defecto
 * y clasificación excluida de Farmer Walk sin registrar datos personales ficticios.
 */
export async function ensureSeededDatabase(): Promise<void> {
  const existingVersion = await storageService.getSeedVersion();
  const exerciseCount = await db.exercises.count();
  if (existingVersion === SEED_VERSION && exerciseCount > 0) {
    await upgradeDefaultGym();
    return;
  }

  const ts = nowIso();
  const muscles = buildSeedMuscles(ts);
  const equipment = buildSeedEquipment(ts);
  const exercises = buildSeedExercises(ts);
  const substitutions = buildSeedSubstitutions(ts);

  const exerciseMuscles: ExerciseMuscle[] = exercises
    .filter((e) => e.primaryMuscleId)
    .map((e, i) => ({
      ...base(`31000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, ts),
      exerciseId: e.id,
      muscleId: e.primaryMuscleId!,
      role: 'primary',
    }));

  const defaultPreferences: Preferences = {
    ...base('00000000-0000-4000-8000-000000000002', ts),
    weightUnit: 'kg',
    distanceUnit: 'km',
    lengthUnit: 'cm',
    timezone: 'America/Bogota',
    locale: 'es-CO',
    restNormalSeconds: 90,
    restHeavySeconds: 150,
    restWarmupSeconds: 60,
    notifications: { restTimer: true, workoutReminder: false, reminderTime: null },
    rotation: { stablePercent: 70, cycleWeeks: 4 },
  };

  const defaultExercisePrefs: ExercisePreference[] = [
    {
      ...base('33000000-0000-4000-8000-000000000001', ts),
      exerciseId: SEED_IDS.exercises.farmerWalk,
      classification: 'excluded',
      reason: 'El usuario no desea realizar Farmer Walk',
    },
    {
      ...base('33000000-0000-4000-8000-000000000002', ts),
      exerciseId: SEED_IDS.exercises.pressPlanoBarra,
      classification: 'fixed',
      reason: 'Ejercicio principal de fuerza',
    },
    {
      ...base('33000000-0000-4000-8000-000000000003', ts),
      exerciseId: SEED_IDS.exercises.sentadillaLibre,
      classification: 'fixed',
      reason: 'Ejercicio principal de pierna',
    },
    {
      ...base('33000000-0000-4000-8000-000000000004', ts),
      exerciseId: SEED_IDS.exercises.pesoMuertoRumano,
      classification: 'fixed',
      reason: 'Ejercicio principal posterior',
    },
    {
      ...base('33000000-0000-4000-8000-000000000005', ts),
      exerciseId: SEED_IDS.exercises.jalonPecho,
      classification: 'fixed',
      reason: 'Ejercicio principal de espalda',
    },
    {
      ...base('33000000-0000-4000-8000-000000000006', ts),
      exerciseId: SEED_IDS.exercises.pressInclinadoMancuernas,
      classification: 'favorite',
      reason: 'Base de pecho superior',
    },
  ];

  await db.transaction(
    'rw',
    [
      db.muscles,
      db.equipment,
      db.exercises,
      db.exerciseMuscles,
      db.exerciseSubstitutions,
      db.exercisePreferences,
      db.preferences,
      db.gyms,
      db.weightScales,
      db.machines,
      db.bars,
      db.plates,
      db.localDumbbellRacks,
        db.syncOutbox,
    ],
    async () => {
      await db.muscles.bulkPut(muscles);
      await db.equipment.bulkPut(equipment);
      await db.exercises.bulkPut(exercises);
      await queueTemplate('muscles', muscles);
      await queueTemplate('equipment', equipment);
      await queueTemplate('exercises', exercises);
      await db.exerciseMuscles.bulkPut(exerciseMuscles);
      await db.exerciseSubstitutions.bulkPut(substitutions);

      if ((await db.exercisePreferences.count()) === 0) {
        await db.exercisePreferences.bulkPut(defaultExercisePrefs);
      }
      if ((await db.preferences.count()) === 0) {
        await db.preferences.put(defaultPreferences);
      }
      if ((await db.gyms.count()) === 0) {
        const gym = buildDefaultGym(ts);
        await db.gyms.put(gym.gym);
        await db.weightScales.bulkPut(gym.scales);
        await db.machines.bulkPut(gym.machines);
        await db.bars.bulkPut(gym.bars);
        await db.plates.bulkPut(gym.plates);
        await queueDefaultGym();
        await db.localDumbbellRacks.put({
          id: '45000000-0000-4000-8000-000000000001',
          gymId: SEED_IDS.gym,
          unit: 'kg',
          values: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40],
          updatedAt: ts,
        });
      }
    },
  );

  await storageService.setSeedVersion(SEED_VERSION);
}

/** Pone en cola las filas de fábrica del gimnasio que sigan en uso. */
async function queueDefaultGym(): Promise<void> {
  const tables = [
    ['gyms', db.gyms], ['weight-scales', db.weightScales], ['machines', db.machines], ['bars', db.bars], ['plates', db.plates],
  ] as const;
  for (const [entity, table] of tables) {
    const rows: { id: string; updatedAt: string; deletedAt: string | null }[] = await table.toArray();
    await queueTemplate(entity, rows.filter((r) => !r.deletedAt));
  }
}

/**
 * Instalaciones anteriores: añade la polea con peso por agarradera y envía al PC el gimnasio de fábrica,
 * que antes nunca salía del teléfono. Sólo se ejecuta una vez (la escala queda guardada aunque se borre).
 */
async function upgradeDefaultGym(): Promise<void> {
  await db.transaction('rw', [db.gyms, db.weightScales, db.machines, db.bars, db.plates, db.syncOutbox], async () => {
    if (await db.weightScales.get(SEED_IDS.scales.kgPerHandle)) return;
    const gym = buildDefaultGym(nowIso());
    const ownGym = (await db.gyms.toArray()).find((g) => !g.deletedAt);
    await db.weightScales.put(gym.scales.find((x) => x.id === SEED_IDS.scales.kgPerHandle)!);
    await db.machines.put({ ...gym.machines.find((x) => x.id === PER_HANDLE_MACHINE_ID)!, gymId: ownGym?.id ?? null });
    await queueDefaultGym();
  });
}

/**
 * Crea la rutina personal inicial de forma idempotente si el usuario la elige
 * en el onboarding o desde la pantalla de Rutinas.
 */
export async function installPersonalRoutineTemplate(): Promise<Routine> {
  const existing = await db.routines.get(SEED_IDS.routinePersonal);
  if (existing && !existing.deletedAt) {
    return existing;
  }
  const ts = nowIso();
  const { routine, days, exercises } = buildPersonalRoutineTemplate(ts);
  await db.transaction('rw', [db.routines, db.routineDays, db.routineExercises, db.syncOutbox], async () => {
    await queueTemplate('routines', [routine]);
    await queueTemplate('routine-days', days);
    await queueTemplate('routine-exercises', exercises);
    await db.routines.put(routine);
    await db.routineDays.bulkPut(days);
    await db.routineExercises.bulkPut(exercises);
  });
  return routine;
}

