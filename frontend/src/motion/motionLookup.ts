/** Qué movimiento 3D corresponde a cada ejercicio o calentamiento. Sin Three.js: se puede consultar desde cualquier pantalla. */
const clean = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** De lo más concreto a lo más general; gana la primera regla que cumple todas sus palabras. */
const RULES: Array<[RegExp[], string]> = [
  [[/flexion(es)? escapular/], 'scap-pushup'], [[/flexion(es)?( de (pecho|brazos))?$|push.?up|lagartija/], 'pushup'],
  [[/press/, /inclinad/, /smith/], 'incline-smith'], [[/press/, /inclinad/, /mancuerna/], 'incline-db'], [[/press/, /inclinad/, /barra/], 'incline-bar'],
  [[/press/, /frances/, /mancuerna/], 'skull-db'], [[/press/, /frances/], 'skull-bar'], [[/rompecraneos|skull/], 'skull-bar'],
  [[/press/, /militar/], 'shoulder-bar'], [[/press/, /hombro/, /maquina/], 'shoulder-machine'], [[/press/, /hombro/, /barra/], 'shoulder-bar'], [[/press/, /hombro/], 'shoulder-db'],
  [[/press/, /banca|plano|pecho/, /mancuerna/], 'bench-db'], [[/press/, /banca|plano/], 'bench-bar'],
  [[/apertura/, /banda/], 'band-fly'], [[/apertura|cruce/, /polea|cable/], 'cable-fly'], [[/mariposa|pec.?deck|contractora/], 'pec-deck'],
  [[/elevacion/, /lateral/, /polea|cable/], 'lateral-cable'], [[/elevacion/, /lateral/], 'lateral-db'], [[/elevacion/, /frontal/], 'front-raise'],
  [[/pajaro|pajarito/], 'rear-db'], [[/vuelo|apertura|deltoide/, /posterior|inversa/, /maquina/], 'rear-machine'], [[/face.?pull/], 'face-pull'], [[/remo alto/], 'high-row'], [[/encogimiento|shrug/], 'shrug'],
  [[/fondos/, /asistid/], 'dips-assisted'], [[/fondos/, /lastre/], 'dips-weighted'], [[/fondos|dips/], 'dips'],
  [[/extension/, /triceps/, /cabeza/, /polea|cable/], 'overhead-cable'], [[/extension/, /triceps/, /cabeza/], 'overhead-db'],
  [[/push.?down|extension/, /cuerda/], 'pushdown-rope'], [[/push.?down|jalon de triceps|extension de triceps en polea/], 'pushdown'],
  [[/curl/, /femoral|isquio/, /sentad/], 'leg-curl-seated'], [[/curl/, /femoral|isquio/], 'leg-curl-lying'],
  [[/curl/, /muneca/, /inverso/], 'wrist-reverse'], [[/curl/, /muneca/, /mancuerna/], 'wrist-db'], [[/curl/, /muneca/], 'wrist-bar'],
  [[/curl/, /predicador|scott/], 'preacher'], [[/martillo/, /cruzad/], 'hammer-cross'], [[/martillo/, /polea|cuerda/], 'hammer-cable'], [[/martillo/], 'hammer'],
  [[/curl/, /inverso/, /polea/], 'reverse-cable'], [[/curl/, /inverso/], 'reverse-ez'], [[/curl/, /polea|cable/], 'curl-cable'], [[/curl/, /mancuerna/], 'curl-db'], [[/curl/, /barra z/], 'curl-ez'], [[/curl/, /barra/], 'curl-bar'],
  [[/farmer|granjero/], 'farmer'], [[/sosten|sujecion/, /mancuerna|agarre/], 'grip-hold'], [[/dead hang|colgarse/], 'hang'],
  [[/dominada|pull.?up|chin.?up/], 'pullup'], [[/jalon/, /cerrad|estrech|neutro/], 'lat-close'], [[/jalon/], 'lat-wide'],
  [[/remo/, /ergometro|remoergometro/], 'rower'], [[/remo/, /sentad/, /barra/], 'row-bar-cable'], [[/remo/, /polea|cable/], 'row-close'], [[/remo/, /maquina/], 'row-machine'], [[/remo/, /mancuerna/], 'row-db'], [[/remo/, /barra/], 'row-barbell'],
  [[/bulgara/], 'split-squat'], [[/sentadilla/, /smith/], 'squat-smith'], [[/sentadilla/, /peso corporal/], 'squat-body'], [[/sentadilla/, /barra|libre/], 'squat-bar'],
  [[/hip thrust|empuje de cadera/], 'hip-thrust'], [[/puente/, /gluteo/], 'glute-bridge'], [[/peso muerto/, /rumano/], 'rdl'], [[/prensa/], 'leg-press'],
  [[/extension/, /cuadriceps|pierna|rodilla/], 'leg-ext'], [[/abduccion|abductor/], 'abduction'], [[/aduccion|aductor/], 'adduction'], [[/pantorrilla|gemelo|talones/], 'calf'],
  [[/zancada|estocada|lunge/, /mancuerna/], 'lunge-db'], [[/zancada|estocada|lunge/], 'lunge'],
  [[/crunch|abdominal/], 'crunch'], [[/plancha/], 'plank'], [[/elevacion/, /pierna/], 'leg-raise'], [[/hiperextension|extension/, /lumbar|espalda|hiper/], 'back-ext'],
  [[/caminata|caminar|cinta/], 'walk'], [[/bicicleta|spinning/], 'bike'], [[/estiramiento/], 'hamstring-stretch'], [[/movilidad/], 'hip-opener'],
];

export function motionForExercise(ex: { name: string; aliases?: string[] } | null | undefined): string | null {
  if (!ex) return null;
  for (const text of [ex.name, ...(ex.aliases ?? [])].map(clean)) {
    const hit = RULES.find(([words]) => words.every((w) => w.test(text)));
    if (hit) return hit[1];
  }
  return null;
}

const MOVEMENTS: Record<string, string> = {
  'general-march': 'march', 'general-bike': 'bike', 'general-walk': 'walk', 'general-row': 'rower',
  'wu-shoulder-circles': 'shoulder-circles', 'arm-swings': 'arm-swings', 'wall-slides': 'wall-slides', 'wu-thoracic-rot': 'thoracic-rot',
  'wu-scap-control': 'scap-control', 'scap-pushup': 'scap-pushup', 'wu-band-pull': 'band-pull', 'face-pull-light': 'face-pull',
  'elbow-circles': 'elbow-circles', 'wrist-circles': 'wrist-circles', 'grip-pumps': 'grip-pumps',
  'specific-light-press': 'bench-db', 'specific-light-pulldown': 'lat-wide', 'specific-light-arms': 'curl-cable',
  'ankle-rocks': 'ankle-rocks', 'wu-leg-swing': 'leg-swing', 'wu-hip-opener': 'hip-opener', 'wu-squat-pry': 'squat-deep', 'glute-bridge': 'glute-bridge',
  'bodyweight-squat': 'squat-body', 'reverse-lunge-reach': 'lunge-reach', 'hip-hinge-drill': 'hinge-stick', 'wu-cat-cow': 'cat-cow',
  'cd-walk': 'walk-easy', 'cd-breathing': 'breathing', 'cd-cat-cow': 'cat-cow-slow', 'cd-chest-open': 'chest-open', 'cd-hamstring': 'hamstring-stretch',
  'cd-quad': 'quad-stretch', 'cd-hip-flexor': 'hip-flexor', 'cd-calf': 'calf-stretch', 'cd-lat': 'lat-stretch', 'cd-triceps': 'triceps-stretch', 'cd-forearm': 'forearm-stretch',
};
export const motionForMovement = (slug: string | null | undefined): string | null => (slug ? MOVEMENTS[slug] ?? null : null);
