/**
 * Importación de paquetes del avatar 3D de TRUE Gym (producidos por Antigravity), formato en shared/AVATAR_MEDIA_CONTRACT.md.
 *
 * - Valida el manifiesto `avatar-package.json` (zod), tipos, formatos, rutas (sin path traversal) y ejercicios del catálogo.
 * - Comprueba cada archivo: existe, SHA-256 declarado, firma del formato (GLB «glTF», MP4 «ftyp», WebM EBML, WebP «RIFF…WEBP»).
 * - Copia a backend/data/media/<tipo>/… sólo si el contenido cambió (mismo SHA-256 ⇒ no se copia ni se versiona).
 * - MP4 con `moov` al final (Blender): se reordena a «faststart» al copiarlo, sin recodificar.
 * - GLB: las pistas de una animación sólo pueden animar nodos de su esqueleto; avisa si usa Draco/meshopt
 *   (la app necesita el decodificador) o si una animación incluye mallas.
 * - Registra recursos, enlaces y dependencias SIN PUBLICAR: la app no los ve hasta aprobarlos en el panel.
 * - Nunca borra archivos.
 */
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { type DB, transaction } from '../db/database.js';
import { EXERCISES, MUSCLES, exerciseId } from '../seed/catalog.js';
import { MOBILITY_MOVEMENTS } from '../../../shared/data/mobility-movements.js';
import { faststartMp4 } from './mp4-faststart.js';
import { ASSET_TYPES, FORMAT_MIME, TYPE_DIR, TYPE_FORMATS, mediaAssetId, safeMediaPath, scanMedia, sha256File, upsertAsset, upsertLicense, type AssetType } from './media.js';

export const OWN_LICENSE = { code: 'TRUEGYM-OWN', name: 'Obra propia de TRUE Gym (avatar 3D, uso interno de la app)', url: null, attributionRequired: false, shareAlike: false };

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
const assetSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9/_.-]{1,119}$/),
  type: z.enum(ASSET_TYPES),
  kind: z.enum(['exercise', 'warmup', 'cooldown', 'shared']),
  file: z.string().min(3).max(240),
  format: z.string().max(10),
  title: z.string().min(1).max(160),
  description: z.string().max(1000).nullable().optional(),
  exercise: slug.nullable().optional(),
  movement: slug.nullable().optional(),
  alsoShows: z.array(z.object({ exercise: slug.optional(), movement: slug.optional(), notes: z.string().max(200).optional() })).max(20).optional(),
  variant: z.string().max(60).nullable().optional(),
  angle: z.enum(['front', 'side', 'back', 'three_quarter', 'top', 'orbit']).nullable().optional(),
  quality: z.enum(['sd', 'hd', 'lod0', 'lod1', 'lod2']).default('sd'),
  codec: z.string().max(40).nullable().optional(),
  durationSeconds: z.number().positive().max(600).nullable().optional(),
  frameRate: z.number().positive().max(240).nullable().optional(),
  repetitions: z.number().int().min(0).max(50).nullable().optional(),
  loopable: z.boolean().nullable().optional(),
  width: z.number().int().positive().max(8192).nullable().optional(),
  height: z.number().int().positive().max(8192).nullable().optional(),
  hasAudio: z.boolean().nullable().optional(),
  /** Ids de músculo del catálogo del backend (p. ej. pecho, deltoide_anterior, triceps). */
  muscles: z.object({ primary: z.array(z.string().regex(/^[a-z0-9_]+$/)).max(30), secondary: z.array(z.string().regex(/^[a-z0-9_]+$/)).max(30) }).nullable().optional(),
  equipment: z.array(slug).max(20).nullable().optional(),
  materials: z.record(z.string(), z.string().max(40)).nullable().optional(),
  extra: z.record(z.string(), z.unknown()).nullable().optional(),
  thumbnail: z.string().max(240).nullable().optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  license: z.string().max(40).default(OWN_LICENSE.code),
  author: z.string().max(120).default('Antigravity (TRUE Gym)'),
  sourceUrl: z.string().max(500).nullable().optional(),
  attribution: z.string().max(500).nullable().optional(),
  dependencies: z.array(z.object({ key: z.string(), role: z.enum(['avatar', 'skeleton', 'equipment', 'texture', 'material', 'rendered_from']), required: z.boolean().optional() })).max(40).optional(),
});
export const packageSchema = z.object({
  format: z.literal('truegym-avatar-package'),
  version: z.literal(1),
  packageId: z.string().min(1).max(80),
  producer: z.string().max(80).default('Antigravity'),
  createdAt: z.string().optional(),
  licenses: z.array(z.object({ code: z.string().max(40), name: z.string().max(160), url: z.string().max(300).nullable(), attributionRequired: z.boolean(), shareAlike: z.boolean() })).optional(),
  assets: z.array(assetSchema).min(1).max(2000),
});
export type AvatarPackage = z.infer<typeof packageSchema>;

function magicOk(abs: string, format: string): boolean {
  const fd = openSync(abs, 'r');
  const buf = Buffer.alloc(16);
  try { readSync(fd, buf, 0, 16, 0); } finally { closeSync(fd); }
  switch (format) {
    case 'glb': return buf.toString('ascii', 0, 4) === 'glTF';
    case 'mp4': return buf.toString('ascii', 4, 8) === 'ftyp';
    case 'webm': return buf.readUInt32BE(0) === 0x1a45dfa3;
    case 'webp': return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
    case 'png': return buf.readUInt32BE(0) === 0x89504e47;
    case 'jpg': case 'jpeg': return buf[0] === 0xff && buf[1] === 0xd8;
    case 'gltf': case 'json': try { JSON.parse(readFileSync(abs, 'utf8')); return true; } catch { return false; }
    case 'ktx2': return buf.toString('ascii', 1, 7) === 'KTX 20';
    default: return false;
  }
}

export interface ImportResult { packageId: string; assets: number; copied: number; unchanged: number; errors: string[]; warnings: string[]; registered: string[] }

export async function importAvatarPackage(db: DB, mediaDir: string, packageDir: string, opts: { dryRun?: boolean } = {}): Promise<ImportResult> {
  const manifestPath = join(resolve(packageDir), 'avatar-package.json');
  if (!existsSync(manifestPath)) throw new Error('Falta avatar-package.json en el paquete');
  const parsed = packageSchema.safeParse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  if (!parsed.success) return { packageId: '?', assets: 0, copied: 0, unchanged: 0, registered: [], warnings: [], errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  const pkg = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  const slugs = new Set(EXERCISES.map((e) => e.slug));
  const muscleSlugs = new Set(MUSCLES.map(([s]) => s));
  const movements = new Set((MOBILITY_MOVEMENTS as Array<{ slug: string }>).map((m) => m.slug));
  const keys = new Set(pkg.assets.map((a) => a.key));
  const licenseCodes = new Set([OWN_LICENSE.code, ...(pkg.licenses ?? []).map((l) => l.code)]);
  const files: Array<{ a: (typeof pkg.assets)[number]; src: string; dst: string; thumbSrc: string | null; thumbDst: string | null; hash: string; content: Buffer | null; outHash: string }> = [];
  const glbInfo = new Map<string, GlbInfo>();

  for (const a of pkg.assets) {
    const where = `[${a.key}]`;
    const fmt = a.format.toLowerCase();
    if (!TYPE_FORMATS[a.type as AssetType].includes(fmt)) { errors.push(`${where} formato ${fmt} no admitido para ${a.type} (${TYPE_FORMATS[a.type as AssetType].join(', ')})`); continue; }
    if (!a.file.startsWith(`${TYPE_DIR[a.type as AssetType]}/`)) { errors.push(`${where} la ruta debe empezar por ${TYPE_DIR[a.type as AssetType]}/`); continue; }
    if (!a.file.toLowerCase().endsWith(`.${fmt}`)) { errors.push(`${where} la extensión no coincide con format`); continue; }
    if (a.exercise && !slugs.has(a.exercise)) errors.push(`${where} ejercicio desconocido en el catálogo: ${a.exercise}`);
    if (a.movement && !movements.has(a.movement)) errors.push(`${where} movimiento desconocido: ${a.movement}`);
    for (const m of [...(a.muscles?.primary ?? []), ...(a.muscles?.secondary ?? [])]) if (!muscleSlugs.has(m)) errors.push(`${where} músculo desconocido en el catálogo: ${m}`);
    for (const x of a.alsoShows ?? []) if ((x.exercise && !slugs.has(x.exercise)) || (x.movement && !movements.has(x.movement))) errors.push(`${where} alsoShows con id desconocido`);
    if (a.kind === 'exercise' && !a.exercise) errors.push(`${where} kind=exercise exige "exercise"`);
    if ((a.kind === 'warmup' || a.kind === 'cooldown') && !a.movement) errors.push(`${where} kind=${a.kind} exige "movement"`);
    if (a.kind === 'shared' && (a.type === 'rendered_video' || a.type === 'animation')) errors.push(`${where} una animación o un vídeo pertenecen a un ejercicio o movimiento, no a "shared"`);
    if (!licenseCodes.has(a.license)) errors.push(`${where} licencia ${a.license} no declarada en "licenses"`);
    for (const d of a.dependencies ?? []) {
      if (!keys.has(d.key) && !existsDb(db, d.key)) errors.push(`${where} dependencia desconocida: ${d.key}`);
      if (d.key === a.key) errors.push(`${where} depende de sí mismo`);
    }
    if (a.type === 'animation' && !(a.dependencies ?? []).some((d) => d.role === 'skeleton')) warnings.push(`${where} animación sin dependencia "skeleton"`);
    if (a.type === 'rendered_video' && fmt === 'mp4' && a.codec && !/^avc1|^h\.?264/i.test(a.codec)) warnings.push(`${where} MP4 con códec ${a.codec}: Android garantiza H.264 (avc1)`);
    let src: string, dst: string;
    try { src = safeMediaPath(packageDir, a.file); dst = safeMediaPath(mediaDir, a.file); } catch { errors.push(`${where} ruta inválida`); continue; }
    if (!existsSync(src)) { errors.push(`${where} no existe ${a.file} en el paquete`); continue; }
    if (!magicOk(src, fmt)) { errors.push(`${where} el contenido no es un ${fmt} válido`); continue; }
    const hash = await sha256File(src);
    if (a.sha256 && a.sha256 !== hash) { errors.push(`${where} SHA-256 distinto del declarado`); continue; }
    let thumbSrc: string | null = null, thumbDst: string | null = null;
    if (a.thumbnail) {
      if (!a.thumbnail.startsWith('thumbnails/')) errors.push(`${where} la miniatura debe estar en thumbnails/`);
      else {
        try { thumbSrc = safeMediaPath(packageDir, a.thumbnail); thumbDst = safeMediaPath(mediaDir, a.thumbnail); } catch { errors.push(`${where} ruta de miniatura inválida`); }
        if (thumbSrc && !existsSync(thumbSrc)) { errors.push(`${where} falta la miniatura ${a.thumbnail}`); thumbSrc = null; }
      }
    }
    // Preparación del contenido que se guardará en el PC
    let content: Buffer | null = null;
    let outHash = hash;
    if (fmt === 'mp4') {
      try {
        const fs = faststartMp4(readFileSync(src));
        if (fs.status === 'fixed') { content = fs.buffer; outHash = createHash('sha256').update(content).digest('hex'); warnings.push(`${where} MP4 sin faststart: se reordenó (moov delante) al importarlo; los fotogramas no cambian`); }
        else if (fs.status === 'unsupported') warnings.push(`${where} MP4 sin faststart que no se pudo reordenar (${fs.reason}): la app tardará más en empezar a reproducirlo`);
      } catch (e) { warnings.push(`${where} no se pudo analizar la estructura del MP4: ${(e as Error).message}`); }
    }
    if (fmt === 'glb') {
      try {
        const info = readGlb(src);
        glbInfo.set(a.key, info);
        const comp = info.extensionsUsed.filter((x) => x === 'KHR_draco_mesh_compression' || x === 'EXT_meshopt_compression');
        if (comp.length && !(a.extra && 'compression' in a.extra)) warnings.push(`${where} usa ${comp.join(', ')}: declara extra.compression y empaqueta el decodificador en la app (sin CDN)`);
        if (a.type === 'animation' && info.meshes > 0) warnings.push(`${where} la animación incluye ${info.meshes} malla(s): el contrato pide sólo la animación esquelética`);
        if (a.type === 'animation' && info.animations === 0) errors.push(`${where} el GLB de animación no contiene ninguna animación`);
        if ((a.type === 'avatar' || a.type === 'skeleton') && info.skins === 0) errors.push(`${where} el GLB no tiene skin/esqueleto`);
      } catch (e) { errors.push(`${where} GLB ilegible: ${(e as Error).message}`); }
    }
    files.push({ a, src, dst, thumbSrc, thumbDst, hash, content, outHash });
  }
  // Las pistas de cada animación deben apuntar a nodos de su esqueleto (o del avatar que lo usa)
  for (const f of files) {
    if (f.a.type !== 'animation') continue;
    const anim = glbInfo.get(f.a.key);
    const skelKey = (f.a.dependencies ?? []).find((d) => d.role === 'skeleton')?.key;
    const skel = skelKey ? glbInfo.get(skelKey) : undefined;
    if (!anim || !skel) continue; // esqueleto ya importado antes: no se revalida
    const missing = [...anim.animatedNodes].filter((n) => !skel.nodeNames.has(n));
    if (missing.length) errors.push(`[${f.a.key}] anima nodos que no existen en ${skelKey}: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`);
  }
  // Ciclos de dependencias
  const depMap = new Map(pkg.assets.map((a) => [a.key, (a.dependencies ?? []).map((d) => d.key)]));
  const visiting = new Set<string>(), done = new Set<string>();
  const cyc = (k: string): boolean => { if (done.has(k)) return false; if (visiting.has(k)) return true; visiting.add(k); const r = (depMap.get(k) ?? []).some(cyc); visiting.delete(k); done.add(k); return r; };
  for (const k of depMap.keys()) if (cyc(k)) { errors.push(`Ciclo de dependencias en ${k}`); break; }

  const result: ImportResult = { packageId: pkg.packageId, assets: pkg.assets.length, copied: 0, unchanged: 0, errors, warnings, registered: [] };
  if (errors.length || opts.dryRun) return result;

  // Copia (sin borrar nunca nada; mismo hash ⇒ no se toca)
  for (const f of files) {
    const same = existsSync(f.dst) && (await sha256File(f.dst)) === f.outHash;
    if (same) result.unchanged++;
    else {
      mkdirSync(dirname(f.dst), { recursive: true });
      if (f.content) writeFileSync(f.dst, f.content); else copyFileSync(f.src, f.dst);
      result.copied++;
    }
    if (f.thumbSrc && f.thumbDst) { mkdirSync(dirname(f.thumbDst), { recursive: true }); copyFileSync(f.thumbSrc, f.thumbDst); }
  }
  transaction(db, () => {
    upsertLicense(db, OWN_LICENSE);
    for (const l of pkg.licenses ?? []) upsertLicense(db, l);
    // Orden topológico: cada dependencia se registra antes que lo que la usa
    const byKey = new Map(files.map((f) => [f.a.key, f]));
    const ordered: typeof files = [];
    const placed = new Set<string>();
    const place = (k: string) => {
      if (placed.has(k)) return;
      placed.add(k);
      const f = byKey.get(k);
      if (!f) return; // dependencia ya registrada en la base
      for (const d of f.a.dependencies ?? []) place(d.key);
      ordered.push(f);
    };
    for (const f of files) place(f.a.key);
    for (const f of ordered) {
      const a = f.a;
      const fmt = a.format.toLowerCase();
      const id = upsertAsset(db, {
        sourceKey: `avatar:${a.key}`, kind: a.kind, exerciseId: a.exercise ? exerciseId(a.exercise) : null, movementSlug: a.movement ?? null,
        title: a.title, description: a.description ?? null, variant: a.variant ?? null, angle: a.angle ?? null, quality: a.quality,
        contentType: FORMAT_MIME[fmt]!, codec: a.codec ?? null, relPath: a.file, thumbRelPath: a.thumbnail ?? null,
        durationSeconds: a.durationSeconds ?? null, width: a.width ?? null, height: a.height ?? null, hasAudio: a.hasAudio ?? null,
        sourceName: `${pkg.producer} · ${pkg.packageId}`, sourceUrl: a.sourceUrl ?? '', author: a.author, licenseCode: a.license, attribution: a.attribution ?? '',
        reviewStatus: 'technical_ok', reviewNotes: 'Importado: formato, SHA-256 y referencias validados automáticamente. Falta revisión visual.',
        assetType: a.type, origin: a.license === OWN_LICENSE.code ? 'avatar_3d' : 'third_party', format: fmt,
        frameRate: a.frameRate ?? null, repetitions: a.repetitions ?? null, loopable: a.loopable ?? null,
        muscles: a.muscles ?? null, equipment: a.equipment ?? null, materials: a.materials ?? null, extra: a.extra ?? null,
        dependencies: (a.dependencies ?? []).map((d) => ({ assetId: mediaAssetId(`avatar:${d.key}`), role: d.role, required: d.required })),
        published: false,
        alsoShows: (a.alsoShows ?? []).map((x) => ({ exerciseId: x.exercise ? exerciseId(x.exercise) : null, movementSlug: x.movement ?? null, notes: x.notes ?? null })),
      });
      result.registered.push(id);
    }
  });
  await scanMedia(db, mediaDir);
  return result;
}

interface GlbInfo { meshes: number; skins: number; animations: number; extensionsUsed: string[]; nodeNames: Set<string>; animatedNodes: Set<string> }
/** Lee sólo el bloque JSON de un GLB (no carga geometría). */
function readGlb(path: string): GlbInfo {
  const b = readFileSync(path);
  if (b.length < 20 || b.toString('ascii', 0, 4) !== 'glTF') throw new Error('sin cabecera glTF');
  const len = b.readUInt32LE(12);
  if (b.toString('ascii', 16, 20) !== 'JSON' || 20 + len > b.length) throw new Error('primer bloque no es JSON');
  const j = JSON.parse(b.toString('utf8', 20, 20 + len)) as { nodes?: Array<{ name?: string }>; meshes?: unknown[]; skins?: unknown[]; animations?: Array<{ channels: Array<{ target: { node?: number } }> }>; extensionsUsed?: string[] };
  const nodes = j.nodes ?? [];
  const animated = new Set<string>();
  for (const an of j.animations ?? []) for (const c of an.channels) if (c.target.node != null) animated.add(nodes[c.target.node]?.name ?? `#${c.target.node}`);
  return { meshes: (j.meshes ?? []).length, skins: (j.skins ?? []).length, animations: (j.animations ?? []).length, extensionsUsed: j.extensionsUsed ?? [], nodeNames: new Set(nodes.map((n, i) => n.name ?? `#${i}`)), animatedNodes: animated };
}

function existsDb(db: DB, key: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM media_assets WHERE id = ? AND deleted_at IS NULL').get(mediaAssetId(`avatar:${key}`)));
}
