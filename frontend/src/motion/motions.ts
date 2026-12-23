/**
 * Movimientos del maniquí 3D: cada ejercicio es una secuencia de poses con su equipo.
 * Son demostraciones orientativas del recorrido, no una corrección técnica profesional.
 */
import { alignPoses, mirrorArm, mirrorLeg, mixPose, resolvePose, type ArmPose, type LegPose, type Pose, type ResolvedPose, type V3 } from './rig';
import type { RigFrame } from './rig';

export type Prop =
  | { k: 'box'; size: V3; pos: V3; rx?: number; soft?: boolean }
  | { k: 'cyl'; r: number; len: number; pos: V3; axis?: 'x' | 'y' | 'z'; soft?: boolean }
  /** Barra sujeta con ambas manos o colocada en un punto del cuerpo. */
  | { k: 'bar'; len: number; plate?: number; ez?: boolean; at?: (r: RigFrame) => V3; soft?: boolean }
  | { k: 'dumbbell'; hand: 'L' | 'R' | 'both' }
  | { k: 'cable'; from: V3; to: 'L' | 'R' | 'mid'; rope?: boolean }
  | { k: 'band'; from?: V3 }
  /** Pieza que acompaña al cuerpo (rodillo, plataforma…). */
  | { k: 'follow'; shape: 'box' | 'cyl'; size: V3; rx?: number; at: (r: RigFrame) => V3; soft?: boolean };

export interface Motion {
  /** Segundos de un ciclo a velocidad normal. */
  dur: number;
  pose: (t: number) => ResolvedPose;
  /** Indicaciones breves: desde qué punto del ciclo se muestra cada una. */
  cues: Array<[number, string]>;
  props: Prop[];
  /** Cámara: giro y altura en grados. El encuadre se calcula solo salvo en los primeros planos (`close`), que usan distancia y punto fijos. */
  cam: { close?: boolean; yaw: number; pitch?: number; dist?: number; look?: V3 };
}

const ease = (x: number) => x * x * (3 - 2 * x);
type Key = [number, Pose, string?];
/** Secuencia de poses con pausas suaves; el ciclo vuelve a la primera. */
function seq(keys: Key[]): Pick<Motion, 'dur' | 'pose' | 'cues'> {
  const poses = keys.map((k) => resolvePose(k[1]));
  const pairs = poses.map((p, i) => { const q = poses[(i + 1) % poses.length]; return p === q ? [p, q] as const : alignPoses(p, q); });
  const dur = keys.reduce((n, k) => n + k[0], 0);
  const cues: Motion['cues'] = [];
  let acc = 0;
  const starts = keys.map((k) => { const s = acc; if (k[2]) cues.push([acc / dur, k[2]]); acc += k[0]; return s; });
  return {
    dur, cues,
    pose: (t) => {
      const x = (((t % 1) + 1) % 1) * dur;
      let i = keys.length - 1;
      while (i > 0 && starts[i] > x) i--;
      const [from, to] = pairs[i];
      return from === to ? from : mixPose(from, to, ease(Math.min(1, (x - starts[i]) / keys[i][0])));
    },
  };
}
/** Repetición: ida, pausa, vuelta controlada y pausa. */
const rep = (a: Pose, b: Pose, go: string, back: string, t: [number, number, number, number] = [1.1, 0.35, 1.7, 0.3]) =>
  seq([[t[0], a, go], [t[1], b], [t[2], b, back], [t[3], a]]);
const alternate = (rest: Pose, left: Pose, go: string, back: string, t: [number, number, number] = [1, 0.25, 1.35]) => {
  const right = flip(left);
  return seq([[t[0], rest, go], [t[1], left], [t[2], left, back], [t[0], rest, go], [t[1], right], [t[2], right, back]]);
};
const mV = (a?: V3): V3 | undefined => (a ? [a[0], -a[1], -a[2]] : undefined);
export const flip = (p: Pose): Pose => {
  const r = resolvePose(p);
  return { p: [-r.p[0], r.p[1], r.p[2]], pr: mV(r.pr), s: mV(r.s), n: mV(r.n), L: mirrorArm(r.R), R: mirrorArm(r.L), lL: mirrorLeg(r.lR), lR: mirrorLeg(r.lL) };
};
const loop = (dur: number, fn: (t: number) => Pose, cues: Motion['cues']): Pick<Motion, 'dur' | 'pose' | 'cues'> => ({ dur, cues, pose: (t) => resolvePose(fn(t)) });

const rad = Math.PI / 180;
/** Punto del tronco (desde la pelvis) llevado al mundo con la inclinación dada. */
const on = (p: V3, pitch: number, x: number, y: number, z: number): V3 => {
  const c = Math.cos(pitch * rad), s = Math.sin(pitch * rad);
  return [p[0] + x, p[1] + y * c - z * s, p[2] + y * s + z * c];
};

// ------------------------------------------------------------------ Posturas base
const HANG: ArmPose = { u: [0.14, -1, 0], f: [0.1, -1, 0.16], roll: 80, curl: 0.45 };
const FEET: LegPose = { a: [0.12, 0.08, -0.01], k: [0.12, 0, 1], toe: [0.15, 0, 1] };
const stand = (L: ArmPose = HANG, more: Partial<Pose> = {}): Pose => ({ p: [0, 0.932, 0], L, lL: FEET, ...more });
const SEAT_FEET: LegPose = { a: [0.17, 0.08, 0.4], k: [0.2, 0.6, 1], toe: [0.2, 0, 1] };
const SEAT: V3 = [0, 0.56, 0];
const sit = (L: ArmPose, more: Partial<Pose> = {}): Pose => ({ p: SEAT, pr: [-6, 0, 0], L, lL: SEAT_FEET, ...more });

// ------------------------------------------------------------------ Equipo
const seatProps = (back = true, lean = -6): Prop[] => [
  { k: 'box', size: [0.38, 0.07, 0.42], pos: [0, 0.425, 0.08], soft: true },
  { k: 'box', size: [0.08, 0.39, 0.08], pos: [0, 0.195, 0.05] },
  { k: 'box', size: [0.5, 0.04, 0.5], pos: [0, 0.02, 0.05] },
  ...(back ? [{ k: 'box', size: [0.32, 0.62, 0.06], pos: on(SEAT, lean, 0, 0.33, -0.145), rx: lean, soft: true } as Prop] : []),
];
const benchProps = (p: V3, pitch: number): Prop[] => [
  { k: 'box', size: [0.3, 0.84, 0.07], pos: on(p, pitch, 0, 0.42, -0.142), rx: pitch, soft: true },
  { k: 'box', size: [0.3, 0.07, 0.34], pos: [p[0], p[1] - 0.142, p[2] + 0.08], soft: true },
  { k: 'box', size: [0.06, p[1] - 0.16, 0.06], pos: [p[0], (p[1] - 0.16) / 2, p[2] + 0.14] },
  { k: 'box', size: [0.06, p[1] - 0.16, 0.06], pos: [p[0], (p[1] - 0.16) / 2, on(p, pitch, 0, 0.6, 0)[2]] },
  { k: 'box', size: [0.46, 0.04, 0.06], pos: [p[0], 0.02, on(p, pitch, 0, 0.6, 0)[2]] },
];
const dumbbells: Prop[] = [{ k: 'dumbbell', hand: 'L' }, { k: 'dumbbell', hand: 'R' }];
const barbell = (plate = 0.2): Prop => ({ k: 'bar', len: 1.7, plate });
const EZ: Prop = { k: 'bar', len: 1.05, plate: 0.13, ez: true };
const tower = (x: number, z: number, h = 2.15): Prop[] => [
  { k: 'box', size: [0.09, h, 0.09], pos: [x, h / 2, z] }, { k: 'box', size: [0.4, 0.05, 0.4], pos: [x, 0.025, z] },
];
const smithRails: Prop[] = [-0.72, 0.72].flatMap((x) => [{ k: 'cyl', r: 0.022, len: 2, pos: [x, 1, 0], axis: 'y' } as Prop]);
const rails = (z: number): Prop[] => smithRails.map((p) => ({ ...p, pos: [(p as { pos: V3 }).pos[0], 1, z] }) as Prop);
const wall = (z: number): Prop => ({ k: 'box', size: [1.5, 2.1, 0.05], pos: [0, 1.05, z] });
const mat: Prop = { k: 'box', size: [0.75, 0.025, 1.9], pos: [0, 0.012, 0], soft: true };

// ------------------------------------------------------------------ Empuje
function press(kind: 'bar' | 'db' | 'smith', pitch: number): Motion {
  const p: V3 = [0, 0.56, 0];
  const sh = on(p, pitch, 0, 0.52, 0), low = on(p, pitch, 0, pitch < -75 ? 0.4 : 0.47, 0.17);
  const legs: LegPose = { a: [0.26, 0.08, 0.38], k: [0.45, 1, 0.5], toe: [0.3, 0, 1] };
  const db = kind === 'db';
  const top: V3 = [db ? 0.2 : 0.38, sh[1] + (db ? 0.62 : 0.6), sh[2] + (pitch > -75 ? 0.06 : 0.02)];
  const bot: V3 = [db ? 0.36 : 0.38, low[1] + (db ? 0.03 : 0), low[2]];
  const e: V3 = [0.8, -0.8, 0.45], palm: V3 = [0, 0, 1];
  const A: Pose = { p, pr: [pitch, 0, 0], L: { h: top, e, palm }, lL: legs };
  return {
    ...rep(A, { ...A, L: { h: bot, e, palm } }, 'Baja controlando hasta el pecho', 'Empuja sin rebotar', [1.6, 0.25, 1.1, 0.4]),
    props: [...benchProps(p, pitch), ...(db ? dumbbells : [barbell()]), ...(kind === 'smith' ? rails((top[2] + bot[2]) / 2) : [])],
    cam: { yaw: 52, pitch: 16, dist: 2.75, look: [0, 0.72, -0.2] },
  };
}
const flyArms = (o: ArmPose, c: ArmPose) => ({ o, c });
const FLY = flyArms({ u: [1, -0.12, -0.12], f: [1, -0.05, 0.42] }, { u: [0.3, -0.12, 1], f: [-0.28, -0.05, 1] });
const PULLUP_BAR: Prop[] = [{ k: 'cyl', r: 0.017, len: 1.3, pos: [0, 2.15, 0], axis: 'x' }, ...tower(-0.68, 0, 2.2), ...tower(0.68, 0, 2.2)];
function overheadPress(kind: 'db' | 'bar' | 'machine'): Motion {
  const seated = kind !== 'bar';
  const base = seated ? SEAT[1] : 0.932;
  const x = kind === 'bar' ? 0.3 : 0.3, e: V3 = [0.5, -1, kind === 'bar' ? 0.35 : 0.1], palm: V3 = [0, 0, 1];
  const low: ArmPose = { h: [kind === 'bar' ? x : 0.34, base + 0.56, kind === 'bar' ? 0.17 : 0.06], e, palm };
  const high: ArmPose = { h: [kind === 'db' ? 0.16 : x, base + 1.12, 0.0], e, palm };
  const mk = (L: ArmPose) => (seated ? sit(L) : stand(L));
  return {
    ...rep(mk(low), mk(high), 'Empuja hacia arriba', 'Baja controlando'),
    props: kind === 'db' ? [...seatProps(), ...dumbbells] : kind === 'bar' ? [barbell(0.16)] : [...seatProps(), { k: 'bar', len: 0.9 }, ...tower(-0.5, -0.32), ...tower(0.5, -0.32)],
    cam: { yaw: 32, dist: seated ? 2.75 : 3.2, look: [0, seated ? 0.95 : 1.08, 0] },
  };
}
function dips(extra: Prop[] = []): Motion {
  const legs: LegPose = { t: [0.02, -1, 0.05], s: [0, -0.35, -1] };
  const arm: ArmPose = { h: [0.27, 1.05, 0], hd: [0.05, -1, 0], palm: [-1, 0, 0], e: [0.25, 0.1, -1] };
  const A: Pose = { p: [0, 1.11, -0.03], pr: [6, 0, 0], L: arm, lL: legs };
  return {
    ...rep(A, { p: [0, 0.83, -0.1], pr: [22, 0, 0], L: arm, lL: legs }, 'Baja con los hombros lejos de las orejas', 'Empuja hasta estirar los codos', [1.5, 0.25, 1.1, 0.35]),
    props: [...[-0.27, 0.27].flatMap((x): Prop[] => [
      { k: 'cyl', r: 0.02, len: 0.7, pos: [x, 1.0, 0], axis: 'z' }, { k: 'cyl', r: 0.02, len: 1, pos: [x, 0.5, -0.33], axis: 'y' }, { k: 'cyl', r: 0.02, len: 1, pos: [x, 0.5, 0.33], axis: 'y' },
    ]), ...extra],
    cam: { yaw: 62, dist: 2.9, look: [0, 1.0, 0] },
  };
}
const PLANK_L: LegPose = { a: [0.1, 0.12, -0.92], k: [0, -1, 0], toe: [0, -1, 0.45] };
const pushup = (kind: 'full' | 'scap'): Motion => {
  const arm = (scap: number): ArmPose => ({ h: [0.27, 0.05, 0.5], hd: [0, -0.15, 1], palm: [0, -1, 0], curl: 0, e: [0.6, 0.1, -1], scap });
  const A: Pose = { p: [0, 0.4, -0.08], pr: [75, 0, 0], n: [-10, 0, 0], L: arm(0.02), lL: PLANK_L };
  const B: Pose = kind === 'full' ? { ...A, p: [0, 0.19, -0.05], pr: [86, 0, 0], L: arm(0) } : { ...A, p: [0, 0.385, -0.08], pr: [79, 0, 0], L: arm(-0.035) };
  return { ...rep(A, B, kind === 'full' ? 'Baja el cuerpo en bloque' : 'Junta las escápulas sin doblar los codos', kind === 'full' ? 'Empuja el suelo' : 'Sepáralas empujando el suelo'), props: [mat], cam: { yaw: 68, pitch: 12, dist: 2.7, look: [0, 0.35, -0.1] } };
};

// ------------------------------------------------------------------ Hombro
function lateral(kind: 'db' | 'cable'): Motion {
  const low: ArmPose = { u: [0.16, -1, 0.02], f: [0.12, -1, 0.14], roll: 90 }, high: ArmPose = { u: [1, -0.03, 0.12], f: [1, -0.05, 0.34], roll: 90 };
  if (kind === 'db') return { ...rep(stand(low), stand(high), 'Sube hasta la altura del hombro', 'Baja despacio'), props: dumbbells, cam: { yaw: 18, dist: 3.2 } };
  const R: ArmPose = { h: [-0.52, 1.1, 0.02], e: [-0.4, -0.5, -1] };
  return {
    ...rep(stand({ u: [-0.12, -1, 0.22], f: [-0.3, -1, 0.3], roll: 90 }, { R }), stand(high, { R }), 'Sube hasta la altura del hombro', 'Baja despacio'),
    props: [...tower(-0.58, 0.02), { k: 'cable', from: [-0.53, 0.14, 0.12], to: 'L' }], cam: { yaw: 18, dist: 3.3 },
  };
}
const HINGE: Partial<Pose> = { p: [0, 0.84, -0.2], pr: [62, 0, 0], n: [-25, 0, 0], lL: { a: [0.13, 0.08, 0], k: [0.15, 0, 1], toe: [0.15, 0, 1] } };

// ------------------------------------------------------------------ Brazos
const CURL_LOW: ArmPose = { u: [0.1, -1, 0], f: [0.1, -1, 0.14] };
const CURL_TOP: ArmPose = { u: [0.1, -1, 0.1], f: [0.06, 0.82, 0.6] };
function curl(roll: number, props: Prop[], more: { alt?: boolean; cross?: boolean; cable?: boolean } = {}): Motion {
  const low = { ...CURL_LOW, roll }, top: ArmPose = { ...CURL_TOP, roll, ...(more.cross ? { u: [0.05, -1, 0.15], f: [-0.75, 0.6, 0.65] } : {}) };
  const lean: Partial<Pose> = more.cable ? { p: [0, 0.932, -0.05] } : {};
  const kin = more.alt || more.cross
    ? alternate(stand(low), stand(top, { R: mirrorArm(low) }), 'Sube sin mover el codo', 'Baja despacio')
    : rep(stand(low, lean), stand(top, lean), 'Sube sin mover el codo', 'Baja despacio');
  return { ...kin, props, cam: { yaw: 38, dist: 3.1, look: [0, 1.0, 0] } };
}
const lowPulley = (rope = false): Prop[] => [...tower(0, 0.85), { k: 'cable', from: [0, 0.12, 0.78], to: 'mid', rope }];
const highPulley = (rope = false): Prop[] => [...tower(0, 0.75), { k: 'cable', from: [0, 2.08, 0.55], to: 'mid', rope }];
function pushdown(rope: boolean): Motion {
  const lean: Partial<Pose> = { pr: [9, 0, 0], p: [0, 0.93, -0.06] };
  return {
    ...rep(stand({ u: [0.08, -1, 0.05], f: [-0.12, 0.4, 1], roll: rope ? 90 : 180 }, lean), stand({ u: [0.1, -1, 0], f: [rope ? 0.12 : 0.02, -1, 0.1], roll: rope ? 90 : 180 }, lean), 'Estira los codos hacia abajo', 'Vuelve sin separar los codos'),
    props: [...highPulley(rope), ...(rope ? [] : [{ k: 'bar', len: 0.6 } as Prop])], cam: { yaw: 58, dist: 3.1, look: [0, 1.08, 0.15] },
  };
}
const OVER_BENT: ArmPose = { u: [0.16, 1, 0.12], f: [-0.22, -0.55, -0.95], e: [0, 0, 1], roll: 90 };
const OVER_UP: ArmPose = { u: [0.14, 1, 0.05], f: [-0.2, 1, 0.02], e: [0, 0, 1], roll: 90 };
function skull(props: Prop[], roll: number): Motion {
  const p: V3 = [0, 0.56, 0];
  const mk = (f: V3): Pose => ({ p, pr: [-90, 0, 0], L: { u: [0.02, 0.18, 1], f, e: [0, -1, 0], roll }, lL: { a: [0.26, 0.08, 0.38], k: [0.45, 1, 0.5], toe: [0.3, 0, 1] } });
  return { ...rep(mk([0.02, 0.2, 1]), mk([0, 0.98, -0.12]), 'Dobla sólo los codos', 'Estira sin abrir los codos', [1.6, 0.2, 1.1, 0.35]), props: [...benchProps(p, -90), ...props], cam: { yaw: 62, pitch: 14, dist: 2.8, look: [0, 0.72, -0.35] } };
}
function wristCurl(up: boolean, props: Prop[]): Motion {
  const w: V3 = [0.15, 0.68, 0.5];
  const mk = (a: number): Pose => {
    const hd: V3 = [0, Math.sin(a * rad), Math.cos(a * rad)], s = up ? 1 : -1;
    return { p: SEAT, pr: [42, 0, 0], n: [-12, 0, 0], L: { h: [w[0], w[1] + hd[1] * 0.085, w[2] + hd[2] * 0.085], hd, palm: [0, s * Math.cos(a * rad), -s * Math.sin(a * rad)], e: [0.25, -0.5, -1] }, lL: { a: [0.17, 0.08, 0.36], k: [0.1, 0.6, 1] } };
  };
  return { ...rep(mk(-45), mk(48), 'Sube sólo con la muñeca', 'Baja despacio', [0.9, 0.3, 1.2, 0.2]), props: [...seatProps(false), ...props], cam: { yaw: 62, dist: 2.1, look: [0, 0.68, 0.25] } };
}

// ------------------------------------------------------------------ Espalda
function pulldown(kind: 'wide' | 'close'): Motion {
  const wide = kind === 'wide', x = wide ? 0.42 : 0.07;
  const palm: V3 = wide ? [0, 0, 1] : [-1, 0, 0], e: V3 = wide ? [0.6, -1, -0.15] : [0.35, -1, 0.1];
  return {
    ...rep(
      sit({ h: [x, wide ? 1.67 : 1.72, 0.13], e, palm, shrug: 0.02 }, { pr: [-4, 0, 0] }),
      sit({ h: [wide ? 0.4 : 0.08, 1.17, 0.19], e, palm, shrug: -0.02 }, { pr: [-14, 0, 0] }), 'Lleva los codos hacia abajo', 'Sube controlando el peso'),
    props: [...seatProps(false), { k: 'cable', from: [0, 2.2, 0.16], to: 'mid' }, { k: 'bar', len: wide ? 1.1 : 0.24 }, ...tower(0, 0.72, 2.25),
      { k: 'box', size: [0.07, 0.07, 0.66], pos: [0, 2.24, 0.44] }, { k: 'cyl', r: 0.06, len: 0.5, pos: [0, 0.68, 0.32], axis: 'x', soft: true }],
    cam: { yaw: 142, dist: 3.15, look: [0, 1.15, 0.1] },
  };
}
function seatedRow(bar: boolean): Motion {
  const p: V3 = [0, 0.46, 0], x = bar ? 0.24 : 0.05;
  const legs: LegPose = { a: [0.14, 0.33, 0.73], k: [0.15, 1, 0], toe: [0.05, 1, 0.12] };
  const palm: V3 = bar ? [0, -1, 0] : [-1, 0, 0], e: V3 = bar ? [0.6, -0.25, -1] : [0.25, -0.5, -1];
  return {
    ...rep({ p, pr: [14, 0, 0], L: { h: [x, 0.84, 0.72], e, palm, scap: 0.03 }, lL: legs }, { p, pr: [-4, 0, 0], L: { h: [x + 0.03, 0.72, 0.19], e, palm, scap: -0.03 }, lL: legs }, 'Tira llevando los codos atrás', 'Estira los brazos sin soltar la espalda'),
    props: [{ k: 'box', size: [0.34, 0.07, 1], pos: [0, 0.325, -0.05], soft: true }, { k: 'box', size: [0.1, 0.29, 0.6], pos: [0, 0.145, -0.1] }, { k: 'box', size: [0.5, 0.42, 0.05], pos: [0, 0.32, 0.83], rx: 8 },
      ...tower(0, 1.35, 1.3), { k: 'cable', from: [0, 0.72, 1.28], to: 'mid' }, { k: 'bar', len: bar ? 0.75 : 0.16 }],
    cam: { yaw: 112, dist: 3.1, look: [0, 0.68, 0.35] },
  };
}

// ------------------------------------------------------------------ Pierna
const SQ_LEG: LegPose = { a: [0.17, 0.08, 0], k: [0.42, 0, 1], toe: [0.35, 0, 1] };
function squat(kind: 'bar' | 'smith' | 'body' | 'deep'): Motion {
  const free = kind === 'body' || kind === 'deep';
  const top: V3 = [0, 0.92, -0.02], bot: V3 = kind === 'deep' ? [0, 0.36, -0.24] : [0, 0.48, kind === 'smith' ? -0.24 : -0.3];
  const lean = kind === 'smith' ? 30 : kind === 'deep' ? 30 : 38;
  const rack = (p: V3, pitch: number): ArmPose => ({ h: on(p, pitch, 0.38, 0.535, -0.13), e: [0.25, -1, -0.5], palm: [0, 0, 1] });
  const arms = (p: V3, pitch: number, low: boolean): ArmPose =>
    kind === 'deep' ? { h: [0.12, low ? 0.86 : 1.02, 0.5], e: [0.4, -1, 0], palm: [0, -1, 0] } : kind === 'body' ? (low ? { h: [0.13, 1.0, 0.52], e: [0.5, -0.6, 0], palm: [-1, 0, 0], curl: 0.1 } : { h: [0.16, 1.2, 0.5], e: [0.5, -0.6, 0], palm: [-1, 0, 0], curl: 0.1 }) : rack(p, pitch);
  const A: Pose = { p: top, pr: [free ? 2 : 5, 0, 0], L: arms(top, free ? 2 : 5, false), lL: SQ_LEG };
  const B: Pose = { p: bot, pr: [lean, 0, 0], n: [-18, 0, 0], L: arms(bot, lean, true), lL: SQ_LEG };
  return {
    ...rep(A, B, 'Baja con las rodillas hacia los pies', 'Sube empujando el suelo', kind === 'deep' ? [1.8, 1, 1.6, 0.3] : [1.7, 0.2, 1.2, 0.35]),
    props: kind === 'deep' ? [...tower(0, 0.62, 1.3), { k: 'cyl', r: 0.02, len: 0.5, pos: [0, 0.94, 0.55], axis: 'x' }] : free ? [] : [barbell(0.225), ...(kind === 'smith' ? rails(-0.08) : [])],
    cam: { yaw: 48, dist: 3.3, look: [0, 0.88, -0.05] },
  };
}
function hinge(kind: 'bar' | 'stick'): Motion {
  const legs: LegPose = { a: [0.12, 0.08, 0], k: [0.12, 0, 1], toe: [0.12, 0, 1] };
  const top: V3 = [0, 0.93, 0], bot: V3 = [0, 0.885, -0.22];
  const arm = (low: boolean): ArmPose => kind === 'bar'
    ? { h: low ? [0.27, 0.47, 0.12] : [0.27, 0.835, 0.11], e: [0.5, 0, -1], palm: [0, 0, -1] }
    : { h: low ? on(bot, 60, 0.02, 0.1, -0.16) : on(top, 2, 0.02, 0.1, -0.16), e: [1, -0.2, -0.5], palm: [0, 0, -1] };
  const deg = kind === 'bar' ? 72 : 60;
  const nape = (low: boolean): Partial<Pose> => (kind === 'stick' ? { R: { h: low ? on(bot, 60, -0.02, 0.63, -0.15) : on(top, 2, -0.02, 0.63, -0.15), e: [-1, 0.5, 0.2], palm: [0, 0, 1] } } : {});
  return {
    ...rep({ p: top, pr: [2, 0, 0], L: arm(false), lL: legs, ...nape(false) }, { p: bot, pr: [deg, 0, 0], n: [kind === 'bar' ? -12 : 0, 0, 0], L: arm(true), lL: legs, ...nape(true) }, 'Lleva la cadera atrás con la espalda recta', 'Empuja la cadera al frente', [1.6, 0.25, 1.2, 0.35]),
    props: kind === 'bar' ? [barbell(0.2)] : [{ k: 'follow', shape: 'cyl', size: [0.013, 1.25, 0], at: (r) => rel(r.chest, 0, 0.1, -0.14) }],
    cam: { yaw: 72, dist: 3.2, look: [0, 0.9, 0] },
  };
}

/** Punto relativo a un hueso, en el mundo. */
const rel = (f: { pos: RigFrame['chest']['pos']; q: RigFrame['chest']['q'] }, x: number, y: number, z: number): V3 => {
  const o = f.pos.clone().set(x, y, z).applyQuaternion(f.q).add(f.pos);
  return [o.x, o.y, o.z];
};
const shinPad = (side: number): Prop => ({ k: 'follow', shape: 'cyl', size: [0.05, 0.42, 1], soft: true, at: (r) => { const a = rel(r.shin.L, 0, -0.05, side * 0.085), b = rel(r.shin.R, 0, -0.05, side * 0.085); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; } });
const SIDE_GRIP: ArmPose = { h: [0.27, 0.5, 0.02], e: [0.3, 0.2, -1], palm: [-1, 0, 0] };
function kneeMachine(from: V3, to: V3, side: number, go: string, back: string): Motion {
  const mk = (s: V3) => sit(SIDE_GRIP, { p: [0, 0.6, 0], pr: [-14, 0, 0], lL: { t: [0.07, 0, 1], s } });
  return { ...rep(mk(from), mk(to), go, back), props: [...seatProps(false).slice(1), { k: 'box', size: [0.42, 0.08, 0.5], pos: [0, 0.455, 0.14], soft: true }, { k: 'box', size: [0.34, 0.66, 0.07], pos: on([0, 0.6, 0], -14, 0, 0.34, -0.15), rx: -14, soft: true }, shinPad(side)], cam: { yaw: 66, dist: 2.8, look: [0, 0.75, 0.2] } };
}
function hipMachine(open: boolean): Motion {
  const mk = (x: number) => sit(SIDE_GRIP, { pr: [-10, 0, 0], lL: { t: [x, 0, 1], s: [0.02, -1, 0.05], k: [x, 0.4, 1] } });
  const a = mk(0.05), b = mk(0.85);
  const pad = (s: 'L' | 'R'): Prop => ({ k: 'follow', shape: 'cyl', size: [0.045, 0.2, 0], soft: true, at: (r) => {
    const k = r.knee[s], w = s === 'L' ? 1 : -1, dx = k.x - w * 0.095, l = Math.hypot(dx, k.z), side = w * (open ? 0.1 : -0.1);
    return [k.x - (dx / l) * 0.07 + (k.z / l) * side, k.y, k.z - (k.z / l) * 0.07 - (dx / l) * side];
  } });
  return { ...rep(open ? a : b, open ? b : a, open ? 'Abre las rodillas' : 'Junta las rodillas', 'Vuelve despacio'), props: [...seatProps(), pad('L'), pad('R')], cam: { yaw: 22, pitch: 16, dist: 2.7, look: [0, 0.75, 0.15] } };
}
function calf(): Motion {
  const mk = (y: number, toeY: number, z: number): Pose => ({ p: [0, y + 0.855, z], L: { h: [0.27, y + 1.46, 0.2], e: [0.4, -1, 0.1], palm: [-1, 0, 0] }, lL: { a: [0.1, y, z], k: [0.05, 0, 1], toe: [0.05, toeY, 1] } });
  return {
    ...rep(mk(0.155, 0.3, -0.04), mk(0.29, -1.05, 0.02), 'Sube sobre la punta del pie', 'Baja el talón despacio', [0.9, 0.5, 1.4, 0.3]),
    props: [{ k: 'box', size: [0.6, 0.1, 0.24], pos: [0, 0.05, 0.13] }, ...[-0.15, 0.15].map((x): Prop => ({ k: 'follow', shape: 'box', size: [0.1, 0.07, 0.26], soft: true, at: (r) => rel(r.chest, x, 0.345, 0.02) })), ...tower(0, 0.5, 1.9)],
    cam: { yaw: 112, dist: 3.4, look: [0, 0.95, 0] },
  };
}
function lunge(kind: 'reach' | 'static' | 'split', props: Prop[] = []): Motion {
  const up = stand(kind === 'reach' ? HANG : { ...HANG, curl: 1 });
  const split = kind === 'split';
  const L: ArmPose = kind === 'reach' ? { u: [0.12, 1, 0.05], f: [0.02, 1, 0], roll: 90, curl: 0, e: [0, 0, 1] } : { ...HANG, curl: 1 };
  const front: LegPose = { a: [0.11, 0.08, 0.36], k: [0.05, 0, 1], toe: [0.05, 0, 1] };
  const rear: LegPose = split ? { a: [-0.11, 0.52, -0.6], k: [0, -1, 0.4], toe: [0, 0.1, -1] } : { a: [-0.11, 0.17, -0.5], k: [0, -1, 0.3], toe: [0, -0.75, 0.6] };
  const down: Pose = { p: [0, 0.53, -0.02], pr: [4, 0, 0], L, lL: front, lR: rear };
  if (split) return { ...rep({ ...down, p: [0, 0.86, 0.06] }, down, 'Baja en vertical', 'Empuja con la pierna de delante', [1.5, 0.2, 1.1, 0.3]), props: [...props, { k: 'box', size: [0.5, 0.08, 0.3], pos: [0, 0.42, -0.68], soft: true }, { k: 'box', size: [0.1, 0.38, 0.1], pos: [0, 0.19, -0.7] }], cam: { yaw: 66, dist: 3.2, look: [0, 0.85, -0.1] } };
  return { ...alternate({ ...up, p: [0, 0.932, 0.1] }, down, 'Da un paso atrás y baja', 'Vuelve empujando el suelo', [1.3, 0.35, 1.2]), props, cam: { yaw: 62, dist: 3.5, look: [0, 0.98, 0] } };
}

// ------------------------------------------------------------------ Suelo y tronco
const SUPINE: Partial<Pose> = { p: [0, 0.13, 0], pr: [-90, 0, 0] };
const BENT: LegPose = { a: [0.14, 0.08, 0.42], k: [0.1, 1, 0.3], toe: [0.08, 0, 1] };
const FLAT_ARM: ArmPose = { h: [0.3, 0.06, 0.06], e: [1, 0, 0], palm: [0, -1, 0], curl: 0 };
const crunch = (): Motion => ({
  ...rep({ ...SUPINE, L: { u: [0.9, 0.5, 0.25], f: [-0.85, 0.5, -0.15], curl: 0.3 }, lL: BENT } as Pose, { ...SUPINE, s: [42, 0, 0], n: [14, 0, 0], L: { u: [0.9, 0.5, 0.25], f: [-0.85, 0.5, -0.15], curl: 0.3 }, lL: BENT } as Pose, 'Sube enrollando el abdomen', 'Baja vértebra a vértebra'),
  props: [mat], cam: { yaw: 66, pitch: 14, dist: 2.6, look: [0, 0.3, -0.1] },
});
const FOURS = (s: V3, n: V3, y = 0.55): Pose => ({ p: [0, y, -0.3], pr: [82, 0, 0], s, n, L: { h: [0.18, 0.05, 0.25], hd: [0, -0.15, 1], palm: [0, -1, 0], curl: 0, e: [0.3, 0, -1] }, lL: { a: [0.1, 0.07, -0.68], k: [0, -1, 0.35], toe: [0, 0, -1] } });
const catCow = (slow: number): Motion => ({
  ...seq([[1.6 * slow, FOURS([-22, 0, 0], [-25, 0, 0], 0.53), 'Redondea la espalda, mirada al ombligo'], [0.4, FOURS([38, 0, 0], [35, 0, 0], 0.58)], [1.6 * slow, FOURS([38, 0, 0], [35, 0, 0], 0.58), 'Arquea suave mirando al frente'], [0.4, FOURS([-22, 0, 0], [-25, 0, 0], 0.53)]]),
  props: [mat], cam: { yaw: 74, pitch: 10, dist: 2.6, look: [0, 0.42, -0.15] },
});

// ------------------------------------------------------------------ Cardio
const S = (t: number) => Math.sin(2 * Math.PI * t), C = (t: number) => Math.cos(2 * Math.PI * t);
const step = (t: number, x: number, reach: number, liftY: number): LegPose => {
  const swing = Math.max(0, -S(t));
  return { a: [x, 0.085 + liftY * swing + 0.05 * Math.max(0, -C(t)) * (swing > 0 ? 1 : Math.max(0, -C(t))), reach * C(t)], k: [x * 0.3, 0, 1], toe: [x * 0.6, 0.25 * Math.max(0, C(t)) - 0.6 * Math.max(0, -C(t)), 1] };
};
function walk(dur: number, arms: 'swing' | 'load', props: Prop[], cue: string): Motion {
  return {
    ...loop(dur, (t) => {
      const arm = (s: number, ph: number): ArmPose => arms === 'load' ? { u: [s * 0.15, -1, 0.02], f: [s * 0.1, -1, 0.06], roll: 90 } : { u: [s * 0.14, -1, 0.38 * ph], f: [s * 0.02, -1, 0.38 * ph + 0.55], roll: 90, curl: 0.6 };
      return { p: [0, 0.9 + 0.012 * C(2 * t), 0], pr: [3, 6 * C(t), 0], s: [0, -9 * C(t), 0], L: arm(1, -C(t)), R: arm(-1, C(t)), lL: step(t, 0.1, 0.22, 0.09), lR: step(t + 0.5, -0.1, 0.22, 0.09) };
    }, [[0, cue]]),
    props, cam: { yaw: 58, dist: 3.3, look: [0, 0.95, 0] },
  };
}
const treadmill: Prop[] = [{ k: 'box', size: [0.62, 0.06, 1.5], pos: [0, -0.005, 0] }, { k: 'box', size: [0.05, 1.05, 0.05], pos: [-0.36, 0.53, 0.62] }, { k: 'box', size: [0.05, 1.05, 0.05], pos: [0.36, 0.53, 0.62] }, { k: 'box', size: [0.78, 0.16, 0.05], pos: [0, 1.1, 0.64], rx: -20 }];
const march = (): Motion => ({
  ...loop(1.5, (t) => {
    const leg = (ph: number, x: number): LegPose => { const u = Math.max(0, S(ph)); return { a: [x, 0.08 + 0.3 * u, -0.01 + 0.1 * u], k: [0, 0.2, 1], toe: [0, -0.35 * u, 1] }; };
    const arm = (s: number, ph: number): ArmPose => ({ u: [s * 0.14, -1, 0.75 * ph], f: [s * 0.05, 0.15 + 0.35 * ph, 1], roll: 90, curl: 0.8 });
    return { p: [0, 0.925, 0], L: arm(1, -S(t)), R: arm(-1, S(t)), lL: leg(t, 0.11), lR: leg(t + 0.5, -0.11) };
  }, [[0, 'Eleva las rodillas y acompaña con los brazos']]),
  props: [], cam: { yaw: 40, dist: 3.3 },
});
const bike = (): Motion => ({
  ...loop(1.3, (t) => {
    const ped = (ph: number, x: number): LegPose => ({ a: [x, 0.44 + 0.15 * C(ph), 0.27 + 0.15 * S(ph)], k: [0, 0.4, 1], toe: [0, -0.2 - 0.15 * S(ph), 1] });
    return { p: [0, 0.98, -0.14], pr: [30, 0, 0], n: [-14, 0, 0], L: { h: [0.22, 1.18, 0.5], e: [0.4, -1, -0.2], palm: [0, -1, 0.1] }, lL: ped(t, 0.12), lR: ped(t + 0.5, -0.12) };
  }, [[0, 'Pedalea suave y constante']]),
  props: [{ k: 'box', size: [0.2, 0.06, 0.28], pos: [0, 0.855, -0.16], soft: true }, { k: 'cyl', r: 0.025, len: 0.6, pos: [0, 0.55, -0.12], axis: 'y' }, { k: 'cyl', r: 0.15, len: 0.05, pos: [0, 0.36, 0.34], axis: 'x' },
    { k: 'cyl', r: 0.24, len: 0.05, pos: [0, 0.32, 0.72], axis: 'x' }, { k: 'cyl', r: 0.025, len: 0.9, pos: [0, 0.72, 0.55], axis: 'y' }, { k: 'cyl', r: 0.018, len: 0.56, pos: [0, 1.17, 0.52], axis: 'x' }, { k: 'box', size: [0.1, 0.05, 1.3], pos: [0, 0.26, 0.2] }, { k: 'box', size: [0.45, 0.05, 0.08], pos: [0, 0.03, -0.4] }, { k: 'box', size: [0.45, 0.05, 0.08], pos: [0, 0.03, 0.8] }],
  cam: { yaw: 66, dist: 3.1, look: [0, 0.88, 0.15] },
});
const rower = (): Motion => {
  const f: LegPose = { a: [0.1, 0.3, 0.72], k: [0.1, 1, 0], toe: [0, 0.75, 0.6] };
  const palm: V3 = [0, -1, 0], e: V3 = [0.4, -0.4, -1];
  const a: Pose = { p: [0, 0.42, 0.3], pr: [22, 0, 0], L: { h: [0.2, 0.72, 0.98], e, palm }, lL: f };
  const b: Pose = { p: [0, 0.42, -0.06], pr: [12, 0, 0], L: { h: [0.2, 0.74, 0.62], e, palm }, lL: f };
  const c: Pose = { p: [0, 0.42, -0.1], pr: [-18, 0, 0], L: { h: [0.22, 0.72, 0.04], e, palm }, lL: f };
  return { ...seq([[0.7, a, 'Empuja con las piernas'], [0.6, b, 'Termina tirando con los brazos'], [0.8, c, 'Vuelve: brazos, tronco y piernas'], [0.9, b]]),
    props: [{ k: 'box', size: [0.12, 0.08, 1.7], pos: [0, 0.22, 0.05] }, { k: 'follow', shape: 'box', size: [0.3, 0.06, 0.26], soft: true, at: (r) => [0, 0.295, r.pelvis.pos.z] }, { k: 'box', size: [0.4, 0.3, 0.04], pos: [0, 0.28, 0.84], rx: -35 }, { k: 'cyl', r: 0.22, len: 0.12, pos: [0, 0.4, 1.12], axis: 'x' }, { k: 'cable', from: [0, 0.62, 1.05], to: 'mid' }, { k: 'bar', len: 0.6 }], cam: { yaw: 78, dist: 3.1, look: [0, 0.6, 0.25] } };
};

// ------------------------------------------------------------------ Movilidad y estiramientos
const hold = (a: Pose, b: Pose, go: string, stay: string): Pick<Motion, 'dur' | 'pose' | 'cues'> => seq([[1.8, a, go], [3.2, b, stay], [1.6, b, 'Vuelve despacio'], [0.4, a]]);
const HIPS: ArmPose = { h: [0.17, 1.0, 0.05], hd: [-0.3, -0.6, 0.6], palm: [-1, 0, -0.3], e: [1, 0, -0.4], curl: 0.2 };
const WALL_HAND: ArmPose = { h: [0.17, 1.38, 0.555], hd: [0, 1, 0.05], palm: [0, 0, 1], curl: 0, e: [0.4, -1, 0] };
const oneLeg = (lL: LegPose, more: Partial<Pose> = {}): Pose => stand(HIPS, { p: [-0.03, 0.932, 0], lR: { a: [-0.1, 0.08, -0.01], k: [0, 0, 1], toe: [-0.12, 0, 1] }, lL, ...more });
const straightLeg = (deg: number): LegPose => ({ t: [0.06, -Math.cos(deg * rad), Math.sin(deg * rad)], s: [0.04, -Math.cos((deg - 8) * rad), Math.sin((deg - 8) * rad)] });

const M: Record<string, () => Motion> = {
  // Empuje
  'bench-bar': () => press('bar', -90), 'bench-db': () => press('db', -90),
  'incline-bar': () => press('bar', -58), 'incline-db': () => press('db', -58), 'incline-smith': () => press('smith', -58),
  'cable-fly': () => ({ ...rep(stand(FLY.o, { pr: [12, 0, 0], p: [0, 0.92, 0], lL: { a: [0.11, 0.08, 0.2], k: [0, 0, 1] }, lR: { a: [-0.11, 0.1, -0.2], k: [0, 0, 1] } }), stand({ u: [0.3, -0.5, 0.9], f: [-0.3, -0.45, 1] }, { pr: [12, 0, 0], p: [0, 0.92, 0], lL: { a: [0.11, 0.08, 0.2], k: [0, 0, 1] }, lR: { a: [-0.11, 0.1, -0.2], k: [0, 0, 1] } }), 'Junta las manos en arco', 'Abre hasta notar el pecho'), props: [...tower(-1.05, -0.2), ...tower(1.05, -0.2), { k: 'cable', from: [1.0, 2.0, -0.15], to: 'L' }, { k: 'cable', from: [-1.0, 2.0, -0.15], to: 'R' }], cam: { yaw: 26, dist: 3.5, look: [0, 1.08, 0] } }),
  'band-fly': () => ({ ...rep(stand(FLY.o), stand(FLY.c), 'Junta las manos en arco', 'Abre controlando la banda'), props: [...tower(0, -0.62), { k: 'cyl', r: 0.02, len: 0.76, pos: [0, 1.38, -0.56], axis: 'x' }, { k: 'band', from: [0.36, 1.38, -0.56] }], cam: { yaw: 32, dist: 3.2 } }),
  'pec-deck': () => ({ ...rep(sit(FLY.o), sit(FLY.c), 'Junta los brazos al frente', 'Abre controlando'), props: [...seatProps(), ...tower(0, -0.42, 1.9), ...(['L', 'R'] as const).map((s): Prop => ({ k: 'follow', shape: 'cyl', size: [0.018, 0.2, 0], at: (r) => { const p = r.hand[s].pos; return [p.x, p.y, p.z]; } }))], cam: { yaw: 28, pitch: 14, dist: 2.7, look: [0, 0.95, 0.1] } }),
  pushup: () => pushup('full'), 'scap-pushup': () => pushup('scap'),
  'shoulder-db': () => overheadPress('db'), 'shoulder-bar': () => overheadPress('bar'), 'shoulder-machine': () => overheadPress('machine'),
  dips: () => dips(), 'dips-weighted': () => dips([{ k: 'follow', shape: 'cyl', size: [0.13, 0.04, 1], at: (r) => rel(r.pelvis, 0, -0.32, 0.18) }]),
  'dips-assisted': () => dips([{ k: 'follow', shape: 'box', size: [0.4, 0.07, 0.34], soft: true, at: (r) => [0, Math.min(r.knee.L.y, r.knee.R.y) - 0.1, r.knee.L.z - 0.12] }]),
  // Hombro
  'lateral-db': () => lateral('db'), 'lateral-cable': () => lateral('cable'),
  'front-raise': () => ({ ...rep(stand({ u: [0.1, -1, 0.05], f: [0.08, -1, 0.15], roll: 180 }), stand({ u: [0.08, 0.02, 1], f: [0.04, 0.06, 1], roll: 180, e: [0, -1, 0] }), 'Sube hasta la altura del hombro', 'Baja despacio'), props: dumbbells, cam: { yaw: 48, dist: 3.2 } }),
  'rear-db': () => ({ ...rep({ ...HINGE, L: { h: [0.1, 0.52, 0.28], e: [1, 0.4, -0.2], palm: [-1, 0, 0] } } as Pose, { ...HINGE, L: { h: [0.7, 1.08, 0.2], e: [0, 1, -0.6], palm: [0, -1, 0] } } as Pose, 'Abre los brazos hacia los lados', 'Baja despacio'), props: dumbbells, cam: { yaw: 142, pitch: 16, dist: 3.1, look: [0, 0.85, 0] } }),
  'rear-machine': () => ({ ...rep(sit({ u: [0.25, -0.05, 1], f: [0.05, -0.05, 1], roll: 90 }, { pr: [4, 0, 0] }), sit({ u: [1, -0.05, -0.12], f: [1, -0.05, 0.25], roll: 90 }, { pr: [4, 0, 0] }), 'Abre llevando los brazos atrás', 'Vuelve controlando'), props: [...seatProps(false), { k: 'box', size: [0.26, 0.42, 0.07], pos: [0, 0.92, 0.23], soft: true }, ...tower(0, 0.62, 1.8)], cam: { yaw: 145, pitch: 16, dist: 2.8, look: [0, 0.95, 0] } }),
  'face-pull': () => ({ ...rep(stand({ h: [0.06, 1.5, 0.6], e: [1, 0, -0.2], roll: 90 }), stand({ h: [0.24, 1.62, 0.16], e: [1, 0.12, -0.45], palm: [-0.6, -0.4, 0.4] }), 'Tira hacia la cara con los codos altos', 'Vuelve despacio'), props: [...tower(0, 1.35), { k: 'cable', from: [0, 1.62, 1.28], to: 'mid', rope: true }], cam: { yaw: 128, dist: 3.2, look: [0, 1.15, 0.2] } }),
  'high-row': () => ({ ...rep(sit({ h: [0.3, 1.05, 0.63], e: [1, 0.1, -0.3], palm: [0, -1, 0], scap: 0.02 }), sit({ h: [0.36, 1.06, 0.2], e: [1, 0.1, -0.8], palm: [0, -1, 0], scap: -0.03 }), 'Tira con los codos abiertos', 'Vuelve despacio'), props: [...seatProps(false), ...tower(0, 1.3), { k: 'cable', from: [0, 1.2, 1.24], to: 'mid' }, { k: 'bar', len: 0.95 }], cam: { yaw: 128, dist: 3.0, look: [0, 0.95, 0.2] } }),
  shrug: () => ({ ...rep(stand({ ...HANG, curl: 1 }), stand({ ...HANG, curl: 1, shrug: 0.06 }), 'Sube los hombros hacia las orejas', 'Baja despacio'), props: dumbbells, cam: { yaw: 150, dist: 3.1 } }),
  // Brazos
  'curl-bar': () => curl(0, [barbell(0.13)]), 'curl-ez': () => curl(0, [EZ]), 'curl-db': () => curl(0, dumbbells, { alt: true }),
  'curl-cable': () => curl(0, [...lowPulley(), { k: 'bar', len: 0.6 }], { cable: true }), hammer: () => curl(90, dumbbells), 'hammer-cross': () => curl(90, dumbbells, { cross: true }),
  'hammer-cable': () => curl(90, lowPulley(true), { cable: true }), 'reverse-ez': () => curl(180, [EZ]), 'reverse-cable': () => curl(180, [...lowPulley(), { k: 'bar', len: 0.6 }], { cable: true }),
  preacher: () => {
    const mk = (f: V3): Pose => ({ p: SEAT, pr: [16, 0, 0], L: { u: [0, -0.75, 0.7], f }, lL: SEAT_FEET });
    return { ...rep(mk([0, -0.62, 0.8]), mk([0, 0.98, 0.15]), 'Sube sin despegar los brazos', 'Baja sin bloquear el codo'), props: [...seatProps(false), { k: 'box', size: [0.55, 0.42, 0.07], pos: [0, 0.76, 0.36], rx: -44, soft: true }, { k: 'box', size: [0.07, 0.6, 0.07], pos: [0, 0.3, 0.46] }, EZ], cam: { yaw: 62, dist: 2.7, look: [0, 0.85, 0.2] } };
  },
  'skull-bar': () => skull([EZ], 180), 'skull-db': () => skull(dumbbells, 90), pushdown: () => pushdown(false), 'pushdown-rope': () => pushdown(true),
  'overhead-cable': () => ({ ...rep(stand(OVER_BENT, { pr: [14, 0, 0] }), stand(OVER_UP, { pr: [14, 0, 0] }), 'Estira los codos por encima', 'Dobla sin mover los brazos'), props: [...tower(0, -0.85), { k: 'cable', from: [0, 1.0, -0.78], to: 'mid', rope: true }], cam: { yaw: 72, dist: 3.5, look: [0, 1.12, -0.1] } }),
  'overhead-db': () => ({ ...rep(sit(OVER_BENT), sit(OVER_UP), 'Estira los codos por encima', 'Baja detrás de la cabeza'), props: [...seatProps(), { k: 'dumbbell', hand: 'both' }], cam: { yaw: 62, dist: 3.0, look: [0, 1.05, 0] } }),
  'wrist-bar': () => wristCurl(true, [{ k: 'bar', len: 0.9, plate: 0.09 }]), 'wrist-db': () => wristCurl(true, dumbbells), 'wrist-reverse': () => wristCurl(false, [{ k: 'bar', len: 0.9, plate: 0.09 }]),
  farmer: () => walk(1.25, 'load', dumbbells, 'Pasos cortos, tronco firme'),
  'grip-hold': () => ({ ...rep(stand({ ...HANG, curl: 1, roll: 90 }), stand({ ...HANG, curl: 1, roll: 90, shrug: -0.012 }), 'Aprieta fuerte y mantén', 'Respira sin soltar', [1.6, 0.4, 1.6, 0.4]), props: dumbbells, cam: { yaw: 35, dist: 3.1 } }),
  hang: () => ({ ...loop(3.6, (t) => ({ p: [0, 1.05, 0.015 * S(t)], pr: [2 * S(t), 0, 0], L: { h: [0.26, 2.15, 0], e: [0.6, -0.4, -0.5], palm: [0, 0, 1], shrug: 0.01 * C(t) }, lL: { t: [0.04, -1, 0.02], s: [0.02, -1, -0.12], toe: [0, -0.7, 0.7] } }), [[0, 'Cuelga con los brazos estirados y respira']]), props: PULLUP_BAR, cam: { yaw: 28, dist: 4.0, look: [0, 1.2, 0] } }),
  // Espalda
  'lat-wide': () => pulldown('wide'), 'lat-close': () => pulldown('close'), 'row-close': () => seatedRow(false), 'row-bar-cable': () => seatedRow(true),
  pullup: () => {
    const mk = (y: number): Pose => ({ p: [0, y, -0.03], pr: [-6, 0, 0], L: { h: [0.36, 2.15, 0], e: [0.8, -1, 0.1], palm: [0, 0, 1] }, lL: { t: [0.03, -1, 0.05], s: [0, -0.75, -0.65] } });
    return { ...rep(mk(1.07), mk(1.47), 'Sube llevando los codos abajo', 'Baja hasta estirar los brazos'), props: PULLUP_BAR, cam: { yaw: 150, dist: 4.0, look: [0, 1.3, 0] } };
  },
  'row-barbell': () => ({ ...rep({ ...HINGE, pr: [55, 0, 0], L: { h: [0.3, 0.5, 0.24], e: [0.4, 0, -1], palm: [0, 0, -1] } } as Pose, { ...HINGE, pr: [55, 0, 0], L: { h: [0.3, 0.84, 0.13], e: [0.45, 0.4, -1], palm: [0, 0, -1], scap: -0.02 } } as Pose, 'Tira de la barra hacia el abdomen', 'Baja sin redondear la espalda'), props: [barbell()], cam: { yaw: 118, dist: 3.2, look: [0, 0.8, 0] } }),
  'row-db': () => {
    const b: Pose = { p: [0.02, 0.93, -0.18], pr: [74, 0, 0], n: [-18, 0, 0], L: { h: [0.23, 0.48, 0.32], e: [0.2, 0.3, -1], palm: [-1, 0, 0] }, R: { h: [-0.16, 0.5, 0.42], hd: [0, -0.2, 1], palm: [0, -1, 0], curl: 0.1, e: [-0.6, 0, -1] }, lL: { a: [0.24, 0.08, -0.26], k: [0.1, 0, 1], toe: [0.1, 0, 1] }, lR: { a: [-0.1, 0.52, -0.62], k: [0, -1, 0.6], toe: [0, 0, -1] } };
    return { ...rep(b, { ...b, L: { h: [0.21, 0.92, 0.1], e: [0.2, 0.8, -1], palm: [-1, 0, 0], scap: -0.03 } }, 'Lleva el codo hacia la cadera', 'Baja estirando el brazo'), props: [{ k: 'dumbbell', hand: 'L' }, { k: 'box', size: [0.3, 0.07, 1.2], pos: [-0.12, 0.415, -0.05], soft: true }, { k: 'box', size: [0.07, 0.38, 0.07], pos: [-0.12, 0.19, -0.5] }, { k: 'box', size: [0.07, 0.38, 0.07], pos: [-0.12, 0.19, 0.4] }], cam: { yaw: 58, dist: 3.0, look: [0, 0.72, 0] } };
  },
  'row-machine': () => ({ ...rep(sit({ h: [0.22, 0.98, 0.64], e: [0.4, -0.3, -1], palm: [-1, 0, 0], scap: 0.02 }, { pr: [4, 0, 0] }), sit({ h: [0.25, 0.9, 0.18], e: [0.35, -0.2, -1], palm: [-1, 0, 0], scap: -0.03 }, { pr: [4, 0, 0] }), 'Tira llevando los codos atrás', 'Vuelve controlando'), props: [...seatProps(false), { k: 'box', size: [0.24, 0.36, 0.07], pos: [0, 0.88, 0.23], soft: true }, ...tower(0, 0.85, 1.6), ...(['L', 'R'] as const).map((s): Prop => ({ k: 'follow', shape: 'cyl', size: [0.018, 0.16, 0], at: (r) => { const p = r.hand[s].pos; return [p.x, p.y, p.z]; } }))], cam: { yaw: 122, dist: 2.9, look: [0, 0.88, 0.2] } }),
  // Pierna
  'squat-bar': () => squat('bar'), 'squat-smith': () => squat('smith'), 'squat-body': () => squat('body'), 'squat-deep': () => squat('deep'),
  'hip-thrust': () => {
    const legs: LegPose = { a: [0.17, 0.08, 0.46], k: [0.15, 1, 0.3], toe: [0.1, 0, 1] };
    const mk = (p: V3, pitch: number, n: number): Pose => ({ p, pr: [pitch, 0, 0], n: [n, 0, 0], L: { h: on(p, pitch, 0.32, 0.03, 0.15), e: [1, -0.3, -0.4], palm: [0, -0.4, 1] }, lL: legs });
    return { ...rep(mk([0, 0.26, -0.04], -58, 18), mk([0, 0.5, 0], -90, 24), 'Sube la cadera apretando los glúteos', 'Baja controlando', [1.1, 0.6, 1.5, 0.25]), props: [{ k: 'box', size: [1.1, 0.08, 0.38], pos: [0, 0.37, -0.58], soft: true }, { k: 'box', size: [0.9, 0.33, 0.08], pos: [0, 0.165, -0.6] }, { k: 'bar', len: 1.7, plate: 0.225, at: (r) => rel(r.pelvis, 0, 0.03, 0.15) }], cam: { yaw: 64, pitch: 12, dist: 3.0, look: [0, 0.45, -0.05] } };
  },
  'glute-bridge': () => ({ ...rep({ ...SUPINE, L: FLAT_ARM, lL: BENT } as Pose, { p: [0, 0.36, 0.06], pr: [-112, 0, 0], n: [26, 0, 0], L: FLAT_ARM, lL: BENT }, 'Sube la cadera apretando los glúteos', 'Baja controlando', [1.1, 0.8, 1.4, 0.3]), props: [mat], cam: { yaw: 66, pitch: 12, dist: 2.6, look: [0, 0.28, -0.05] } }),
  rdl: () => hinge('bar'), 'hinge-stick': () => hinge('stick'),
  'leg-press': () => {
    const p: V3 = [0, 0.42, 0], n: V3 = [0, 0.64, 0.77];
    const mk = (a: V3): Pose => ({ p, pr: [-42, 0, 0], n: [18, 0, 0], L: { h: [0.3, 0.42, 0.06], e: [0.6, 0, -1], palm: [-1, 0, 0] }, lL: { a, k: [0.35, 1, -0.5], toe: [0.12, 0.77, -0.64] } });
    return { ...rep(mk([0.17, 0.94, 0.63]), mk([0.18, 0.71, 0.36]), 'Baja sin despegar la cadera', 'Empuja sin bloquear las rodillas', [1.6, 0.2, 1.2, 0.3]), props: [{ k: 'box', size: [0.44, 0.78, 0.08], pos: on(p, -42, 0, 0.36, -0.16), rx: -42, soft: true }, { k: 'box', size: [0.44, 0.08, 0.32], pos: [0, 0.29, 0.06], soft: true }, { k: 'box', size: [0.3, 0.25, 0.5], pos: [0, 0.125, -0.1] },
      { k: 'follow', shape: 'box', size: [0.72, 0.55, 0.06], rx: 90 - 39.7 - 90, at: (r) => [0, (r.foot.L.pos.y + r.foot.R.pos.y) / 2 + n[1] * 0.06, (r.foot.L.pos.z + r.foot.R.pos.z) / 2 + n[2] * 0.06] }, ...[-0.42, 0.42].map((x): Prop => ({ k: 'box', size: [0.05, 0.05, 1.9], pos: [x, 0.66, 0.55], rx: -39.7 }))], cam: { yaw: 64, dist: 3.2, look: [0, 0.68, 0.1] } };
  },
  'leg-ext': () => kneeMachine([0.04, -1, -0.12], [0.04, 0.02, 1], 1, 'Estira las rodillas', 'Baja despacio'),
  'leg-curl-seated': () => kneeMachine([0.04, -0.05, 1], [0.04, -1, -0.45], -1, 'Dobla las rodillas hacia atrás', 'Vuelve despacio'),
  'leg-curl-lying': () => {
    const mk = (s: V3): Pose => ({ p: [0, 0.74, 0], pr: [90, 0, 0], n: [-22, 0, 0], L: { h: [0.2, 0.5, 0.66], e: [1, -0.2, -0.4], palm: [-1, 0, 0] }, lL: { t: [0.03, -0.02, -1], s } });
    return { ...rep(mk([0.02, 0.0, -1]), mk([0.02, 1, 0.1]), 'Lleva los talones hacia los glúteos', 'Baja despacio'), props: [{ k: 'box', size: [0.42, 0.08, 1.2], pos: [0, 0.59, 0.1], soft: true }, { k: 'box', size: [0.1, 0.55, 0.1], pos: [0, 0.275, 0.45] }, { k: 'box', size: [0.1, 0.55, 0.1], pos: [0, 0.275, -0.3] }, shinPad(-1)], cam: { yaw: 116, pitch: 14, dist: 3.1, look: [0, 0.72, -0.1] } };
  },
  abduction: () => hipMachine(true), adduction: () => hipMachine(false), calf,
  lunge: () => lunge('static'), 'lunge-db': () => lunge('static', dumbbells), 'split-squat': () => lunge('split', dumbbells), 'lunge-reach': () => lunge('reach'),
  // Tronco
  crunch, plank: () => ({ ...loop(3.4, (t) => ({ p: [0, 0.265 + 0.004 * S(t), -0.1], pr: [84, 0, 0], n: [-8, 0, 0], L: { h: [0.17, 0.045, 0.62], hd: [-0.15, 0, 1], palm: [-1, 0, 0], e: [0.1, -1, -0.2] }, lL: { a: [0.09, 0.12, -0.94], k: [0, -1, 0], toe: [0, -1, 0.45] } }), [[0, 'Mantén el cuerpo en línea y respira']]), props: [mat], cam: { yaw: 70, pitch: 12, dist: 2.7, look: [0, 0.28, -0.1] } }),
  'leg-raise': () => ({ ...rep({ ...SUPINE, L: FLAT_ARM, lL: { t: [0.04, 0.05, 1], s: [0.02, 0.03, 1] } } as Pose, { ...SUPINE, L: FLAT_ARM, lL: { t: [0.04, 1, 0.12], s: [0.02, 1, 0.2] } } as Pose, 'Sube las piernas sin arquear la espalda', 'Baja despacio'), props: [mat], cam: { yaw: 68, pitch: 14, dist: 3.1, look: [0, 0.4, 0.1] } }),
  'back-ext': () => { const mk = (d: number, s: number): Pose => ({ p: [0, 0.86, 0], pr: [d, 0, 0], s: [s, 0, 0], L: { u: [0.5, -0.5, 0.8], f: [-0.9, 0.35, 0.3], curl: 0.3 }, lL: { a: [0.1, 0.36, -0.65], k: [0, -1, 0.6], toe: [0, -0.7, 0.7] } }); return { ...rep(mk(115, 18), mk(52, 0), 'Sube hasta alinear el tronco', 'Baja despacio'), props: [{ k: 'box', size: [0.4, 0.1, 0.24], pos: [0, 0.72, 0.03], rx: 40, soft: true }, { k: 'box', size: [0.08, 0.68, 0.08], pos: [0, 0.34, 0] }, { k: 'box', size: [0.4, 0.05, 0.3], pos: [0, 0.27, -0.62], rx: 45 }], cam: { yaw: 72, dist: 3.0, look: [0, 0.8, 0.1] } }; },
  // Calentamiento general
  march, walk: () => walk(1.05, 'swing', treadmill, 'Paso ligero y brazos sueltos'), 'walk-easy': () => walk(1.5, 'swing', [], 'Paso tranquilo, suelta los hombros'), bike, rower,
  // Movilidad
  'shoulder-circles': () => ({ ...loop(2.6, (t) => stand({ u: [0.16, -1, 0.02], f: [0.12, -1, 0.14], roll: 80, curl: 0.4, shrug: 0.035 + 0.045 * C(t), scap: 0.045 * S(t) }), [[0, 'Círculos amplios con los hombros']]), props: [], cam: { close: true, yaw: 40, dist: 2.3, look: [0, 1.32, 0] } }),
  'arm-swings': () => {
    const open: ArmPose = { u: [1, -0.02, -0.18], f: [1, 0, 0.05], roll: 0, curl: 0.1 };
    const cross = (over: number): Pose => stand({ u: [0.15, -0.05 + over, 1], f: [-0.85, over, 0.55], roll: 0, curl: 0.1 }, { R: mirrorArm({ u: [0.15, -0.05 - over, 1], f: [-0.85, -over, 0.55], roll: 0, curl: 0.1 }) });
    return { ...seq([[0.8, stand(open), 'Cruza los brazos por delante'], [0.15, cross(0.14)], [0.8, cross(0.14), 'Ábrelos sin tirones'], [0.15, stand(open)], [0.8, stand(open), 'Cruza cambiando el brazo de arriba'], [0.15, cross(-0.14)], [0.8, cross(-0.14), 'Ábrelos sin tirones'], [0.15, stand(open)]]), props: [], cam: { yaw: 28, dist: 3.1, look: [0, 1.08, 0] } };
  },
  'wall-slides': () => {
    const mk = (L: ArmPose): Pose => stand(L, { p: [0, 0.91, 0.05], lL: { a: [0.13, 0.08, 0.16], k: [0.1, 0, 1], toe: [0.1, 0, 1] } });
    return { ...rep(mk({ u: [1, -0.35, 0], f: [0.1, 1, 0], roll: 0, curl: 0.1, e: [0, -1, 0] }), mk({ u: [0.55, 1, 0], f: [0.12, 1, 0], roll: 0, curl: 0.1, e: [1, 0, 0] }), 'Desliza los brazos hacia arriba', 'Baja los codos hacia las costillas'), props: [wall(-0.17)], cam: { yaw: 24, dist: 3.4, look: [0, 1.12, 0] } };
  },
  'thoracic-rot': () => {
    const mk = (y: number, u: V3, f: V3): Pose => ({ ...FOURS([0, y, 0], [0, y * 0.4, 0]), R: { u, f, curl: 0.2 } });
    return { ...rep(mk(22, [-0.75, 0.05, 0.75], [0.75, 0.42, -0.55]), mk(-48, [-1, 0.12, -0.1], [0.92, 0.42, -0.12]), 'Abre el codo hacia el techo', 'Vuelve despacio', [1.5, 0.5, 1.5, 0.3]), props: [mat], cam: { yaw: -52, pitch: 16, dist: 2.7, look: [0, 0.48, -0.1] } };
  },
  'scap-control': () => ({ ...rep(stand({ u: [0.1, 0, 1], f: [0.05, 0, 1], roll: 90, curl: 0.2, e: [0.5, -1, 0], scap: 0.05 }), stand({ u: [0.16, 0, 1], f: [0.1, 0, 1], roll: 90, curl: 0.2, e: [0.5, -1, 0], scap: -0.05 }), 'Junta las escápulas sin doblar los codos', 'Sepáralas llevando las manos al frente', [1, 0.4, 1, 0.3]), props: [], cam: { yaw: 128, dist: 2.7, look: [0, 1.2, 0.1] } }),
  'band-pull': () => ({ ...rep(stand({ u: [0.15, -0.05, 1], f: [0.05, -0.05, 1], roll: 180, e: [0.5, -1, 0] }), stand({ u: [1, -0.05, 0.1], f: [1, -0.05, 0.15], roll: 180, scap: -0.03, e: [0, -1, -0.5] }), 'Separa la banda hacia el pecho', 'Vuelve controlando'), props: [{ k: 'band' }], cam: { yaw: 32, dist: 2.9, look: [0, 1.15, 0.1] } }),
  'elbow-circles': () => ({ ...rep(stand({ ...CURL_LOW, roll: 180, curl: 0.3 }), stand({ ...CURL_TOP, roll: 0, curl: 0.3 }), 'Dobla girando las palmas hacia arriba', 'Estira girándolas hacia abajo', [1.1, 0.2, 1.1, 0.2]), props: [], cam: { close: true, yaw: 38, dist: 2.6, look: [0, 1.15, 0.1] } }),
  'wrist-circles': () => ({ ...loop(2, (t) => stand({ u: [0.12, -1, 0.1], f: [-0.12, 0.12, 1], h: undefined, hd: [0.5 * C(t) - 0.1, 0.5 * S(t) + 0.1, 0.9], palm: [-0.6, -0.8, 0], curl: 0.9 }), [[0, 'Círculos lentos con las muñecas']]), props: [], cam: { close: true, yaw: 42, dist: 1.7, look: [0, 1.12, 0.2] } }),
  'grip-pumps': () => ({ ...rep(stand({ u: [0.12, -1, 0.1], f: [0.02, 0.2, 1], roll: 0, curl: 0 }), stand({ u: [0.12, -1, 0.1], f: [0.02, 0.2, 1], roll: 0, curl: 1 }), 'Cierra en puño', 'Abre estirando los dedos', [0.5, 0.3, 0.5, 0.3]), props: [], cam: { close: true, yaw: 42, pitch: 22, dist: 1.7, look: [0, 1.15, 0.2] } }),
  'ankle-rocks': () => {
    const mk = (z: number, y: number): Pose => ({ p: [0, y, z], pr: [8, 0, 0], L: WALL_HAND, lL: { a: [0.09, 0.08, 0.26], k: [0, 0, 1], toe: [0, 0, 1] }, lR: { a: [-0.1, 0.12, -0.42], k: [0, 0, 1], toe: [0, -0.35, 1] } });
    return { ...rep(mk(-0.06, 0.86), mk(0.1, 0.78), 'Lleva la rodilla hacia la pared', 'Vuelve sin levantar el talón', [1.1, 0.4, 1.1, 0.2]), props: [wall(0.62)], cam: { yaw: 74, dist: 3.1, look: [0, 0.85, 0.1] } };
  },
  'leg-swing': () => ({ ...rep(oneLeg(straightLeg(-28), { pr: [8, 0, 0], R: { h: [-0.5, 1.12, 0.1], e: [-0.3, -1, -0.4], palm: [0, -1, 0] } }), oneLeg(straightLeg(58), { pr: [-4, 0, 0], R: { h: [-0.5, 1.12, 0.1], e: [-0.3, -1, -0.4], palm: [0, -1, 0] } }), 'Balancea la pierna al frente', 'Llévala atrás con control', [0.8, 0.05, 0.8, 0.05]), props: [...tower(-0.55, 0.1, 1.08)], cam: { yaw: 66, dist: 3.4, look: [0, 0.95, 0.05] } }),
  'hip-opener': () => {
    const up: LegPose = { t: [0.1, 0.1, 1], s: [0.02, -1, 0.02] }, out: LegPose = { t: [1, 0.05, 0.2], s: [0.05, -1, -0.02], k: [1, 0.2, 0.3] }, down: LegPose = { a: [0.12, 0.08, -0.01], k: [0.3, 0, 1], toe: [0.15, 0, 1] };
    return { ...seq([[0.9, oneLeg(down), 'Eleva la rodilla al frente'], [1.1, oneLeg(up), 'Ábrela hacia el lado'], [1, oneLeg(out), 'Baja con control'], [0.3, oneLeg(down)]]), props: [], cam: { yaw: 24, dist: 3.3, look: [0, 0.95, 0] } };
  },
  'cat-cow': () => catCow(1), 'cat-cow-slow': () => catCow(1.6),
  // Vuelta a la calma
  breathing: () => {
    const mk = (b: number): Pose => ({ ...SUPINE, s: [-3 * b, 0, 0], L: { h: [0.05, 0.232 + 0.03 * b, -0.14], hd: [-0.9, -0.1, -0.2], palm: [0, -1, 0], curl: 0.1, e: [1, -0.2, 0] }, R: { h: [-0.05, 0.252 + 0.012 * b, -0.36], hd: [0.9, -0.1, -0.2], palm: [0, -1, 0], curl: 0.1, e: [-1, -0.2, 0] }, lL: BENT }) as Pose;
    return { ...seq([[3, mk(0), 'Inhala por la nariz: sube el abdomen'], [0.6, mk(1)], [4, mk(1), 'Exhala despacio por la boca'], [0.5, mk(0)]]), props: [mat], cam: { yaw: 62, pitch: 18, dist: 2.4, look: [0, 0.25, -0.1] } };
  },
  'chest-open': () => {
    const arm: ArmPose = { h: [0.55, 1.62, 0.02], hd: [0, 1, 0], palm: [0, 0, 1], curl: 0, e: [0.6, -1, -0.1] };
    const mk = (y: number): Pose => stand(arm, { p: [0, 0.925, 0.06], pr: [0, y * 0.5, 0], s: [0, y * 0.5, 0], R: mirrorArm(HANG), lL: { a: [0.12, 0.08, -0.1], k: [0, 0, 1] }, lR: { a: [-0.12, 0.08, 0.22], k: [0, 0, 1] } });
    return { ...hold(mk(0), mk(-38), 'Gira el cuerpo al lado contrario', 'Mantén y respira'), props: [{ k: 'box', size: [0.09, 2.1, 0.1], pos: [0.58, 1.05, 0.1] }], cam: { yaw: -18, dist: 3.2, look: [0.08, 1.05, 0] } };
  },
  'hamstring-stretch': () => {
    const legs = { lL: { a: [0.1, 0.33, 0.62], k: [0, 1, 0.2], toe: [0, 1, 0.3] } as LegPose, lR: { a: [-0.1, 0.08, -0.08], k: [0, 0, 1], toe: [-0.1, 0, 1] } as LegPose };
    return { ...hold({ p: [0, 0.92, -0.08], L: HIPS, ...legs }, { p: [0, 0.91, -0.16], pr: [48, 0, 0], n: [-10, 0, 0], L: { h: [0.11, 0.69, 0.32], hd: [0, -0.65, 0.75], palm: [0, -0.75, -0.65], curl: 0.1, e: [0.6, 0.2, -1] }, ...legs }, 'Inclínate desde la cadera, espalda recta', 'Mantén una tensión suave'), props: [{ k: 'box', size: [0.5, 0.24, 0.3], pos: [0.05, 0.12, 0.62] }], cam: { yaw: 68, dist: 3.2, look: [0, 0.88, 0.1] } };
  },
  'quad-stretch': () => {
    const R: ArmPose = { h: [-0.5, 1.15, 0.12], e: [-0.3, -1, -0.4], palm: [0, -1, 0] };
    const foot: LegPose = { t: [0.02, -1, -0.06], s: [0.02, 0.86, -0.5], toe: [0, 0.45, -1] };
    const rest = oneLeg({ a: [0.11, 0.08, -0.01], k: [0, 0, 1], toe: [0.1, 0, 1] }, { R, L: HANG });
    // Paso intermedio con la planta hacia atrás: el pie sube sin dar la vuelta
    const mid = oneLeg({ t: [0.03, -1, 0], s: [0.02, -0.25, -1], toe: [0, -1, 0] }, { R, pr: [-1, 0, 0], L: { h: [0.17, 0.82, -0.16], e: [0.5, 0.2, -1], palm: [0, 0.1, 1], curl: 0.4 } });
    const grab = oneLeg(foot, { R, pr: [-3, 0, 0], L: { h: [0.13, 0.84, -0.33], e: [0.5, 0.2, -1], palm: [0, 0.3, 1] } });
    return { ...seq([[1, rest, 'Lleva el talón hacia el glúteo'], [1, mid], [3.2, grab, 'Rodillas juntas y respira'], [0.9, grab, 'Vuelve despacio'], [0.9, mid], [0.4, rest]]), props: tower(-0.55, 0.12, 1.1), cam: { yaw: 112, dist: 3.3, look: [0, 0.95, 0] } };
  },
  'hip-flexor': () => {
    const mk = (z: number, y: number, pitch: number): Pose => ({ p: [0, y, z], pr: [pitch, 0, 0], L: { h: [0.11, 0.6, 0.36], hd: [0, -0.3, 1], palm: [0, -1, 0], curl: 0.1, e: [0.8, 0, -0.5] }, lL: { a: [0.11, 0.08, 0.42], k: [0, 0.3, 1], toe: [0, 0, 1] }, lR: { a: [-0.11, 0.08, -0.58], k: [0, -1, 0.35], toe: [0, 0, -1] } });
    return { ...hold(mk(-0.14, 0.52, 10), mk(0.03, 0.46, -4), 'Lleva la cadera al frente', 'Aprieta el glúteo de atrás y respira'), props: [mat], cam: { yaw: 72, dist: 3.0, look: [0, 0.68, 0] } };
  },
  'calf-stretch': () => {
    const mk = (z: number): Pose => ({ p: [0, 0.83, z], pr: [14, 0, 0], L: WALL_HAND, lL: { a: [0.09, 0.08, 0.16], k: [0, 0, 1], toe: [0, 0, 1] }, lR: { a: [-0.1, 0.08, -0.45], k: [0, 0, 1], toe: [0, 0, 1] } });
    return { ...hold(mk(-0.16), mk(-0.03), 'Inclínate hacia la pared', 'Talón de atrás en el suelo'), props: [wall(0.62)], cam: { yaw: 76, dist: 3.1, look: [0, 0.88, 0.05] } };
  },
  'lat-stretch': () => {
    const up: ArmPose = { u: [0.12, 1, 0.05], f: [-0.25, 1, 0.05], curl: 0.2, e: [1, 0, 0.3] };
    const mk = (roll: number): Pose => stand(up, { pr: [0, 0, roll * 0.25], s: [0, 0, roll], R: { h: [-0.17, 1.0, 0.05], hd: [0.3, -0.6, 0.6], palm: [1, 0, -0.3], e: [-1, 0, -0.4], curl: 0.2 } });
    return { ...hold(mk(0), mk(24), 'Inclínate estirando el costado', 'Mantén y respira'), props: [], cam: { yaw: 14, dist: 3.5, look: [0, 1.1, 0] } };
  },
  'triceps-stretch': () => {
    const L: ArmPose = { u: [0.16, 1, 0.05], f: [-0.45, -0.85, -0.4], e: [0, 0, 1], curl: 0.1 };
    const mk = (x: number): Pose => stand({ ...L, u: [x, 1, 0.02] }, { R: { h: [0.12, 1.77, -0.02], e: [-1, 0.4, 0.1], palm: [0.4, -1, 0], curl: 0.6 } });
    return { ...hold(mk(0.34), mk(0.1), 'Empuja suave el codo hacia dentro', 'Mantén y respira'), props: [], cam: { close: true, yaw: 155, dist: 2.7, look: [0, 1.28, 0] } };
  },
  'forearm-stretch': () => {
    const mk = (a: number): Pose => { const hd: V3 = [0, Math.sin(a * rad), Math.cos(a * rad)]; return stand({ u: [-0.05, -0.02, 1], f: [-0.08, 0, 1], e: [0.4, -1, 0], hd, palm: [0, -Math.cos(a * rad), Math.sin(a * rad)], curl: 0.05 }, { R: { h: [0.1, 1.44 + 0.085 * Math.sin(a * rad), 0.6 + 0.07 * Math.cos(a * rad)], e: [-0.6, -1, 0], palm: [0.2, 0, -1], curl: 0.6 } }); };
    return { ...hold(mk(0), mk(72), 'Lleva los dedos hacia ti', 'Mantén una tensión suave'), props: [], cam: { close: true, yaw: 56, dist: 2.3, look: [0, 1.28, 0.2] } };
  },
};

const cache = new Map<string, Motion>();
export const MOTION_KEYS = Object.keys(M);
export function getMotion(key: string): Motion | null {
  if (!M[key]) return null;
  if (!cache.has(key)) cache.set(key, M[key]());
  return cache.get(key)!;
}
