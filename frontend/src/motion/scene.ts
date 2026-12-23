/** Dibuja el maniquí y su equipo con Three.js. Se carga sólo al mostrar una demostración. */
import {
  AdditiveBlending, Bone, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, Skeleton, SkinnedMesh, Vector3, WebGLRenderer, type Material,
} from 'three';
import type { Motion, Prop } from './motions';
import { BIND, BONES, solve, type RigFrame, type V3 } from './rig';

const REGIONS = ['', 'pecho', 'deltoide_anterior', 'deltoide_lateral', 'deltoide_posterior', 'biceps', 'triceps', 'antebrazo', 'trapecio', 'romboides',
  'dorsal_ancho', 'erectores', 'abdomen', 'oblicuos', 'gluteos', 'cuadriceps', 'isquiotibiales', 'aductores', 'abductores', 'pantorrillas'];
/** Del catálogo a las zonas pintadas en la malla. */
const ZONES: Record<string, string[]> = {
  pectoral_mayor: ['pecho'], pectoral_superior: ['pecho'], hombro: ['deltoide_anterior', 'deltoide_lateral', 'deltoide_posterior'], braquial: ['biceps'],
  braquiorradial: ['antebrazo'], flexores_antebrazo: ['antebrazo'], extensores_antebrazo: ['antebrazo'], espalda: ['dorsal_ancho', 'romboides', 'trapecio'],
  core: ['abdomen', 'oblicuos'], femorales: ['isquiotibiales'], lumbar: ['erectores'],
};
const zones = (slugs: string[]) => new Set(slugs.flatMap((s) => ZONES[s] ?? [s]).map((s) => REGIONS.indexOf(s)).filter((i) => i > 0));

interface Body { geo: BufferGeometry; region: Uint8Array; cloth: Uint8Array; edges: Uint32Array }
let bodyPromise: Promise<Body> | null = null;
export function loadBody(): Promise<Body> {
  bodyPromise ??= (async () => {
    const res = await fetch('/models/mannequin.bin');
    if (!res.ok) throw new Error('Falta el modelo del maniquí');
    const buf = await res.arrayBuffer(), dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x314d4754) throw new Error('Modelo del maniquí no válido');
    const n = dv.getUint32(4, true), t = dv.getUint32(8, true);
    const q = new Int16Array(buf, 12, n * 3), pos = Float32Array.from(q, (x) => x / 16000);
    let o = 12 + n * 6;
    const take = (k: number) => { const a = new Uint8Array(buf, o, n * k); o += n * k; return a; };
    const si = take(4), sw = take(4), region = take(1), cloth = take(1);
    o += (4 - (o % 4)) % 4;
    const index = new Uint16Array(buf, o, t * 3);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(si), 4));
    geo.setAttribute('skinWeight', new BufferAttribute(sw, 4, true));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3));
    geo.setIndex(new BufferAttribute(index, 1));
    geo.computeVertexNormals();
    const edges = new Uint32Array(t * 6);
    for (let i = 0; i < t; i++) for (let k = 0; k < 3; k++) { edges[i * 6 + k * 2] = index[i * 3 + k]; edges[i * 6 + k * 2 + 1] = index[i * 3 + ((k + 1) % 3)]; }
    return { geo, region, cloth, edges };
  })().catch((e) => { bodyPromise = null; throw e; });
  return bodyPromise;
}

/** Color por vértice, con los bordes del músculo difuminados sobre la piel de grafito. */
function paint(body: Body, primary: string[], secondary: string[]): Float32Array {
  const P = zones(primary), S = zones(secondary), n = body.region.length;
  // Canales: principal, secundario, pantalón y calzado
  const K = 4;
  let glow = new Float32Array(n * K);
  for (let i = 0; i < n; i++) {
    const r = body.region[i];
    if (P.has(r)) glow[i * K] = 1; else if (S.has(r)) glow[i * K + 1] = 1;
    if (body.cloth[i] === 1) glow[i * K + 2] = 1; else if (body.cloth[i]) glow[i * K + 3] = 1;
  }
  for (let pass = 0; pass < 4; pass++) {
    const sum = new Float32Array(n * K), deg = new Float32Array(n);
    for (let e = 0; e < body.edges.length; e += 2) {
      const a = body.edges[e], b = body.edges[e + 1];
      for (let k = 0; k < K; k++) { sum[a * K + k] += glow[b * K + k]; sum[b * K + k] += glow[a * K + k]; }
      deg[a]++; deg[b]++;
    }
    const next = new Float32Array(n * K);
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) next[i * K + k] = 0.4 * glow[i * K + k] + (0.6 * sum[i * K + k]) / Math.max(1, deg[i]);
    glow = next;
  }
  const edge = (x: number, lo: number, hi: number) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  const skin = new Color('#8b939c'), shorts = new Color('#23282e'), shoe = new Color('#2f363d'), lime = new Color('#b6f52e'), dark = new Color('#6f9c2c');
  const out = new Float32Array(n * 3), c = new Color();
  for (let i = 0; i < n; i++) {
    c.copy(skin).lerp(shorts, edge(glow[i * K + 2], 0.35, 0.65)).lerp(shoe, edge(glow[i * K + 3], 0.35, 0.65));
    c.lerp(dark, edge(glow[i * K + 1], 0.1, 0.9) * 0.85).lerp(lime, edge(glow[i * K], 0.1, 0.9) * 0.95);
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  return out;
}

const YUP = new Vector3(0, 1, 0);
const vec = (a: V3) => new Vector3(a[0], a[1], a[2]);

export interface MotionScene {
  setMotion(m: Motion, primary: string[], secondary: string[]): void;
  /** Dibuja el instante `t` (0–1) del ciclo; `yaw` es el giro que añade el dedo. */
  render(t: number, yaw: number): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

export async function createScene(canvas: HTMLCanvasElement): Promise<MotionScene> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  const body = await loadBody().catch((e) => { renderer.dispose(); throw e; });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 30);
  scene.add(new HemisphereLight('#dfe8f2', '#20262c', 1.5));
  const key = new DirectionalLight('#ffffff', 2.4), rim = new DirectionalLight('#cfe8ff', 1.7), fill = new DirectionalLight('#ffffff', 0.5);
  scene.add(key, rim, fill);

  const mats = {
    skin: new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 }),
    metal: new MeshStandardMaterial({ color: '#7d8791', roughness: 0.35, metalness: 0.75 }),
    frame: new MeshStandardMaterial({ color: '#39424b', roughness: 0.6, metalness: 0.35 }),
    pad: new MeshStandardMaterial({ color: '#20262d', roughness: 0.85 }),
    plate: new MeshStandardMaterial({ color: '#2a3037', roughness: 0.5, metalness: 0.3 }),
    band: new MeshStandardMaterial({ color: '#4c8dff', roughness: 0.6 }),
    wall: new MeshStandardMaterial({ color: '#2b323a', roughness: 0.9, transparent: true, opacity: 0.45, depthWrite: false }),
  };
  // Sombra de contacto suave bajo los pies
  const sh = document.createElement('canvas'); sh.width = sh.height = 64;
  const g2 = sh.getContext('2d');
  if (g2) { const g = g2.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, 'rgba(120,150,180,0.20)'); g.addColorStop(1, 'rgba(120,150,180,0)'); g2.fillStyle = g; g2.fillRect(0, 0, 64, 64); }
  const shadowTex = new CanvasTexture(sh), shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const floor = new Mesh(new PlaneGeometry(3.4, 3.4), shadowMat); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.001; scene.add(floor);

  // Huesos sin jerarquía: cada fotograma se coloca directamente en el mundo
  const bones = BONES.map((n) => { const b = new Bone(); b.name = n; return b; });
  const place = (r: RigFrame) => r.bones.forEach((f, i) => { bones[i].position.copy(f.pos); bones[i].quaternion.copy(f.q); });
  const rig = new Group(); rig.add(...bones); scene.add(rig);
  place(solve(BIND)); rig.updateMatrixWorld(true);
  const geo = body.geo.clone();
  const mesh = new SkinnedMesh(geo, mats.skin); mesh.frustumCulled = false;
  scene.add(mesh); mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones, bones.map((b) => new Matrix4().copy(b.matrixWorld).invert())));

  let motion: Motion | null = null, stage = new Group();
  let updaters: Array<(r: RigFrame) => void> = [];
  const owned: BufferGeometry[] = [];
  const add = (parent: Group, g: BufferGeometry, m: Material) => { owned.push(g); const o = new Mesh(g, m); parent.add(o); return o; };
  const between = (o: Mesh, a: Vector3, b: Vector3) => { const d = b.clone().sub(a), l = Math.max(d.length(), 1e-4); o.position.copy(a).addScaledVector(d, 0.5); o.scale.set(1, l, 1); o.quaternion.setFromUnitVectors(YUP, d.divideScalar(l)); };
  const cyl = (r: number, len: number, seg = 20) => new CylinderGeometry(r, r, len, seg);
  const AX = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2), AZ = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);

  function dumbbell() {
    const g = new Group();
    const bar = add(g, cyl(0.014, 0.15), mats.metal); bar.quaternion.copy(AX);
    for (const s of [-1, 1]) { const h = add(g, cyl(0.05, 0.075, 6), mats.plate); h.quaternion.copy(AX); h.position.x = s * 0.1; }
    stage.add(g); return g;
  }
  function addProp(p: Prop) {
    if (p.k === 'box') {
      const o = add(stage, new BoxGeometry(...(p.size as [number, number, number])), p.size[1] > 2 && p.size[0] > 1 ? mats.wall : p.soft ? mats.pad : mats.frame);
      o.position.set(...(p.pos as [number, number, number])); o.rotation.x = ((p.rx ?? 0) * Math.PI) / 180;
    } else if (p.k === 'cyl') {
      const o = add(stage, cyl(p.r, p.len), p.soft ? mats.pad : mats.metal); o.position.set(...(p.pos as [number, number, number]));
      if (p.axis === 'x') o.quaternion.copy(AX); else if (p.axis === 'z') o.quaternion.copy(AZ);
    } else if (p.k === 'bar') {
      const g = new Group(); stage.add(g);
      if (p.ez) {
        const xs = [-p.len / 2, -0.3, -0.18, 0, 0.18, 0.3, p.len / 2], ys = [0, 0, 0.035, 0, 0.035, 0, 0];
        for (let i = 0; i < 6; i++) between(add(g, cyl(0.013, 1, 12), mats.metal), new Vector3(xs[i], ys[i], 0), new Vector3(xs[i + 1], ys[i + 1], 0));
      } else add(g, cyl(0.014, p.len), mats.metal).quaternion.copy(AX);
      if (p.plate) for (const s of [-1, 1]) for (const [k, r] of [[0, p.plate], [1, p.plate * 0.8]] as const) { const o = add(g, cyl(r, 0.035, 32), mats.plate); o.quaternion.copy(AX); o.position.x = s * (p.len / 2 - 0.13 + k * 0.045); }
      updaters.push((r) => {
        const a = r.hand.L.pos, b = r.hand.R.pos;
        if (p.at) { g.position.copy(vec(p.at(r))); g.quaternion.identity(); return; }
        g.position.copy(a).add(b).multiplyScalar(0.5); g.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), a.clone().sub(b).normalize());
      });
    } else if (p.k === 'dumbbell') {
      const g = dumbbell();
      if (p.hand === 'both') { g.rotation.set(0, 0, 0); updaters.push((r) => { g.position.copy(r.hand.L.pos).add(r.hand.R.pos).multiplyScalar(0.5); g.quaternion.copy(r.hand.L.q).multiply(AX); }); }
      else { const h = p.hand; updaters.push((r) => { g.position.copy(r.hand[h].pos); g.quaternion.copy(r.hand[h].q); }); }
    } else if (p.k === 'cable') {
      const line = add(stage, cyl(0.005, 1, 6), mats.metal), from = vec(p.from);
      const wheel = add(stage, cyl(0.045, 0.03), mats.metal); wheel.position.copy(from); wheel.quaternion.copy(AX);
      const ropes = p.rope ? [add(stage, cyl(0.011, 1, 8), mats.pad), add(stage, cyl(0.011, 1, 8), mats.pad)] : [];
      updaters.push((r) => {
        const a = r.hand.L.pos, b = r.hand.R.pos;
        const end = p.to === 'mid' ? a.clone().add(b).multiplyScalar(0.5) : r.hand[p.to].pos.clone();
        if (p.rope) { end.addScaledVector(from.clone().sub(end).normalize(), 0.13); between(ropes[0], end, a); between(ropes[1], end, b); }
        between(line, from, end);
      });
    } else if (p.k === 'band') {
      const seg = (p.from ? [0, 1] : [0]).map(() => add(stage, cyl(0.009, 1, 8), mats.band));
      updaters.push((r) => { if (p.from) { const f = vec(p.from); between(seg[0], f, r.hand.L.pos); between(seg[1], f.clone().setX(-f.x), r.hand.R.pos); } else between(seg[0], r.hand.L.pos, r.hand.R.pos); });
    } else {
      const o = add(stage, p.shape === 'box' ? new BoxGeometry(...(p.size as [number, number, number])) : cyl(p.size[0], p.size[1]), p.soft ? mats.pad : p.shape === 'box' ? mats.frame : mats.metal);
      if (p.shape === 'cyl' && p.size[2]) o.quaternion.copy(AX);
      if (p.rx) o.rotation.x = (p.rx * Math.PI) / 180;
      const stick = p.shape === 'cyl' && p.size[1] > 1;
      updaters.push((r) => { o.position.copy(vec(p.at(r))); if (stick) o.quaternion.copy(r.chest.q); });
    }
  }
  const clear = () => { scene.remove(stage); owned.splice(0).forEach((g) => g.dispose()); updaters = []; stage = new Group(); scene.add(stage); };

  let aspect = 1;
  /** Encuadre que contiene al maniquí y lo que sujeta durante todo el ciclo, visto desde su ángulo inicial. */
  let fit = { look: new Vector3(0, 0.98, 0), w: 1, h: 2 };
  const direction = (yaw: number, pitch: number) => new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  function measure(m: Motion) {
    const back = direction((m.cam.yaw * Math.PI) / 180, ((m.cam.pitch ?? 8) * Math.PI) / 180);
    const right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
    const bar = m.props.find((p) => p.k === 'bar'), lo = [9, 9, 9], hi = [-9, -9, -9];
    const see = (p: Vector3, r: number) => [right, up, back].forEach((a, i) => { const d = p.dot(a); lo[i] = Math.min(lo[i], d - r); hi[i] = Math.max(hi[i], d + r); });
    for (let i = 0; i < 12; i++) {
      const f = solve(m.pose(i / 12));
      see(new Vector3(0, 0.17, 0).applyQuaternion(f.head.q).add(f.head.pos), 0.11); see(f.pelvis.pos, 0.13);
      for (const s of ['L', 'R'] as const) { see(f.hand[s].pos, m.props.some((p) => p.k === 'dumbbell') ? 0.13 : 0.08); see(f.elbow[s], 0.05); see(f.knee[s], 0.06); see(f.foot[s].pos, 0.12); }
      if (bar?.k === 'bar') { const c = bar.at ? vec(bar.at(f)) : f.hand.L.pos.clone().add(f.hand.R.pos).multiplyScalar(0.5); for (const x of [-1, 1]) see(c.clone().setX(c.x + (x * bar.len) / 2), bar.plate ?? 0.02); }
    }
    const mid = (i: number) => (lo[i] + hi[i]) / 2;
    fit = { look: right.clone().multiplyScalar(mid(0)).addScaledVector(up, mid(1)).addScaledVector(back, mid(2)), w: hi[0] - lo[0], h: hi[1] - lo[1] };
  }
  return {
    setMotion(m, primary, secondary) {
      motion = m; clear(); m.props.forEach(addProp); measure(m);
      (geo.getAttribute('color') as BufferAttribute).copyArray(paint(body, primary, secondary)).needsUpdate = true;
    },
    render(t, yaw) {
      if (!motion) return;
      const frame = solve(motion.pose(t));
      place(frame); updaters.forEach((u) => u(frame));
      const c = motion.cam, look = c.close ? vec(c.look ?? [0, 0.98, 0]) : fit.look, a = ((c.yaw + yaw) * Math.PI) / 180, e = ((c.pitch ?? 8) * Math.PI) / 180;
      const half = Math.tan((camera.fov * Math.PI) / 360);
      const d = c.close ? (c.dist ?? 2.5) * 1.22 * Math.max(1, 0.86 / aspect) : Math.max(1.9, 0.35 + (1.1 * Math.max(fit.h, fit.w / aspect)) / (2 * half));
      camera.position.copy(direction(a, e)).multiplyScalar(d).add(look);
      camera.lookAt(look);
      const side = (deg: number, y: number) => new Vector3(Math.sin(a + deg * 0.01745) * 3, y, Math.cos(a + deg * 0.01745) * 3).add(look);
      key.position.copy(side(-38, 3)); rim.position.copy(side(150, 2.4)); fill.position.copy(side(60, 0.6));
      for (const l of [key, rim, fill]) { l.target.position.copy(look); l.target.updateMatrixWorld(); }
      renderer.render(scene, camera);
    },
    resize(w, h) { aspect = w / Math.max(1, h); renderer.setSize(w, h, false); camera.aspect = aspect; camera.updateProjectionMatrix(); },
    dispose() { clear(); geo.dispose(); floor.geometry.dispose(); shadowTex.dispose(); shadowMat.dispose(); Object.values(mats).forEach((m) => m.dispose()); mesh.skeleton.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
  };
}
