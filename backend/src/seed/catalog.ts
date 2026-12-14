/**
 * Catálogo base global (user_id NULL). IDs deterministas → la siembra es idempotente y estable entre
 * instalaciones/dispositivos. Las instrucciones técnicas quedan VACÍAS con contentStatus 'pending':
 * no se inventan instrucciones; se completan con RepDB (scripts/import-repdb.ts) o por el usuario.
 */
import type { DB } from '../db/database.js';
import { get, run, transaction } from '../db/database.js';
import { normalizeText, nowIso, stableUuid } from '../lib/util.js';
import { MOBILITY_MOVEMENTS } from '../../../shared/data/mobility-movements.js';
import type { LoadType, Laterality, WeightEntryMode, TrackingMode } from '../../../shared/types.js';

export const MUSCLES: Array<[slug: string, name: string, region: string]> = [
  ['pecho', 'Pecho', 'tren_superior'],
  ['deltoide_anterior', 'Deltoides anterior', 'hombro'],
  ['deltoide_lateral', 'Deltoides lateral', 'hombro'],
  ['deltoide_posterior', 'Deltoides posterior', 'hombro'],
  ['triceps', 'Tríceps', 'brazo'],
  ['biceps', 'Bíceps', 'brazo'],
  ['braquial', 'Braquial', 'brazo'],
  ['braquiorradial', 'Braquiorradial', 'antebrazo'],
  ['flexores_antebrazo', 'Flexores del antebrazo', 'antebrazo'],
  ['extensores_antebrazo', 'Extensores del antebrazo', 'antebrazo'],
  ['dorsal_ancho', 'Dorsal ancho', 'espalda'],
  ['trapecio', 'Trapecio', 'espalda'],
  ['romboides', 'Romboides', 'espalda'],
  ['erectores', 'Erectores espinales', 'espalda'],
  ['cuadriceps', 'Cuádriceps', 'pierna'],
  ['isquiotibiales', 'Isquiotibiales', 'pierna'],
  ['gluteos', 'Glúteos', 'pierna'],
  ['aductores', 'Aductores', 'pierna'],
  ['abductores', 'Abductores', 'pierna'],
  ['pantorrillas', 'Pantorrillas', 'pierna'],
  ['abdomen', 'Abdomen', 'core'],
  ['cardiovascular', 'Sistema cardiovascular', 'general'],
  ['cuerpo_completo', 'Cuerpo completo', 'general'],
];

export const EQUIPMENT: Array<[slug: string, name: string]> = [
  ['barra', 'Barra'],
  ['barra_z', 'Barra Z'],
  ['mancuernas', 'Mancuernas'],
  ['polea', 'Polea'],
  ['maquina', 'Máquina'],
  ['maquina_smith', 'Máquina Smith'],
  ['banda', 'Banda elástica'],
  ['peso_corporal', 'Peso corporal'],
  ['maquina_asistida', 'Máquina asistida'],
  ['barra_dominadas', 'Barra de dominadas'],
  ['bicicleta', 'Bicicleta'],
  ['ninguno', 'Ninguno'],
];

export interface SeedExercise {
  slug: string;
  name: string;
  aliases?: string[];
  primary: string;
  secondary?: string[];
  equipment: string;
  load: LoadType;
  laterality?: Laterality;
  mode?: WeightEntryMode;
  tracking?: TrackingMode;
  pattern: string;
}

const db_ = (slug: string, name: string, primary: string, secondary: string[], pattern: string, aliases: string[] = [], laterality: Laterality = 'bilateral'): SeedExercise =>
  ({ slug, name, primary, secondary, pattern, aliases, equipment: 'mancuernas', load: 'dumbbell', mode: 'per_hand', laterality });

export const EXERCISES: SeedExercise[] = [
  // Pecho
  { slug: 'press-inclinado-barra', name: 'Press inclinado con barra', aliases: ['Press de Banca Inclinado (Barra)'], primary: 'pecho', secondary: ['deltoide_anterior', 'triceps'], equipment: 'barra', load: 'barbell', pattern: 'empuje_horizontal_inclinado' },
  db_('press-inclinado-mancuernas', 'Press inclinado con mancuernas', 'pecho', ['deltoide_anterior', 'triceps'], 'empuje_horizontal_inclinado', ['Press de Banca Inclinado (Mancuerna)']),
  { slug: 'press-inclinado-smith', name: 'Press inclinado en máquina Smith', primary: 'pecho', secondary: ['deltoide_anterior', 'triceps'], equipment: 'maquina_smith', load: 'smith', pattern: 'empuje_horizontal_inclinado' },
  { slug: 'press-banca-barra', name: 'Press de banca con barra', aliases: ['Press de Banca (Barra)', 'Press plano con barra'], primary: 'pecho', secondary: ['deltoide_anterior', 'triceps'], equipment: 'barra', load: 'barbell', pattern: 'empuje_horizontal' },
  db_('press-banca-mancuernas', 'Press de banca con mancuernas', 'pecho', ['deltoide_anterior', 'triceps'], 'empuje_horizontal', ['Press plano con mancuernas']),
  { slug: 'aperturas-polea', name: 'Aperturas en polea', aliases: ['Cruce de poleas'], primary: 'pecho', secondary: ['deltoide_anterior'], equipment: 'polea', load: 'cable', pattern: 'aperturas_pecho' },
  { slug: 'aperturas-banda', name: 'Aperturas con banda', aliases: ['Aperturas (Banda)'], primary: 'pecho', secondary: ['deltoide_anterior'], equipment: 'banda', load: 'band', pattern: 'aperturas_pecho' },
  { slug: 'peck-deck', name: 'Mariposa (peck deck)', aliases: ['Mariposa (Pec Deck)', 'Máquina peck deck'], primary: 'pecho', secondary: ['deltoide_anterior'], equipment: 'maquina', load: 'machine_weight', pattern: 'aperturas_pecho' },
  // Hombro
  db_('press-hombro-mancuernas', 'Press de hombro con mancuernas', 'deltoide_anterior', ['deltoide_lateral', 'triceps'], 'empuje_vertical', ['Press de Hombros (Mancuerna)']),
  { slug: 'press-militar-barra', name: 'Press militar con barra', aliases: ['Press militar'], primary: 'deltoide_anterior', secondary: ['deltoide_lateral', 'triceps'], equipment: 'barra', load: 'barbell', pattern: 'empuje_vertical' },
  { slug: 'press-hombro-maquina', name: 'Press de hombro en máquina', primary: 'deltoide_anterior', secondary: ['deltoide_lateral', 'triceps'], equipment: 'maquina', load: 'machine_weight', pattern: 'empuje_vertical' },
  db_('elevaciones-laterales-mancuernas', 'Elevaciones laterales con mancuernas', 'deltoide_lateral', [], 'elevacion_lateral', ['Elevación Lateral (Mancuerna)', 'Elevacion Laterales (Mancuerna)', 'Elevaciones laterales']),
  { slug: 'elevaciones-laterales-polea', name: 'Elevación lateral en polea', primary: 'deltoide_lateral', equipment: 'polea', load: 'cable', laterality: 'unilateral', mode: 'per_side', pattern: 'elevacion_lateral' },
  db_('pajaritos-mancuernas', 'Pajaritos con mancuernas', 'deltoide_posterior', ['romboides', 'trapecio'], 'deltoide_posterior', ['Elevaciones posteriores', 'Pajaritos']),
  { slug: 'posterior-maquina', name: 'Vuelos posteriores en máquina', aliases: ['Vuelos Posteriores (Máquina)', 'Posterior en máquina'], primary: 'deltoide_posterior', secondary: ['romboides', 'trapecio'], equipment: 'maquina', load: 'machine_weight', pattern: 'deltoide_posterior' },
  { slug: 'face-pull', name: 'Face pull', aliases: ['Tirón a la Cara'], primary: 'deltoide_posterior', secondary: ['trapecio', 'romboides'], equipment: 'polea', load: 'cable', pattern: 'tiron_cara' },
  { slug: 'remo-alto-polea', name: 'Remo alto en polea', primary: 'deltoide_posterior', secondary: ['trapecio', 'deltoide_lateral'], equipment: 'polea', load: 'cable', pattern: 'tiron_cara' },
  // Tríceps
  { slug: 'press-frances-barra', name: 'Press francés con barra', aliases: ['Press Francés (Barra)', 'Press francés'], primary: 'triceps', equipment: 'barra_z', load: 'barbell', pattern: 'extension_triceps_acostado' },
  db_('press-frances-mancuernas', 'Press francés con mancuernas', 'triceps', [], 'extension_triceps_acostado'),
  { slug: 'pushdown-polea', name: 'Push down en polea', aliases: ['Jalón de Tríceps en Polea', 'Extensión de tríceps en polea'], primary: 'triceps', equipment: 'polea', load: 'cable', pattern: 'extension_triceps_polea' },
  { slug: 'fondos-triceps', name: 'Fondos para tríceps', aliases: ['Fondos en paralelas'], primary: 'triceps', secondary: ['pecho', 'deltoide_anterior'], equipment: 'peso_corporal', load: 'bodyweight', pattern: 'fondos' },
  { slug: 'fondos-asistidos', name: 'Fondos asistidos en máquina', aliases: ['Fondos (Asistidos)'], primary: 'triceps', secondary: ['pecho', 'deltoide_anterior'], equipment: 'maquina_asistida', load: 'assisted', pattern: 'fondos' },
  { slug: 'fondos-lastre', name: 'Fondos con lastre', primary: 'triceps', secondary: ['pecho', 'deltoide_anterior'], equipment: 'peso_corporal', load: 'bodyweight_plus', pattern: 'fondos' },
  { slug: 'extension-triceps-overhead-polea', name: 'Extensión de tríceps por encima de la cabeza en polea', aliases: ['Extensión de tríceps por encima de la cabeza (cable)', 'Extensión de tríceps por encima de la cabeza'], primary: 'triceps', equipment: 'polea', load: 'cable', pattern: 'extension_triceps_overhead' },
  db_('extension-triceps-overhead-mancuerna', 'Extensión de tríceps por encima de la cabeza con mancuerna', 'triceps', [], 'extension_triceps_overhead'),
  // Bíceps
  { slug: 'curl-polea', name: 'Curl de bíceps en polea', aliases: ['Curl de Bíceps (Cable)', 'Curl en polea'], primary: 'biceps', secondary: ['braquial'], equipment: 'polea', load: 'cable', pattern: 'flexion_codo' },
  db_('curl-mancuernas', 'Curl con mancuernas', 'biceps', ['braquial'], 'flexion_codo', ['Curl de bíceps con mancuernas'], 'alternating'),
  { slug: 'curl-barra', name: 'Curl con barra', primary: 'biceps', secondary: ['braquial'], equipment: 'barra', load: 'barbell', pattern: 'flexion_codo' },
  db_('curl-martillo-mancuernas', 'Curl martillo con mancuernas', 'braquial', ['braquiorradial', 'biceps'], 'flexion_codo_neutra', ['Curl Martillo (Mancuerna)', 'Curl martillo']),
  db_('curl-martillo-cruzado', 'Curl martillo cruzado', 'braquial', ['braquiorradial', 'biceps'], 'flexion_codo_neutra', ['Curl de Martillo Cruzado'], 'alternating'),
  { slug: 'curl-martillo-cuerda', name: 'Curl martillo en polea con cuerda', primary: 'braquial', secondary: ['braquiorradial', 'biceps'], equipment: 'polea', load: 'cable', pattern: 'flexion_codo_neutra' },
  // Antebrazo
  { slug: 'curl-muneca-barra', name: 'Curl de muñeca con barra (palmas arriba)', aliases: ['Curl de Muñeca Palmas arriba', 'Curl de muñeca'], primary: 'flexores_antebrazo', equipment: 'barra', load: 'barbell', pattern: 'flexion_muneca' },
  db_('curl-muneca-mancuerna', 'Curl de muñeca con mancuerna', 'flexores_antebrazo', [], 'flexion_muneca', [], 'unilateral'),
  { slug: 'curl-muneca-inverso', name: 'Curl de muñeca inverso (palmas abajo)', aliases: ['Extensión de muñeca'], primary: 'extensores_antebrazo', equipment: 'barra', load: 'barbell', pattern: 'extension_muneca' },
  { slug: 'curl-inverso-barra-z', name: 'Curl inverso con barra Z', aliases: ['Curl inverso'], primary: 'braquiorradial', secondary: ['extensores_antebrazo', 'braquial'], equipment: 'barra_z', load: 'barbell', pattern: 'curl_inverso' },
  { slug: 'curl-inverso-polea', name: 'Curl inverso en polea', aliases: ['Curl Invertido (Cable)'], primary: 'braquiorradial', secondary: ['extensores_antebrazo', 'braquial'], equipment: 'polea', load: 'cable', pattern: 'curl_inverso' },
  { slug: 'farmer-walk', name: 'Farmer walk (caminata con mancuernas)', aliases: ['Caminata del granjero', 'Caminata con mancuernas pesadas'], primary: 'flexores_antebrazo', secondary: ['trapecio', 'abdomen'], equipment: 'mancuernas', load: 'dumbbell', mode: 'per_hand', tracking: 'weight_time', pattern: 'agarre_carga' },
  { slug: 'sosten-estatico-mancuernas', name: 'Sostén estático con mancuernas (agarre)', aliases: ['Agarre isométrico con mancuernas'], primary: 'flexores_antebrazo', secondary: ['trapecio'], equipment: 'mancuernas', load: 'dumbbell', mode: 'per_hand', tracking: 'weight_time', pattern: 'agarre_isometrico' },
  { slug: 'colgarse-barra', name: 'Colgarse de la barra (dead hang)', primary: 'flexores_antebrazo', secondary: ['dorsal_ancho'], equipment: 'barra_dominadas', load: 'bodyweight', tracking: 'time', pattern: 'agarre_isometrico' },
  // Espalda
  { slug: 'jalon-pecho-polea', name: 'Jalón al pecho en polea', aliases: ['Jalón al Pecho (Cable)', 'Jalón al pecho'], primary: 'dorsal_ancho', secondary: ['biceps', 'romboides'], equipment: 'polea', load: 'cable', pattern: 'traccion_vertical' },
  { slug: 'jalon-agarre-cerrado', name: 'Jalón con agarre cerrado', primary: 'dorsal_ancho', secondary: ['biceps', 'romboides'], equipment: 'polea', load: 'cable', pattern: 'traccion_vertical' },
  { slug: 'remo-polea-baja', name: 'Remo sentado en polea baja (agarre cerrado)', aliases: ['Remo Sentado con Cable', 'Remo con agarre cerrado', 'Remo en polea baja'], primary: 'dorsal_ancho', secondary: ['romboides', 'biceps', 'trapecio'], equipment: 'polea', load: 'cable', pattern: 'traccion_horizontal' },
  { slug: 'remo-polea-agarre-recto', name: 'Remo sentado en polea con barra recta', aliases: ['Remo Sentado con Cable - Agarre Recto'], primary: 'dorsal_ancho', secondary: ['romboides', 'biceps', 'trapecio'], equipment: 'polea', load: 'cable', pattern: 'traccion_horizontal' },
  { slug: 'remo-barra', name: 'Remo con barra', aliases: ['Remo Inclinado (Barra)'], primary: 'romboides', secondary: ['dorsal_ancho', 'trapecio', 'deltoide_posterior', 'erectores'], equipment: 'barra', load: 'barbell', pattern: 'traccion_horizontal' },
  db_('remo-mancuerna', 'Remo con mancuerna', 'dorsal_ancho', ['romboides', 'deltoide_posterior'], 'traccion_horizontal', ['Remo a una mano'], 'unilateral'),
  { slug: 'remo-maquina', name: 'Remo en máquina', aliases: ['Remo Sentado (Máquina)'], primary: 'romboides', secondary: ['dorsal_ancho', 'trapecio'], equipment: 'maquina', load: 'machine_weight', pattern: 'traccion_horizontal' },
  // Pierna
  { slug: 'sentadilla-barra', name: 'Sentadilla libre con barra', aliases: ['Sentadilla'], primary: 'cuadriceps', secondary: ['gluteos', 'aductores', 'erectores'], equipment: 'barra', load: 'barbell', pattern: 'sentadilla' },
  { slug: 'sentadilla-smith', name: 'Sentadilla en máquina Smith', primary: 'cuadriceps', secondary: ['gluteos', 'aductores'], equipment: 'maquina_smith', load: 'smith', pattern: 'sentadilla' },
  { slug: 'hip-thrust', name: 'Hip thrust', aliases: ['Empuje de cadera'], primary: 'gluteos', secondary: ['isquiotibiales'], equipment: 'barra', load: 'barbell', pattern: 'extension_cadera' },
  { slug: 'peso-muerto-rumano', name: 'Peso muerto rumano', primary: 'isquiotibiales', secondary: ['gluteos', 'erectores'], equipment: 'barra', load: 'barbell', pattern: 'bisagra_cadera' },
  { slug: 'prensa-pierna', name: 'Prensa de pierna', primary: 'cuadriceps', secondary: ['gluteos'], equipment: 'maquina', load: 'machine_weight', pattern: 'prensa' },
  { slug: 'extension-cuadriceps', name: 'Extensión de cuádriceps', primary: 'cuadriceps', equipment: 'maquina', load: 'machine_weight', pattern: 'extension_rodilla' },
  { slug: 'curl-femoral-acostado', name: 'Curl femoral acostado', primary: 'isquiotibiales', equipment: 'maquina', load: 'machine_weight', pattern: 'flexion_rodilla' },
  { slug: 'curl-femoral-sentado', name: 'Curl femoral sentado', primary: 'isquiotibiales', equipment: 'maquina', load: 'machine_weight', pattern: 'flexion_rodilla' },
  { slug: 'abduccion-maquina', name: 'Abducción de cadera en máquina', aliases: ['Abducción'], primary: 'abductores', secondary: ['gluteos'], equipment: 'maquina', load: 'machine_weight', pattern: 'abduccion_cadera' },
  { slug: 'aduccion-maquina', name: 'Aducción de cadera en máquina', aliases: ['Aducción'], primary: 'aductores', equipment: 'maquina', load: 'machine_weight', pattern: 'aduccion_cadera' },
  { slug: 'elevacion-pantorrilla', name: 'Elevación de pantorrilla', aliases: ['Elevación de talones'], primary: 'pantorrillas', equipment: 'maquina', load: 'machine_weight', pattern: 'flexion_plantar' },
  // Cardio y movilidad
  { slug: 'caminata', name: 'Caminata suave', primary: 'cardiovascular', equipment: 'ninguno', load: 'time_distance', tracking: 'time_distance', pattern: 'cardio' },
  { slug: 'bicicleta', name: 'Bicicleta suave', primary: 'cardiovascular', equipment: 'bicicleta', load: 'time_distance', tracking: 'time_distance', pattern: 'cardio' },
  { slug: 'movilidad', name: 'Movilidad', primary: 'cuerpo_completo', equipment: 'ninguno', load: 'time_distance', tracking: 'time', pattern: 'movilidad' },
  { slug: 'estiramientos', name: 'Estiramientos', primary: 'cuerpo_completo', equipment: 'ninguno', load: 'time_distance', tracking: 'time', pattern: 'movilidad' },
];

export const muscleId = (slug: string) => stableUuid(`muscle:${slug}`);
export const equipmentId = (slug: string) => stableUuid(`equipment:${slug}`);
export const exerciseId = (slug: string) => stableUuid(`exercise:seed:${slug}`);
export const mobilityMovementId = (slug: string) => stableUuid(`mobility:${slug}`);

function insertGlobal(db: DB, table: string, resource: string, id: string, cols: Record<string, unknown>, at: string): boolean {
  if (get(db, `SELECT 1 FROM ${table} WHERE id = ?`, id)) return false;
  const names = ['id', 'user_id', 'version', 'created_at', 'updated_at', ...Object.keys(cols)];
  run(db, `INSERT INTO ${table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, id, null, 1, at, at, ...Object.values(cols));
  run(db, 'INSERT INTO change_log (user_id, entity, entity_id, op, version, origin, changed_at) VALUES (NULL,?,?,?,1,?,?)', resource, id, 'upsert', 'system', at);
  return true;
}

/** Siembra idempotente del catálogo global. */
export function seedCatalog(db: DB): { inserted: number } {
  let inserted = 0;
  const at = nowIso();
  transaction(db, () => {
    for (const [slug, name, region] of MUSCLES) inserted += +insertGlobal(db, 'muscles', 'muscles', muscleId(slug), { slug, name, region }, at);
    for (const [slug, name] of EQUIPMENT) inserted += +insertGlobal(db, 'equipment', 'equipment', equipmentId(slug), { slug, name }, at);
    for (const e of EXERCISES) {
      const id = exerciseId(e.slug);
      const aliases = e.aliases ?? [];
      inserted += +insertGlobal(db, 'exercises', 'exercises', id, {
        name: e.name,
        aliases: JSON.stringify(aliases),
        search_text: normalizeText([e.name, ...aliases].join(' | ')),
        primary_muscle_id: muscleId(e.primary),
        equipment_id: equipmentId(e.equipment),
        load_type: e.load,
        laterality: e.laterality ?? 'bilateral',
        weight_entry_mode: e.mode ?? 'total',
        tracking_mode: e.tracking ?? 'weight_reps',
        movement_pattern: e.pattern,
        content_status: 'pending',
        source: 'seed',
        external_id: e.slug,
        is_custom: 0,
      }, at);
      insertGlobal(db, 'exercise_muscles', 'exercise-muscles', stableUuid(`em:${e.slug}:${e.primary}`), { exercise_id: id, muscle_id: muscleId(e.primary), role: 'primary' }, at);
      for (const s of e.secondary ?? []) {
        insertGlobal(db, 'exercise_muscles', 'exercise-muscles', stableUuid(`em:${e.slug}:${s}`), { exercise_id: id, muscle_id: muscleId(s), role: 'secondary' }, at);
      }
    }
    // Sustituciones compatibles: mismo patrón de movimiento y mismo músculo principal.
    for (const a of EXERCISES) {
      for (const b of EXERCISES) {
        if (a.slug === b.slug || a.pattern !== b.pattern) continue;
        const compat = a.primary === b.primary ? 'similar' : 'partial';
        insertGlobal(db, 'exercise_substitutions', 'exercise-substitutions', stableUuid(`sub:${a.slug}:${b.slug}`), {
          exercise_id: exerciseId(a.slug), substitute_id: exerciseId(b.slug), compatibility: compat, notes: `Mismo patrón: ${a.pattern}`,
        }, at);
      }
    }
    // Variantes explícitas
    const variants: Array<[string, string, string]> = [
      ['fondos-triceps', 'fondos-asistidos', 'Asistido'],
      ['fondos-triceps', 'fondos-lastre', 'Con lastre'],
      ['remo-polea-baja', 'remo-polea-agarre-recto', 'Agarre recto'],
      ['sentadilla-barra', 'sentadilla-smith', 'Smith'],
      ['press-inclinado-barra', 'press-inclinado-smith', 'Smith'],
    ];
    for (const [a, b, label] of variants) {
      insertGlobal(db, 'exercise_variants', 'exercise-variants', stableUuid(`var:${a}:${b}`), { exercise_id: exerciseId(a), variant_exercise_id: exerciseId(b), label }, at);
    }
    // Release 1: catálogo de movilidad / calentamiento (sólo si la migración 0002 está aplicada)
    if (get(db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mobility_movements'")) {
      for (const m of MOBILITY_MOVEMENTS) {
        inserted += +insertGlobal(db, 'mobility_movements', 'mobility-movements', mobilityMovementId(m.slug), {
          slug: m.slug, name: m.name, movement_type: m.movementType, focus: JSON.stringify(m.focus), muscle_groups: JSON.stringify(m.muscleGroups),
          joints: JSON.stringify(m.joints), default_duration_seconds: m.defaultDurationSeconds, default_reps: m.defaultReps, side: m.side,
          start_position: m.startPosition, steps: JSON.stringify(m.steps), breathing: m.breathing, common_errors: JSON.stringify(m.commonErrors),
          warnings: JSON.stringify(m.warnings), equipment: JSON.stringify(m.equipment), media_path: m.mediaPath, sources: JSON.stringify(m.sources),
          content_status: m.contentStatus, alternatives: JSON.stringify(m.alternatives), intensity: m.intensity, is_custom: 0,
        }, at);
      }
    }
  });
  return { inserted };
}
