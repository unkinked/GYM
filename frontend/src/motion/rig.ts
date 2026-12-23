/**
 * Esqueleto del maniquí 3D: convierte una pose (pelvis, tronco, manos y pies) en la matriz de cada hueso.
 * Las medidas deben coincidir con mannequin/build_mannequin.py. Metros; +y arriba, +z al frente, +x izquierda del maniquí.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';

export type V3 = readonly [number, number, number];

/** Brazo por destino: `h` = centro de la mano (mundo) y `e` = hacia dónde apunta el codo. O por direcciones `u`/`f` respecto al pecho. */
export interface ArmPose {
  h?: V3;
  e?: V3;
  /** Dirección del brazo y del antebrazo, relativas al pecho. */
  u?: V3;
  f?: V3;
  /** Dirección de la mano si la muñeca se dobla (mundo). */
  hd?: V3;
  /** Hacia dónde mira la palma (mundo). */
  palm?: V3;
  /** Giro de la mano sobre el antebrazo si no hay `palm`: 0 supino · 90 neutro · 180 prono. */
  roll?: number;
  /** 0 mano abierta · 1 puño. */
  curl?: number;
  /** Hombro: sube (+) y adelanta (+), en metros. */
  shrug?: number;
  scap?: number;
}
export interface LegPose {
  /** Tobillo (mundo) y hacia dónde apunta la rodilla. */
  a?: V3;
  k?: V3;
  /** Dirección de muslo y pierna (mundo). */
  t?: V3;
  s?: V3;
  /** Dirección de la punta del pie; por defecto, perpendicular a la pierna. */
  toe?: V3;
}
export interface Pose {
  p: V3;
  /** Giros en grados: [inclinación al frente, giro a su izquierda, inclinación lateral]. */
  pr?: V3;
  s?: V3;
  n?: V3;
  L: ArmPose;
  R?: ArmPose;
  lL: LegPose;
  lR?: LegPose;
}
export interface ResolvedPose extends Pose {
  R: ArmPose;
  lR: LegPose;
}

export const BONES = [
  'pelvis', 'lumbar', 'chest', 'head',
  ...['L', 'R'].flatMap((s) => ['clav', 'up1', 'up2', 'fo1', 'fo2', 'hand', 'fing', 'th1', 'th2', 'shin', 'foot'].map((b) => b + s)),
];
const INDEX = new Map(BONES.map((b, i) => [b, i]));
export const UPPER = 0.29;
export const FORE = 0.26;
export const THIGH = 0.4401;
export const SHIN = 0.4205;
export const GRIP = 0.085;

const v = (a: V3) => new Vector3(a[0], a[1], a[2]);
const mirror = (a?: V3): V3 | undefined => (a ? [-a[0], a[1], a[2]] : undefined);
export const mirrorArm = (a: ArmPose): ArmPose => ({
  ...a, h: mirror(a.h), e: mirror(a.e), u: mirror(a.u), f: mirror(a.f), hd: mirror(a.hd), palm: mirror(a.palm),
});
export const mirrorLeg = (l: LegPose): LegPose => ({ a: mirror(l.a), k: mirror(l.k), t: mirror(l.t), s: mirror(l.s), toe: mirror(l.toe) });
export const resolvePose = (p: Pose): ResolvedPose => ({ ...p, R: p.R ?? mirrorArm(p.L), lR: p.lR ?? mirrorLeg(p.lL) });

const mixN = (a: number | undefined, b: number | undefined, t: number, def: number) => (a ?? def) + ((b ?? def) - (a ?? def)) * t;
const mixV = (a: V3 | undefined, b: V3 | undefined, t: number): V3 | undefined => {
  if (!a || !b) return a ?? b;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};
/** Interpola direcciones por el arco, para que codo y rodilla no se encojan a mitad del gesto. */
const mixD = (a: V3 | undefined, b: V3 | undefined, t: number): V3 | undefined => {
  if (!a || !b) return a ?? b;
  const A = v(a).normalize(), B = v(b).normalize();
  const w = Math.acos(Math.min(1, Math.max(-1, A.dot(B))));
  if (w < 1e-3) return [A.x, A.y, A.z];
  A.multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).addScaledVector(B, Math.sin(t * w) / Math.sin(w));
  return [A.x, A.y, A.z];
};
const mixArm = (a: ArmPose, b: ArmPose, t: number): ArmPose => ({
  h: mixV(a.h, b.h, t), e: mixD(a.e, b.e, t), u: mixD(a.u, b.u, t), f: mixD(a.f, b.f, t), hd: mixD(a.hd, b.hd, t),
  palm: mixD(a.palm, b.palm, t), curl: mixN(a.curl, b.curl, t, 1), roll: mixN(a.roll, b.roll, t, 0), shrug: mixN(a.shrug, b.shrug, t, 0), scap: mixN(a.scap, b.scap, t, 0),
});
const mixLeg = (a: LegPose, b: LegPose, t: number): LegPose => ({
  a: mixV(a.a, b.a, t), k: mixD(a.k, b.k, t), t: mixD(a.t, b.t, t), s: mixD(a.s, b.s, t), toe: mixD(a.toe, b.toe, t),
});
const O: V3 = [0, 0, 0];
export const mixPose = (a: ResolvedPose, b: ResolvedPose, t: number): ResolvedPose => ({
  p: mixV(a.p, b.p, t)!, pr: mixV(a.pr ?? O, b.pr ?? O, t), s: mixV(a.s ?? O, b.s ?? O, t), n: mixV(a.n ?? O, b.n ?? O, t),
  L: mixArm(a.L, b.L, t), R: mixArm(a.R, b.R, t), lL: mixLeg(a.lL, b.lL, t), lR: mixLeg(a.lR, b.lR, t),
});

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const euler = (r: V3 = O) =>
  new Quaternion().setFromAxisAngle(Y, r[1] * DEG)
    .multiply(new Quaternion().setFromAxisAngle(X, r[0] * DEG))
    .multiply(new Quaternion().setFromAxisAngle(Z, r[2] * DEG));
/** Orientación con el eje Y sobre `dir` y el eje Z lo más cerca posible de `front`. */
function basis(dir: Vector3, front: Vector3): Quaternion {
  const y = dir.clone().normalize();
  const z = front.clone().addScaledVector(y, -front.dot(y));
  if (z.lengthSq() < 1e-6) z.set(y.y, y.z, y.x).addScaledVector(y, -(y.y * y.x + y.z * y.y + y.x * y.z));
  z.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z));
}
/** Dos huesos: devuelve la articulación media y el extremo alcanzable. */
function ik(from: Vector3, to: Vector3, a: number, b: number, pole: Vector3) {
  const d = to.clone().sub(from);
  const len = Math.min(Math.max(d.length(), Math.abs(a - b) + 0.02), (a + b) * 0.9985);
  d.normalize();
  const p = pole.clone().addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-6) p.set(0, 0, -1).addScaledVector(d, d.z);
  p.normalize();
  const x = (a * a - b * b + len * len) / (2 * len);
  const mid = from.clone().addScaledVector(d, x).addScaledVector(p, Math.sqrt(Math.max(0, a * a - x * x)));
  return { mid, end: from.clone().addScaledVector(d, len) };
}

export interface Frame { pos: Vector3; q: Quaternion }
export interface RigFrame {
  bones: Frame[];
  /** Centro del agarre y eje de la barra o mancuerna en cada mano. */
  hand: Record<'L' | 'R', Frame>;
  foot: Record<'L' | 'R', Frame>;
  shin: Record<'L' | 'R', Frame>;
  knee: Record<'L' | 'R', Vector3>;
  elbow: Record<'L' | 'R', Vector3>;
  chest: Frame;
  pelvis: Frame;
  head: Frame;
}

export function solve(pose: ResolvedPose): RigFrame {
  const bones: Frame[] = BONES.map(() => ({ pos: new Vector3(), q: new Quaternion() }));
  const set = (name: string, pos: Vector3, q: Quaternion) => { bones[INDEX.get(name)!] = { pos: pos.clone(), q: q.clone() }; };
  const at = (o: Vector3, q: Quaternion, x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(q).add(o);

  const pel = v(pose.p), qp = euler(pose.pr);
  const qs = euler(pose.s), qm = qp.clone().multiply(new Quaternion().slerp(qs, 0.5)), qc = qp.clone().multiply(qs);
  const lum = at(pel, qp, 0, 0.12, 0), che = at(lum, qm, 0, 0.14, 0), neck = at(che, qc, 0, 0.36, -0.005);
  const qh = qc.clone().multiply(euler(pose.n));
  set('pelvis', pel, qp); set('lumbar', lum, qm); set('chest', che, qc); set('head', neck, qh);

  const out = { hand: {}, foot: {}, shin: {}, knee: {}, elbow: {} } as unknown as RigFrame;
  for (const s of ['L', 'R'] as const) {
    const sg = s === 'L' ? 1 : -1;
    const arm = pose[s];
    const restDir = new Vector3(sg * Math.SQRT1_2, -Math.SQRT1_2, 0);
    // Con el brazo por encima, la clavícula sube y acerca el hombro al cuello
    const base = at(che, qc, sg * 0.185, 0.26, -0.01);
    const rough = arm.h ? v(arm.h).sub(base).normalize().applyQuaternion(qc.clone().invert()) : v(arm.u ?? [sg * 0.1, -1, 0]).normalize();
    const lift = Math.max(0, rough.y + 0.15);
    const sho = at(che, qc, sg * (0.185 - 0.035 * lift - 0.25 * Math.abs(arm.scap ?? 0)), 0.26 + 0.045 * lift + (arm.shrug ?? 0), -0.01 + (arm.scap ?? 0));
    let elb: Vector3, wri: Vector3, pole: Vector3;
    if (arm.h) {
      const target = v(arm.h);
      pole = v(arm.e ?? [sg * 0.3, -0.6, -1]);
      if (arm.hd) {
        target.addScaledVector(v(arm.hd).normalize(), -GRIP);
        const r = ik(sho, target, UPPER, FORE, pole); elb = r.mid; wri = r.end;
      } else {
        const r = ik(sho, target, UPPER, FORE + GRIP, pole); elb = r.mid;
        wri = elb.clone().addScaledVector(r.end.clone().sub(elb).normalize(), FORE);
      }
    } else {
      elb = sho.clone().addScaledVector(v(arm.u ?? [sg * 0.12, -1, 0]).normalize().applyQuaternion(qc), UPPER);
      wri = elb.clone().addScaledVector(v(arm.f ?? arm.u ?? [sg * 0.12, -1, 0.1]).normalize().applyQuaternion(qc), FORE);
      pole = (arm.e ? v(arm.e) : new Vector3(0, 0, -1)).applyQuaternion(qc);
    }
    const u = elb.clone().sub(sho).normalize(), f = wri.clone().sub(elb).normalize();
    // Lado del bíceps: hacia donde se dobla el codo; casi recto, manda el polo
    const bend = f.clone().addScaledVector(u, -f.dot(u)), byPole = pole.clone().negate().addScaledVector(u, pole.dot(u)).normalize();
    const zu = bend.length() > 0.02 ? bend.normalize().lerp(byPole, Math.max(0, 1 - f.clone().cross(u).length() / 0.35)) : byPole;
    const zf = zu.clone().applyQuaternion(new Quaternion().setFromUnitVectors(u, f));
    const hd = arm.hd ? v(arm.hd).normalize() : f;
    const palm = arm.palm ? v(arm.palm) : zf.clone().applyAxisAngle(f, sg * (arm.roll ?? 0) * DEG);
    const qHand = basis(hd, palm), qElbow = basis(f, zf);
    const qRoll = basis(f, new Vector3(0, 0, 1).applyQuaternion(qHand).applyQuaternion(new Quaternion().setFromUnitVectors(hd, f)));
    const clavQ = qc.clone();
    set('clav' + s, sho, clavQ);
    const swing = new Quaternion().setFromUnitVectors(restDir.clone().applyQuaternion(qc), u).multiply(qc).multiply(basis(restDir, Z));
    const qUp = basis(u, zu);
    set('up1' + s, sho, swing.clone().slerp(qUp, 0.35)); set('up2' + s, sho, qUp);
    // El antebrazo gira siempre por el lado de la pronación: así no da la vuelta al llegar a 180°
    const zHand = new Vector3(0, 0, 1).applyQuaternion(qRoll), turn0 = Math.atan2(zf.clone().cross(zHand).dot(f), zf.dot(zHand)) * sg;
    const turn = turn0 < -Math.PI / 2 ? turn0 + 2 * Math.PI : turn0;
    const twist = (k: number) => new Quaternion().setFromAxisAngle(f, sg * turn * k).multiply(qElbow);
    set('fo1' + s, elb, twist(0.3)); set('fo2' + s, elb, twist(0.8));
    set('hand' + s, wri, qHand);
    const knuckle = at(wri, qHand, 0, 0.088, 0.004);
    set('fing' + s, knuckle, qHand.clone().multiply(new Quaternion().setFromAxisAngle(X, (arm.curl ?? 1) * 1.75)));
    out.hand[s] = { pos: at(wri, qHand, 0, GRIP, 0.03), q: qHand };
    out.elbow[s] = elb;

    const leg = pose[s === 'L' ? 'lL' : 'lR'];
    const hip = at(pel, qp, sg * 0.095, 0, 0);
    let kne: Vector3, ank: Vector3;
    const kp = leg.k ? v(leg.k) : new Vector3(sg * 0.12, 0, 1).applyQuaternion(qp);
    if (leg.a) { const r = ik(hip, v(leg.a), THIGH, SHIN, kp); kne = r.mid; ank = r.end; }
    else {
      kne = hip.clone().addScaledVector(v(leg.t ?? [sg * 0.03, -1, 0]).normalize(), THIGH);
      ank = kne.clone().addScaledVector(v(leg.s ?? leg.t ?? [sg * 0.03, -1, 0]).normalize(), SHIN);
    }
    const t = kne.clone().sub(hip).normalize(), h = ank.clone().sub(kne).normalize();
    const back = h.clone().addScaledVector(t, -h.dot(t)), zPole = kp.clone().addScaledVector(t, -kp.dot(t)).normalize();
    const zt = back.length() > 0.02 ? back.normalize().negate().lerp(zPole, Math.max(0, 1 - h.clone().cross(t).length() / 0.35)) : zPole;
    const zs = zt.clone().applyQuaternion(new Quaternion().setFromUnitVectors(t, h));
    const qT = basis(t, zt), restLeg = new Vector3(sg * 0.0227, -0.9996, 0.0182).normalize();
    const swT = new Quaternion().setFromUnitVectors(restLeg.clone().applyQuaternion(qp), t).multiply(qp).multiply(basis(restLeg, Z));
    set('th1' + s, hip, swT.slerp(qT, 0.4)); set('th2' + s, hip, qT); set('shin' + s, kne, basis(h, zs));
    const toe = leg.toe ? v(leg.toe).normalize() : zs.clone().normalize();
    const qFoot = basis(toe, h.clone().negate());
    set('foot' + s, ank, qFoot);
    out.foot[s] = { pos: at(ank, qFoot, 0, 0.05, -0.08), q: qFoot };
    out.shin[s] = { pos: ank.clone(), q: basis(h, zs) }; out.knee[s] = kne;
  }
  return { ...out, bones, chest: { pos: che, q: qc }, pelvis: { pos: pel, q: qp }, head: { pos: neck, q: qh } };
}

/** Pose en la que está modelada la malla (brazos a 45°, piernas rectas). */
export const BIND: ResolvedPose = resolvePose({
  p: [0, 0.94, 0],
  L: { u: [1, -1, 0], f: [1, -1, 0], e: [0, 0, -1], palm: [0, 0, 1], curl: 0 },
  lL: { a: [0.11, 0.08, -0.012], k: [0, 0, 1], toe: [0.02, 0, 1] },
});

type Side = 'L' | 'R';
const arr = (p: Vector3): V3 => [p.x, p.y, p.z];
const same = (a: object, b: object, keys: string[]) => keys.every((k) => ((a as Record<string, unknown>)[k] === undefined) === ((b as Record<string, unknown>)[k] === undefined));
/**
 * Dos poses pueden describir el mismo miembro de formas distintas (punto de apoyo o direcciones). Antes de mezclarlas
 * se expresan igual, sin cambiar la postura de los extremos; si no, el miembro saltaría de golpe.
 */
export function alignPoses(a: ResolvedPose, b: ResolvedPose): [ResolvedPose, ResolvedPose] {
  const out = [{ ...a }, { ...b }] as [ResolvedPose, ResolvedPose], frames = [solve(a), solve(b)];
  const axis = (i: number, bone: string, y: 0 | 1) => new Vector3(0, y, 1 - y).applyQuaternion(frames[i].bones[INDEX.get(bone)!].q);
  const pos = (i: number, bone: string) => frames[i].bones[INDEX.get(bone)!].pos;
  for (const s of ['L', 'R'] as Side[]) {
    if (!same(a[s], b[s], ['h', 'e', 'u', 'f', 'hd', 'palm'])) {
      const byPoint = Boolean(a[s].h && b[s].h);
      out.forEach((p, i) => {
        const arm = p[s], hd = arm.hd ?? arr(axis(i, 'hand' + s, 1)), palm = arr(axis(i, 'hand' + s, 0));
        if (byPoint) { p[s] = { ...arm, hd, palm, e: arm.e ?? [s === 'L' ? 0.3 : -0.3, -0.6, -1] }; return; }
        const inv = frames[i].chest.q.clone().invert(), local = (d: Vector3) => arr(d.applyQuaternion(inv));
        p[s] = {
          curl: arm.curl, shrug: arm.shrug, scap: arm.scap, hd, palm, e: local(axis(i, 'up2' + s, 0).negate()),
          u: local(frames[i].elbow[s].clone().sub(pos(i, 'up2' + s))), f: local(pos(i, 'hand' + s).clone().sub(frames[i].elbow[s])),
        };
      });
    }
    const k = s === 'L' ? 'lL' : 'lR';
    if (!same(a[k], b[k], ['a', 'k', 't', 's', 'toe'])) {
      const byPoint = Boolean(a[k].a && b[k].a);
      out.forEach((p, i) => {
        const toe = arr(axis(i, 'foot' + s, 1)), knee = arr(axis(i, 'th2' + s, 0));
        p[k] = byPoint ? { a: p[k].a, k: p[k].k ?? knee, toe }
          : { t: arr(frames[i].knee[s].clone().sub(pos(i, 'th2' + s))), s: arr(pos(i, 'foot' + s).clone().sub(frames[i].knee[s])), k: knee, toe };
      });
    }
  }
  return out;
}
