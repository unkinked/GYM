"""Genera public/models/mannequin.bin: maniquí atlético propio, hecho sólo con fórmulas (sin modelos ni fotos de terceros).

Uso:  python mannequin/build_mannequin.py [vista.png]      (necesita numpy; Pillow sólo para la vista)
Ejes en metros: +y arriba, +z al frente, +x izquierda del maniquí. Los huesos y medidas deben coincidir con src/motion/rig.ts.
"""
import struct, sys
from pathlib import Path
import numpy as np

H = 0.012  # tamaño de celda
S2 = np.sqrt(0.5)
SHO, HIP = np.array([.185, 1.46, -.01]), np.array([.095, .94, 0.])
AD = np.array([S2, -S2, 0.]); AO = np.array([S2, S2, 0.]); F = np.array([0, 0, 1.])
ELB = SHO + .29 * AD; WRI = ELB + .26 * AD
KNE = np.array([.105, .50, .008]); ANK = np.array([.110, .08, -.012])
REG = ['none', 'pecho', 'deltoide_anterior', 'deltoide_lateral', 'deltoide_posterior', 'biceps', 'triceps', 'antebrazo',
       'trapecio', 'romboides', 'dorsal_ancho', 'erectores', 'abdomen', 'oblicuos', 'gluteos', 'cuadriceps',
       'isquiotibiales', 'aductores', 'abductores', 'pantorrillas']
BONES = ['pelvis', 'lumbar', 'chest', 'head'] + [b + s for s in 'LR' for b in
         ('clav', 'up1', 'up2', 'fo1', 'fo2', 'hand', 'fing', 'th1', 'th2', 'shin', 'foot')]
prims = []  # (tipo, datos, suavizado, región)

def cone(a, b, ra, rb, k=.02, reg=None): prims.append(('c', (np.array(a, float), np.array(b, float), ra, rb), k, reg))
def ell(c, r, k=.02, reg=None, ax=None):
    prims.append(('e', (np.array(c, float), np.array(r, float), np.eye(3) if ax is None else np.array(ax, float)), k, reg))
def frame(y, z=F):
    y = np.array(y, float); y /= np.linalg.norm(y); z = np.array(z, float) - y * np.dot(z, y); z /= np.linalg.norm(z)
    return np.array([np.cross(y, z), y, z])

def arm(s, out, front): return SHO + AD * s + AO * out + F * front
def fore(s, out, front): return ELB + AD * s + AO * out + F * front
def lerp(a, b, t): return a + (b - a) * t

# ---- tronco
ell([0, .975, -.005], [.150, .100, .098], .03)
ell([0, 1.10, 0], [.128, .13, .088], .04)
ell([0, 1.29, -.008], [.150, .185, .100], .04)
cone([-.15, 1.440, -.015], [.15, 1.440, -.015], .055, .055, .045)
for y, w in ((1.005, .030), (1.065, .031), (1.125, .032), (1.185, .032)): ell([.031, y, .083], [w, .031, .020], .008, 'abdomen')
ell([.112, 1.08, .030], [.030, .095, .055], .03, 'oblicuos', frame([.12, 1, .05]))
ell([.080, 1.350, .058], [.088, .068, .034], .026, 'pecho', frame([-.30, 1, -.22]))
ell([.050, 1.315, .064], [.052, .036, .024], .028, 'pecho')
ell([.098, 1.400, .044], [.090, .042, .034], .03, 'pecho', frame([-.45, 1, -.3]))
ell([.108, 1.265, -.052], [.060, .150, .046], .03, 'dorsal_ancho', frame([.32, 1, -.05]))
ell([.140, 1.345, -.042], [.042, .080, .045], .03, 'dorsal_ancho')
ell([.050, 1.350, -.088], [.044, .070, .022], .02, 'romboides')
ell([.032, 1.110, -.074], [.028, .130, .026], .02, 'erectores')
cone([.025, 1.555, -.020], [.150, 1.472, -.024], .040, .030, .03, 'trapecio')
ell([.028, 1.450, -.085], [.040, .080, .026], .02, 'trapecio')
# ---- cuello y cabeza
cone([0, 1.48, -.012], [0, 1.60, .002], .062, .056, .035)
ell([0, 1.690, -.006], [.079, .090, .097], .02)
ell([0, 1.648, .024], [.060, .062, .064], .03)
ell([0, 1.606, .054], [.034, .022, .026], .03)
ell([0, 1.665, .092], [.011, .022, .014], .014)
ell([0, 1.697, .074], [.052, .011, .016], .014)
ell([.077, 1.665, -.004], [.008, .026, .017], .008)
# ---- hombro y brazo
ell(arm(.030, .020, .034), [.044, .084, .040], .034, 'deltoide_anterior', frame(AD))
ell(arm(.035, .040, .0), [.038, .090, .044], .034, 'deltoide_lateral', frame(AD))
ell(arm(.030, .016, -.036), [.044, .082, .038], .034, 'deltoide_posterior', frame(AD))
cone(arm(.02, 0, 0), arm(.27, 0, 0), .050, .040, .025)
ell(arm(.165, 0, .025), [.037, .090, .034], .018, 'biceps', frame(AD))
ell(arm(.150, .012, -.026), [.038, .098, .034], .018, 'triceps', frame(AD))
ell(arm(.150, -.018, -.020), [.030, .088, .032], .018, 'triceps', frame(AD))
cone(fore(-.01, 0, 0), fore(.245, 0, .002), .041, .027, .02, 'antebrazo')
ell(fore(.065, .016, .012), [.031, .084, .032], .018, 'antebrazo', frame(AD))
ell(fore(.070, -.012, -.004), [.030, .080, .032], .018, 'antebrazo', frame(AD))
# ---- mano: palma, cuatro dedos y pulgar (palma hacia +z)
hx = frame(AD)
def hand(x, y, z): return WRI + hx[0] * x + AD * y + F * z
ell(hand(0, .045, 0), [.038, .050, .017], .012, None, hx)
for i, (x, l) in enumerate(((-.028, .066), (-.0095, .075), (.0095, .071), (.028, .055))):
    cone(hand(x, .080, .001), hand(x * 1.05, .080 + l, .004), .0105, .0085, .004)
cone(hand(-.028, .022, .006), hand(-.056, .062, .018), .0135, .011, .010)
cone(hand(-.056, .062, .018), hand(-.058, .092, .022), .011, .009, .004)
# ---- cadera y pierna
ell([.074, .945, -.070], [.074, .086, .062], .025, 'gluteos')
ell([.142, .955, -.010], [.034, .070, .055], .03, 'abductores')
cone(HIP + [0.004, -.02, 0], KNE + [0, .03, 0], .086, .053, .03)
ell([.098, .735, .038], [.054, .170, .050], .026, 'cuadriceps')
ell([.140, .715, .018], [.040, .160, .052], .026, 'cuadriceps')
ell([.078, .600, .030], [.030, .062, .034], .018, 'cuadriceps')
ell([.088, .700, -.040], [.043, .165, .046], .026, 'isquiotibiales')
ell([.125, .690, -.036], [.040, .155, .046], .026, 'isquiotibiales')
ell([.055, .800, -.002], [.038, .120, .050], .025, 'aductores')
ell(KNE + [0, .004, .030], [.034, .040, .024], .02)
cone(KNE, ANK + [0, .02, 0], .046, .030, .02)
ell([.090, .385, -.030], [.036, .100, .042], .018, 'pantorrillas')
ell([.128, .395, -.026], [.034, .094, .040], .018, 'pantorrillas')
ell([.112, .360, .014], [.026, .110, .024], .02)
# ---- zapatilla
cone(ANK + [0, -.008, -.004], ANK + [0, .035, 0], .038, .036, .015)
ell([.111, .040, -.026], [.038, .038, .046], .02)
cone([.112, .038, -.01], [.120, .030, .135], .036, .030, .02)
ell([.121, .028, .140], [.043, .028, .052], .02)

def sdf(P):
    q = P.copy(); q[:, 0] = np.abs(q[:, 0])
    d = np.full(len(q), 1.); best = np.full(len(q), 1.); reg = np.zeros(len(q), np.uint8)
    for t, a, k, r in prims:
        if t == 'c':
            A, B, ra, rb = a; ba = B - A; h = np.clip((q - A) @ ba / (ba @ ba), 0, 1)
            v = np.linalg.norm(q - A - h[:, None] * ba, axis=1) - (ra + (rb - ra) * h)
        else:
            c, rr, ax = a; l = (q - c) @ ax.T; k0 = np.linalg.norm(l / rr, axis=1); k1 = np.linalg.norm(l / rr ** 2, axis=1)
            v = np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -rr.min())
        h = np.clip(.5 + .5 * (d - v) / k, 0, 1); d = d + (v - d) * h - k * h * (1 - h)
        if r:
            m = v < best; best[m] = v[m]; reg[m] = REG.index(r)
    reg[best > .012] = 0
    d = np.maximum(d, .003 - P[:, 1])  # suela plana
    return d, reg

def surface_nets():
    lo = np.array([-.86, -.03, -.20]); n = np.ceil((np.array([.86, 1.83, .25]) - lo) / H).astype(int) + 1
    g = np.stack(np.meshgrid(*[np.arange(k) for k in n], indexing='ij'), -1).reshape(-1, 3)
    val = np.concatenate([sdf(lo + c * H)[0] for c in np.array_split(g, 24)]).reshape(n)
    ins = val < 0
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    cells = tuple(m - 1 for m in n); cnt = np.zeros(cells, int); acc = np.zeros(cells + (3,)); num = np.zeros(cells)
    at = lambda A, c: A[c[0]:n[0] - 1 + c[0], c[1]:n[1] - 1 + c[1], c[2]:n[2] - 1 + c[2]]
    for a in corners:
        cnt += at(ins, a)
        for x in range(3):
            if a[x]: continue
            b = list(a); b[x] = 1; va, vb = at(val, a), at(val, b); cr = (va < 0) != (vb < 0)
            t = np.where(cr, va / np.where(cr, va - vb, 1), 0)
            for y in range(3): acc[..., y] += cr * (a[y] + (t if y == x else 0))
            num += cr
    act = (cnt > 0) & (cnt < 8); idx = np.full(cells, -1); idx[act] = np.arange(act.sum())
    V = lo + (np.argwhere(act) + acc[act] / num[act][:, None]) * H
    T = []
    for x in range(3):
        y, z = (x + 1) % 3, (x + 2) % 3
        s0 = [slice(None)] * 3; s1 = [slice(None)] * 3; s0[x] = slice(0, -1); s1[x] = slice(1, None)
        for flip, e in ((0, ins[tuple(s0)] & ~ins[tuple(s1)]), (1, ~ins[tuple(s0)] & ins[tuple(s1)])):
            p = np.argwhere(e); p = p[(p[:, y] > 0) & (p[:, z] > 0) & (p[:, y] < n[y] - 1) & (p[:, z] < n[z] - 1)]
            def c(dy, dz): o = p.copy(); o[:, y] -= dy; o[:, z] -= dz; return idx[o[:, 0], o[:, 1], o[:, 2]]
            q = [c(1, 1), c(0, 1), c(0, 0), c(1, 0)]
            if flip: q = q[::-1]
            T += [np.stack([q[0], q[1], q[2]], 1), np.stack([q[0], q[2], q[3]], 1)]
    return V, np.concatenate(T)

ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def weights(V, T):
    W = np.zeros((len(V), len(BONES))); B = {b: i for i, b in enumerate(BONES)}
    ax = np.abs(V[:, 0]); y = V[:, 1]; side = V[:, 0] >= 0; q = V.copy(); q[:, 0] = ax
    t = (q - SHO) @ AD; r = np.linalg.norm(q - SHO - t[:, None] * AD, axis=1)
    armw = ss(-.045, .055, t) * (1 - ss(.085, .13, r)); low = -((q - SHO) @ AO); armw *= 1 - ss(.05, .10, low) * (t < .14)
    armw = np.where((t > .12) & (r < .13), 1, armw); armw[y < .7] = 0
    legw = 1 - ss(.865, .965, y); legw *= ss(-.005, .03, ax) * .5 + .5 * (y < .86) + .5 * (y >= .86) * ss(-.005, .03, ax)
    legw = np.clip(legw, 0, 1); legw[armw > .5] = 0
    body = np.clip(1 - armw - legw, 0, 1)
    lum = ss(1.0, 1.09, y) * (1 - ss(1.14, 1.25, y)); che = ss(1.14, 1.25, y); hd = ss(1.545, 1.60, y); pel = 1 - ss(1.0, 1.09, y)
    clav = che * (1 - hd) * ss(.06, .15, ax) * ss(1.27, 1.42, y)
    W[:, B['pelvis']] = body * pel; W[:, B['lumbar']] = body * lum; W[:, B['head']] = body * hd
    W[:, B['chest']] = body * (che * (1 - hd) - clav)
    chain = [('up1', None), ('up2', (.06, .17)), ('fo1', (.255, .325)), ('fo2', (.37, .49)), ('hand', (.535, .57)), ('fing', (.622, .642))]
    legs = [('th1', None), ('th2', (.78, .90)), ('shin', (.455, .545)), ('foot', (.075, .125))]
    for s, m in (('L', side), ('R', ~side)):
        W[m, B['clav' + s]] = (body * clav)[m]
        cum = armw.copy()
        for i, (b, _) in enumerate(chain):
            nxt = ss(*chain[i + 1][1], t) if i + 1 < len(chain) else 0
            W[m, B[b + s]] = (cum * (1 - nxt))[m]; cum = cum * nxt
        cum = legw.copy()
        for i, (b, _) in enumerate(legs):
            nxt = 1 - ss(*legs[i + 1][1], y) if i + 1 < len(legs) else 0
            W[m, B[b + s]] = (cum * (1 - nxt))[m]; cum = cum * nxt
    e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0)
    deg = np.bincount(e.ravel(), minlength=len(V))[:, None]
    fix = (t > .60)[:, None] & (armw > .5)[:, None]  # los dedos no se mezclan entre sí
    for _ in range(4):
        A = np.zeros_like(W); np.add.at(A, e[:, 0], W[e[:, 1]]); np.add.at(A, e[:, 1], W[e[:, 0]])
        W = np.where(fix, W, .5 * W + .5 * A / deg)
    o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w /= w.sum(1, keepdims=True)
    w8 = np.round(w * 255).astype(int); w8[:, 0] += 255 - w8.sum(1)
    return o.astype(np.uint8), w8.astype(np.uint8)

V, T = surface_nets()
for _ in range(2):  # proyecta sobre la superficie exacta
    d = sdf(V)[0]; g = np.stack([sdf(V + np.eye(3)[i] * 1e-3)[0] - sdf(V - np.eye(3)[i] * 1e-3)[0] for i in range(3)], 1)
    g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9); V = V - g * np.clip(d, -H, H)[:, None]
reg = sdf(V)[1]
# zonas de color sin músculo: 100 pantalón, 101 zapatilla, 102 suela
region = reg.copy(); cloth = np.zeros(len(V), np.uint8)
arm_far = np.abs(V[:, 0]) > .24
cloth[(V[:, 1] > .745) & (V[:, 1] < 1.015) & ~arm_far] = 1; cloth[V[:, 1] < .115] = 2; cloth[V[:, 1] < .022] = 3
si, sw = weights(V, T)
out = Path(__file__).resolve().parent.parent / 'public/models/mannequin.bin'
pos = np.round(V * 16000).astype('<i2'); assert np.abs(V * 16000).max() < 32767 and len(V) < 65536
blob = struct.pack('<4sII', b'TGM1', len(V), len(T)) + pos.tobytes() + si.tobytes() + sw.tobytes() + region.tobytes() + cloth.tobytes()
blob += b'\0' * (-len(blob) % 4) + T.astype('<u2').tobytes()
out.write_bytes(blob); print(len(V), 'vértices', len(T), 'triángulos', len(blob) // 1024, 'KB')
if len(sys.argv) > 1:
    from PIL import Image, ImageDraw
    N = g; pal = np.random.default_rng(3).uniform(.35, 1, (32, 3)); pal[0] = .55
    im = Image.new('RGB', (1500, 900), (13, 16, 20)); dr = ImageDraw.Draw(im)
    for k, a in enumerate((0, .75, np.pi)):
        R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]); v = V @ R.T; nn = N @ R.T
        c = T[np.argsort(v[T][:, :, 2].mean(1))]
        for tri in c:
            n_ = nn[tri].mean(0)
            if n_[2] < -.1: continue
            s = max(.12, n_ @ np.array([.4, .6, .7])); col = pal[reg[tri[0]]] * (.5 if cloth[tri[0]] else 1) * s * 230
            dr.polygon([(250 + 500 * k + v[i, 0] * 470 * .8, 860 - v[i, 1] * 460) for i in tri], fill=tuple(int(min(255, x)) for x in col))
    im.save(sys.argv[1])
