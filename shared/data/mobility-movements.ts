/**
 * Catálogo base de movimientos de calentamiento, movilidad y vuelta a la calma (Release 1).
 *
 * - Datos compartidos backend/frontend: el backend los siembra como recurso `mobility-movements`
 *   (id = uuid estable derivado del slug, ver MOBILITY_MOVEMENT_IDS) y el frontend puede generar
 *   planes sin conexión con shared/logic/warmup.ts usando estos mismos datos.
 * - Los slugs `wu-*` y `cd-*` coinciden con los identificadores del catálogo del frontend
 *   (frontend/src/data/warmupCatalog.ts) para facilitar la migración.
 * - contentStatus 'pending': textos redactados a partir de principios generales de calentamiento
 *   (fuentes en MOVEMENT_SOURCES), SIN revisión de un profesional. No son tratamiento ni diagnóstico.
 * - mediaPath "diagram:<tipo>" = ilustración local del frontend (WarmupIllustration); null = sin ilustración.
 */
import type { ContentStatus, Joint, MovementFocus, MovementSide, MovementSource, MovementType } from '../types.js';

export interface MobilityMovementSeed {
  slug: string;
  name: string;
  movementType: MovementType;
  focus: MovementFocus[];
  muscleGroups: string[];
  joints: Joint[];
  defaultDurationSeconds: number;
  defaultReps: number | null;
  side: MovementSide;
  startPosition: string | null;
  steps: string[];
  breathing: string | null;
  commonErrors: string[];
  warnings: string[];
  equipment: string[];
  mediaPath: string | null;
  sources: MovementSource[];
  contentStatus: ContentStatus;
  alternatives: string[];
  intensity: 'low' | 'moderate';
}

export const MOVEMENT_SOURCES = {
  ramp: {
    title: 'Jeffreys I. (2007). Warm-up revisited: the RAMP method of optimising warm-ups. Professional Strength & Conditioning (UKSCA), 6:12–18.',
    url: null,
    note: 'Estructura Raise–Activate/Mobilise–Potentiate. No fija duraciones por fase: las duraciones de TRUE Gym son una decisión de diseño.',
  },
  stretch: {
    title: 'Behm DG, Blazevich AJ, Kay AD, McHugh M. (2016). Acute effects of muscle stretching on physical performance… Appl Physiol Nutr Metab 41(1):1–11.',
    url: 'https://doi.org/10.1139/apnm-2015-0235',
    note: 'Estiramiento estático ≥60 s por grupo muscular reduce el rendimiento (~4,6 %); <60 s tiene efecto pequeño. Se prioriza el trabajo dinámico antes de fuerza.',
  },
  dynamic: {
    title: 'Behm DG, Chaouachi A. (2011). A review of the acute effects of static and dynamic stretching on performance. Eur J Appl Physiol 111(11):2633–51.',
    url: 'https://doi.org/10.1007/s00421-011-1879-2',
    note: 'Recomienda actividad aeróbica suave, luego estiramientos dinámicos de gran amplitud y actividad específica.',
  },
  acsm: {
    title: "ACSM's Guidelines for Exercise Testing and Prescription (calentamiento y vuelta a la calma de 5–10 min de intensidad ligera a moderada).",
    url: null,
    note: 'Referencia general; verificar la redacción exacta en la edición vigente.',
  },
  cooldown: {
    title: 'Van Hooren B, Peake JM. (2018). Do we need a cool-down after exercise? Sports Med 48(7):1575–95.',
    url: 'https://doi.org/10.1007/s40279-018-0916-2',
    note: 'La vuelta a la calma activa tiene poco efecto sobre recuperación, agujetas o lesiones; se ofrece como opcional y breve.',
  },
} satisfies Record<string, MovementSource>;

const S = MOVEMENT_SOURCES;
const STOP = 'Detente si aparece dolor. Esta guía no sustituye la valoración de un profesional de la salud.';

type Def = Omit<MobilityMovementSeed, 'contentStatus' | 'warnings' | 'equipment' | 'mediaPath' | 'alternatives' | 'intensity' | 'breathing' | 'commonErrors' | 'startPosition' | 'defaultReps'> &
  Partial<Pick<MobilityMovementSeed, 'warnings' | 'equipment' | 'mediaPath' | 'alternatives' | 'intensity' | 'breathing' | 'commonErrors' | 'startPosition' | 'defaultReps'>>;
const m = (d: Def): MobilityMovementSeed => ({
  defaultReps: null,
  startPosition: null,
  breathing: 'Respira de forma continua; no contengas la respiración.',
  commonErrors: [],
  equipment: [],
  mediaPath: null,
  alternatives: [],
  intensity: 'low',
  contentStatus: 'pending',
  ...d,
  warnings: [...(d.warnings ?? []), STOP],
});

export const MOBILITY_MOVEMENTS: MobilityMovementSeed[] = [
  // ------------------------------------------------------------ General (elevar temperatura y pulso)
  m({
    slug: 'general-march', name: 'Marcha en el sitio con braceo', movementType: 'general', focus: ['general'],
    muscleGroups: ['cuerpo completo'], joints: ['tobillo', 'rodilla', 'cadera', 'hombro'], defaultDurationSeconds: 60, side: 'alternating',
    startPosition: 'De pie, pies al ancho de la cadera.',
    steps: ['Marcha elevando las rodillas a una altura cómoda.', 'Acompaña con braceo amplio.', 'Aumenta el ritmo de forma progresiva sin llegar a fatigarte.'],
    commonErrors: ['Empezar a un ritmo demasiado alto.'], alternatives: ['general-bike', 'general-walk'], intensity: 'moderate', sources: [S.ramp, S.acsm],
  }),
  m({
    slug: 'general-bike', name: 'Bicicleta estática suave', movementType: 'general', focus: ['general', 'legs'],
    muscleGroups: ['cuádriceps', 'glúteos', 'pantorrillas'], joints: ['tobillo', 'rodilla', 'cadera'], defaultDurationSeconds: 120, side: 'bilateral',
    startPosition: 'Sentado en la bicicleta con el sillín a la altura de la cadera.',
    steps: ['Pedalea con resistencia baja.', 'Sube ligeramente el ritmo en el último tercio.', 'Debes poder hablar con frases completas.'],
    equipment: ['bicicleta estática'], alternatives: ['general-march', 'general-walk'], intensity: 'moderate', sources: [S.ramp, S.acsm],
  }),
  m({
    slug: 'general-walk', name: 'Caminata rápida o cinta', movementType: 'general', focus: ['general', 'legs'],
    muscleGroups: ['cuerpo completo'], joints: ['tobillo', 'rodilla', 'cadera'], defaultDurationSeconds: 120, side: 'alternating',
    steps: ['Camina a paso ligero.', 'Mueve los brazos con naturalidad.', 'Aumenta el ritmo de forma gradual.'],
    equipment: ['cinta (opcional)'], alternatives: ['general-march', 'general-bike'], intensity: 'moderate', sources: [S.ramp, S.acsm],
  }),
  m({
    slug: 'general-row', name: 'Remoergómetro suave', movementType: 'general', focus: ['general', 'pull'],
    muscleGroups: ['espalda', 'piernas'], joints: ['tobillo', 'rodilla', 'cadera', 'hombro', 'codo'], defaultDurationSeconds: 120, side: 'bilateral',
    startPosition: 'Sentado en el remo con los pies sujetos.',
    steps: ['Empuja con las piernas y después tira con los brazos.', 'Vuelve en orden inverso: brazos, tronco, piernas.', 'Mantén una intensidad baja.'],
    commonErrors: ['Tirar con los brazos antes de extender las piernas.'], equipment: ['remoergómetro'], alternatives: ['general-bike', 'general-march'],
    intensity: 'moderate', sources: [S.ramp, S.acsm],
  }),
  // ------------------------------------------------------------ Movilidad tren superior
  m({
    slug: 'wu-shoulder-circles', name: 'Círculos de hombros', movementType: 'joint_mobility', focus: ['push', 'pull', 'arms'],
    muscleGroups: ['hombros', 'cintura escapular'], joints: ['hombro', 'escapula'], defaultDurationSeconds: 40, defaultReps: 10, side: 'bilateral',
    startPosition: 'De pie, brazos relajados a los lados.',
    steps: ['Dibuja círculos amplios y lentos con los hombros hacia delante.', 'Repite hacia atrás.', 'Aumenta la amplitud poco a poco sin forzar.'],
    commonErrors: ['Encoger el cuello.', 'Hacerlo con prisa.'], mediaPath: 'diagram:shoulder_circles', alternatives: ['arm-swings', 'wall-slides'], sources: [S.ramp, S.dynamic],
  }),
  m({
    slug: 'arm-swings', name: 'Balanceos de brazos cruzados', movementType: 'dynamic_stretch', focus: ['push'],
    muscleGroups: ['pecho', 'hombros'], joints: ['hombro'], defaultDurationSeconds: 40, defaultReps: 12, side: 'bilateral',
    startPosition: 'De pie, brazos abiertos a la altura del pecho.',
    steps: ['Cruza los brazos por delante del pecho.', 'Ábrelos de forma controlada hasta sentir el pecho estirado.', 'Alterna qué brazo queda arriba.'],
    commonErrors: ['Rebotar al final del recorrido.'], alternatives: ['wu-shoulder-circles'], sources: [S.dynamic],
  }),
  m({
    slug: 'wall-slides', name: 'Deslizamientos en pared', movementType: 'joint_mobility', focus: ['push', 'pull'],
    muscleGroups: ['hombros', 'trapecio inferior'], joints: ['hombro', 'escapula'], defaultDurationSeconds: 45, defaultReps: 10, side: 'bilateral',
    startPosition: 'Espalda y antebrazos apoyados en la pared, codos a 90°.',
    steps: ['Desliza los brazos hacia arriba sin despegar los antebrazos si es posible.', 'Baja de forma controlada llevando los codos hacia las costillas.'],
    commonErrors: ['Arquear la zona lumbar para ganar recorrido.'], alternatives: ['wu-shoulder-circles'], sources: [S.ramp],
  }),
  m({
    slug: 'wu-thoracic-rot', name: 'Rotaciones torácicas', movementType: 'joint_mobility', focus: ['push', 'pull'],
    muscleGroups: ['columna torácica', 'pecho'], joints: ['columna', 'hombro'], defaultDurationSeconds: 45, defaultReps: 8, side: 'each_side',
    startPosition: 'En cuadrupedia o de pie con la cadera estable.',
    steps: ['Lleva una mano a la nuca.', 'Gira la parte alta de la espalda hacia ese lado siguiendo el codo con la mirada.', 'Vuelve despacio y cambia de lado.'],
    breathing: 'Exhala al girar.', commonErrors: ['Girar desde la cadera en lugar de la espalda alta.'], mediaPath: 'diagram:thoracic_rotation',
    alternatives: ['wu-cat-cow'], sources: [S.ramp, S.dynamic],
  }),
  m({
    slug: 'wu-scap-control', name: 'Activación escapular y codos', movementType: 'activation', focus: ['push', 'pull', 'arms'],
    muscleGroups: ['hombros', 'codos', 'muñecas'], joints: ['escapula', 'codo', 'muneca'], defaultDurationSeconds: 40, defaultReps: 12, side: 'bilateral',
    startPosition: 'De pie con los brazos al frente.',
    steps: ['Junta y separa las escápulas sin doblar los codos.', 'Flexiona y extiende codos y muñecas con fluidez.'],
    mediaPath: 'diagram:scapular_control', alternatives: ['scap-pushup', 'wu-band-pull'], sources: [S.ramp],
  }),
  m({
    slug: 'scap-pushup', name: 'Flexiones escapulares en pared o banco', movementType: 'activation', focus: ['push'],
    muscleGroups: ['serrato anterior', 'hombros'], joints: ['escapula', 'hombro'], defaultDurationSeconds: 40, defaultReps: 10, side: 'bilateral',
    startPosition: 'Manos apoyadas en la pared o en un banco, brazos estirados.',
    steps: ['Sin doblar los codos, deja que el pecho baje juntando las escápulas.', 'Empuja el suelo/pared separándolas.', 'Movimiento corto y controlado.'],
    commonErrors: ['Doblar los codos.', 'Hundir la zona lumbar.'], alternatives: ['wu-scap-control'], sources: [S.ramp],
  }),
  m({
    slug: 'wu-band-pull', name: 'Aperturas escapulares con banda (band pull-apart)', movementType: 'activation', focus: ['pull', 'push'],
    muscleGroups: ['espalda alta', 'deltoides posterior'], joints: ['escapula', 'hombro'], defaultDurationSeconds: 45, defaultReps: 15, side: 'bilateral',
    startPosition: 'De pie, banda elástica ligera sujeta con los brazos al frente a la altura del pecho.',
    steps: ['Separa los brazos llevando la banda hacia el pecho.', 'Junta suavemente las escápulas.', 'Vuelve controlando la banda.'],
    commonErrors: ['Arquear la zona lumbar.', 'Usar una banda demasiado dura.'], equipment: ['banda elástica'], mediaPath: 'diagram:band_pull',
    alternatives: ['face-pull-light', 'wu-scap-control'], sources: [S.ramp],
  }),
  m({
    slug: 'face-pull-light', name: 'Face pull ligero en polea', movementType: 'activation', focus: ['pull', 'push'],
    muscleGroups: ['deltoides posterior', 'manguito rotador'], joints: ['hombro', 'escapula', 'codo'], defaultDurationSeconds: 45, defaultReps: 12, side: 'bilateral',
    startPosition: 'Polea alta con cuerda y peso muy ligero.',
    steps: ['Tira de la cuerda hacia la cara separando las manos.', 'Codos altos y escápulas juntas al final.', 'Vuelve despacio.'],
    commonErrors: ['Usar demasiado peso.'], equipment: ['polea'], alternatives: ['wu-band-pull'], sources: [S.ramp],
  }),
  m({
    slug: 'elbow-circles', name: 'Flexo-extensión de codos con giro de antebrazo', movementType: 'joint_mobility', focus: ['arms'],
    muscleGroups: ['bíceps', 'tríceps', 'antebrazo'], joints: ['codo', 'muneca'], defaultDurationSeconds: 40, defaultReps: 12, side: 'bilateral',
    startPosition: 'De pie, brazos a los lados.',
    steps: ['Dobla y estira los codos por completo.', 'Gira las palmas hacia arriba y hacia abajo al mismo tiempo.'],
    alternatives: ['wu-scap-control'], sources: [S.ramp],
  }),
  m({
    slug: 'wrist-circles', name: 'Círculos de muñecas', movementType: 'joint_mobility', focus: ['arms', 'grip', 'push'],
    muscleGroups: ['antebrazo'], joints: ['muneca'], defaultDurationSeconds: 30, defaultReps: 10, side: 'bilateral',
    startPosition: 'Manos entrelazadas o puños suaves al frente.',
    steps: ['Dibuja círculos lentos con las muñecas en un sentido.', 'Repite en el otro sentido.'],
    alternatives: ['grip-pumps'], sources: [S.ramp],
  }),
  m({
    slug: 'grip-pumps', name: 'Abrir y cerrar manos (activación de agarre)', movementType: 'activation', focus: ['grip', 'arms', 'pull'],
    muscleGroups: ['antebrazo', 'manos'], joints: ['muneca'], defaultDurationSeconds: 30, defaultReps: 20, side: 'bilateral',
    steps: ['Abre las manos estirando los dedos.', 'Cierra en puño firme sin apretar al máximo.', 'Repite a ritmo constante.'],
    alternatives: ['wrist-circles'], sources: [S.ramp],
  }),
  // ------------------------------------------------------------ Preparación específica (tren superior)
  m({
    slug: 'specific-light-press', name: 'Empuje ligero de activación', movementType: 'specific_prep', focus: ['push'],
    muscleGroups: ['pecho', 'hombros', 'tríceps'], joints: ['hombro', 'codo'], defaultDurationSeconds: 45, defaultReps: 12, side: 'bilateral',
    startPosition: 'Con el primer ejercicio de empuje del día (o flexiones inclinadas) usando una carga muy ligera.',
    steps: ['Realiza el patrón del ejercicio principal con carga muy ligera.', 'Recorrido completo y controlado.', 'No debe generar fatiga.'],
    alternatives: ['scap-pushup'], intensity: 'moderate', sources: [S.ramp],
  }),
  m({
    slug: 'specific-light-pulldown', name: 'Tracción ligera de activación', movementType: 'specific_prep', focus: ['pull'],
    muscleGroups: ['dorsales', 'bíceps'], joints: ['hombro', 'codo', 'escapula'], defaultDurationSeconds: 45, defaultReps: 12, side: 'bilateral',
    startPosition: 'En el jalón o remo del día con una carga muy ligera.',
    steps: ['Inicia el movimiento llevando las escápulas hacia abajo y atrás.', 'Completa el recorrido sin balanceo.', 'No debe generar fatiga.'],
    equipment: ['polea'], alternatives: ['wu-band-pull'], intensity: 'moderate', sources: [S.ramp],
  }),
  m({
    slug: 'specific-light-arms', name: 'Curl y extensión ligeros en polea', movementType: 'specific_prep', focus: ['arms'],
    muscleGroups: ['bíceps', 'tríceps'], joints: ['codo', 'muneca'], defaultDurationSeconds: 45, defaultReps: 12, side: 'bilateral',
    startPosition: 'Polea baja/alta con peso muy ligero.',
    steps: ['Alterna una serie corta de curl y una de extensión de tríceps.', 'Codos quietos junto al cuerpo.'],
    equipment: ['polea'], alternatives: ['elbow-circles'], intensity: 'moderate', sources: [S.ramp],
  }),
  // ------------------------------------------------------------ Movilidad y preparación tren inferior
  m({
    slug: 'ankle-rocks', name: 'Balanceos de tobillo hacia la pared', movementType: 'joint_mobility', focus: ['legs'],
    muscleGroups: ['pantorrillas'], joints: ['tobillo'], defaultDurationSeconds: 40, defaultReps: 10, side: 'each_side',
    startPosition: 'En zancada corta frente a una pared, manos apoyadas.',
    steps: ['Lleva la rodilla delantera hacia la pared sin levantar el talón.', 'Vuelve y repite; cambia de pierna.'],
    commonErrors: ['Despegar el talón.', 'Dejar que la rodilla caiga hacia dentro.'], alternatives: ['wu-squat-pry'], sources: [S.ramp],
  }),
  m({
    slug: 'wu-leg-swing', name: 'Balanceos controlados de pierna', movementType: 'dynamic_stretch', focus: ['legs'],
    muscleGroups: ['isquiotibiales', 'flexores de cadera', 'aductores'], joints: ['cadera'], defaultDurationSeconds: 45, defaultReps: 10, side: 'each_side',
    startPosition: 'De pie junto a un apoyo.',
    steps: ['Balancea una pierna adelante y atrás aumentando la amplitud poco a poco.', 'Después de lado a lado.', 'Cambia de pierna.'],
    commonErrors: ['Lanzar la pierna sin control.', 'Arquear la espalda.'], mediaPath: 'diagram:leg_swing', alternatives: ['wu-hip-opener'], sources: [S.dynamic, S.ramp],
  }),
  m({
    slug: 'wu-hip-opener', name: 'Aperturas de cadera controladas', movementType: 'joint_mobility', focus: ['legs'],
    muscleGroups: ['cadera', 'glúteos'], joints: ['cadera'], defaultDurationSeconds: 45, defaultReps: 8, side: 'each_side',
    startPosition: 'De pie, con apoyo si lo necesitas.',
    steps: ['Eleva la rodilla al frente.', 'Ábrela hacia el lado en un círculo amplio.', 'Baja y repite; cambia de pierna.'],
    mediaPath: 'diagram:hip_opener', alternatives: ['wu-leg-swing'], sources: [S.ramp],
  }),
  m({
    slug: 'wu-squat-pry', name: 'Sentadilla profunda asistida', movementType: 'joint_mobility', focus: ['legs'],
    muscleGroups: ['cadera', 'aductores', 'tobillos'], joints: ['tobillo', 'rodilla', 'cadera'], defaultDurationSeconds: 50, side: 'bilateral',
    startPosition: 'De pie sujetando un soporte fijo.',
    steps: ['Baja a una sentadilla tan profunda como sea cómodo.', 'Empuja suavemente las rodillas hacia fuera con los codos.', 'Sube y baja varias veces en lugar de quedarte quieto mucho tiempo.'],
    mediaPath: 'diagram:squat_pry', alternatives: ['bodyweight-squat', 'ankle-rocks'], sources: [S.ramp, S.dynamic],
  }),
  m({
    slug: 'glute-bridge', name: 'Puente de glúteo', movementType: 'activation', focus: ['legs', 'core'],
    muscleGroups: ['glúteos', 'isquiotibiales'], joints: ['cadera'], defaultDurationSeconds: 40, defaultReps: 12, side: 'bilateral',
    startPosition: 'Boca arriba, rodillas dobladas y pies apoyados.',
    steps: ['Eleva la cadera apretando los glúteos.', 'Mantén un segundo arriba.', 'Baja de forma controlada.'],
    breathing: 'Exhala al subir.', commonErrors: ['Arquear la zona lumbar en lugar de extender la cadera.'], alternatives: ['hip-hinge-drill'], sources: [S.ramp],
  }),
  m({
    slug: 'bodyweight-squat', name: 'Sentadilla con peso corporal', movementType: 'specific_prep', focus: ['legs'],
    muscleGroups: ['cuádriceps', 'glúteos'], joints: ['tobillo', 'rodilla', 'cadera'], defaultDurationSeconds: 45, defaultReps: 12, side: 'bilateral',
    startPosition: 'De pie, pies algo más abiertos que la cadera.',
    steps: ['Baja controlando hasta una profundidad cómoda.', 'Rodillas en la dirección de los pies.', 'Sube a ritmo moderado.'],
    commonErrors: ['Rodillas hacia dentro.', 'Despegar los talones.'], alternatives: ['wu-squat-pry'], intensity: 'moderate', sources: [S.ramp],
  }),
  m({
    slug: 'reverse-lunge-reach', name: 'Zancada atrás con alcance', movementType: 'dynamic_stretch', focus: ['legs'],
    muscleGroups: ['flexores de cadera', 'cuádriceps', 'glúteos'], joints: ['cadera', 'rodilla', 'tobillo'], defaultDurationSeconds: 45, defaultReps: 6, side: 'alternating',
    startPosition: 'De pie.',
    steps: ['Da un paso atrás y baja a zancada.', 'Eleva los brazos por encima de la cabeza.', 'Vuelve y alterna la pierna.'],
    commonErrors: ['Perder el equilibrio por un paso demasiado largo.'], alternatives: ['wu-leg-swing'], intensity: 'moderate', sources: [S.dynamic],
  }),
  m({
    slug: 'hip-hinge-drill', name: 'Bisagra de cadera con palo', movementType: 'specific_prep', focus: ['legs', 'pull'],
    muscleGroups: ['isquiotibiales', 'glúteos', 'erectores'], joints: ['cadera', 'columna'], defaultDurationSeconds: 40, defaultReps: 10, side: 'bilateral',
    startPosition: 'De pie con un palo apoyado en la espalda (cabeza, espalda alta y sacro).',
    steps: ['Lleva la cadera atrás manteniendo los tres puntos de contacto.', 'Rodillas ligeramente flexionadas.', 'Vuelve empujando la cadera al frente.'],
    commonErrors: ['Redondear la espalda.'], equipment: ['palo o barra ligera'], alternatives: ['glute-bridge'], sources: [S.ramp],
  }),
  m({
    slug: 'wu-cat-cow', name: 'Gato-camello', movementType: 'joint_mobility', focus: ['core', 'general'],
    muscleGroups: ['columna'], joints: ['columna'], defaultDurationSeconds: 45, defaultReps: 8, side: 'bilateral',
    startPosition: 'En cuadrupedia, manos bajo los hombros y rodillas bajo la cadera.',
    steps: ['Redondea la espalda llevando la mirada al ombligo.', 'Después arquea suavemente mirando al frente.', 'Movimiento lento y continuo.'],
    breathing: 'Exhala al redondear, inhala al arquear.', mediaPath: 'diagram:cat_cow', alternatives: ['wu-thoracic-rot'], sources: [S.ramp],
  }),
  // ------------------------------------------------------------ Vuelta a la calma
  m({
    slug: 'cd-walk', name: 'Caminata suave', movementType: 'cooldown', focus: ['general'],
    muscleGroups: ['cuerpo completo'], joints: ['tobillo', 'rodilla', 'cadera'], defaultDurationSeconds: 120, side: 'alternating',
    steps: ['Camina a paso tranquilo.', 'Deja que la respiración vuelva a la normalidad.'],
    alternatives: ['cd-breathing'], sources: [S.cooldown, S.acsm],
  }),
  m({
    slug: 'cd-breathing', name: 'Respiración diafragmática', movementType: 'breathing', focus: ['general'],
    muscleGroups: ['diafragma'], joints: [], defaultDurationSeconds: 45, defaultReps: 5, side: 'bilateral',
    startPosition: 'Sentado o tumbado boca arriba.',
    steps: ['Coloca una mano en el abdomen.', 'Inhala por la nariz notando cómo sube el abdomen.', 'Exhala lentamente por la boca.'],
    breathing: 'Exhalación más larga que la inhalación.', mediaPath: 'diagram:breathing', alternatives: ['cd-walk'], sources: [S.cooldown],
  }),
  m({
    slug: 'cd-cat-cow', name: 'Gato-camello suave', movementType: 'cooldown', focus: ['core', 'general'],
    muscleGroups: ['columna'], joints: ['columna'], defaultDurationSeconds: 40, defaultReps: 6, side: 'bilateral',
    startPosition: 'En cuadrupedia.', steps: ['Alterna redondear y arquear la espalda despacio.'],
    mediaPath: 'diagram:cat_cow', alternatives: ['cd-breathing'], sources: [S.cooldown],
  }),
  m({
    slug: 'cd-chest-open', name: 'Estiramiento de pecho en marco de puerta', movementType: 'static_stretch', focus: ['push'],
    muscleGroups: ['pecho', 'hombro anterior'], joints: ['hombro'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'Antebrazo apoyado en el marco de una puerta, codo a la altura del hombro.',
    steps: ['Gira el cuerpo suavemente hacia el lado contrario.', 'Mantén una tensión suave, sin dolor.', 'Cambia de lado.'],
    mediaPath: 'diagram:chest_stretch', alternatives: ['arm-swings'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-hamstring', name: 'Estiramiento de isquiotibiales', movementType: 'static_stretch', focus: ['legs'],
    muscleGroups: ['isquiotibiales'], joints: ['cadera', 'rodilla'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'De pie con un talón apoyado en un escalón bajo o sentado con una pierna estirada.',
    steps: ['Inclina el tronco desde la cadera con la espalda recta.', 'Mantén una tensión suave.', 'Cambia de pierna.'],
    mediaPath: 'diagram:hamstring_stretch', alternatives: ['wu-leg-swing'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-quad', name: 'Estiramiento de cuádriceps de pie', movementType: 'static_stretch', focus: ['legs'],
    muscleGroups: ['cuádriceps'], joints: ['rodilla', 'cadera'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'De pie con un apoyo.', steps: ['Sujeta el empeine y lleva el talón hacia el glúteo.', 'Rodillas juntas y cadera ligeramente adelantada.', 'Cambia de pierna.'],
    alternatives: ['cd-hip-flexor'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-hip-flexor', name: 'Estiramiento de flexores de cadera en zancada', movementType: 'static_stretch', focus: ['legs'],
    muscleGroups: ['flexores de cadera'], joints: ['cadera'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'Rodilla trasera apoyada en una superficie acolchada.', steps: ['Lleva la cadera al frente apretando el glúteo de la pierna trasera.', 'Cambia de lado.'],
    alternatives: ['cd-quad'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-calf', name: 'Estiramiento de pantorrilla en pared', movementType: 'static_stretch', focus: ['legs'],
    muscleGroups: ['pantorrillas'], joints: ['tobillo'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'Manos en la pared, una pierna atrás con el talón apoyado.', steps: ['Inclínate hacia la pared sin levantar el talón trasero.', 'Cambia de pierna.'],
    alternatives: ['ankle-rocks'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-lat', name: 'Estiramiento de dorsal con apoyo', movementType: 'static_stretch', focus: ['pull'],
    muscleGroups: ['dorsales'], joints: ['hombro', 'columna'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'Manos apoyadas en un soporte a la altura de la cadera.', steps: ['Lleva la cadera atrás dejando caer el pecho.', 'Inclina ligeramente hacia un lado para enfatizar cada dorsal.'],
    alternatives: ['wu-cat-cow'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-triceps', name: 'Estiramiento de tríceps por encima de la cabeza', movementType: 'static_stretch', focus: ['arms', 'push'],
    muscleGroups: ['tríceps'], joints: ['hombro', 'codo'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'De pie, un brazo flexionado detrás de la cabeza.', steps: ['Con la otra mano empuja suavemente el codo.', 'Cambia de brazo.'],
    alternatives: ['cd-chest-open'], sources: [S.stretch, S.cooldown],
  }),
  m({
    slug: 'cd-forearm', name: 'Estiramiento de flexores y extensores del antebrazo', movementType: 'static_stretch', focus: ['arms', 'grip'],
    muscleGroups: ['antebrazo'], joints: ['muneca', 'codo'], defaultDurationSeconds: 30, side: 'each_side',
    startPosition: 'Brazo estirado al frente.', steps: ['Con la otra mano lleva los dedos hacia atrás (palma arriba).', 'Después hacia abajo (palma abajo).', 'Cambia de brazo.'],
    alternatives: ['wrist-circles'], sources: [S.stretch, S.cooldown],
  }),
];

/** Movimientos de aproximación genéricos del frontend que el backend representa como pasos 'approach'. */
export const FRONTEND_RAMP_SLUG = 'wu-ramp-sets';
