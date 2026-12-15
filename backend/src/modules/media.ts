/**
 * RC3 — Biblioteca multimedia almacenada en este PC (backend/data/media/).
 *
 * Estrategia (decisión del usuario, 2026-12-14): las demostraciones las protagoniza el avatar anatómico 3D propio
 * de TRUE Gym (Antigravity). Tipos de recurso: avatar base, esqueleto, animaciones por ejercicio, equipamiento,
 * texturas, materiales, vídeos prerenderizados (MP4 H.264 / WebM) y miniaturas. Los recursos compartidos
 * (avatar, esqueleto, equipamiento) se guardan y descargan UNA vez y se referencian como dependencias.
 *
 * - Los archivos viven en disco (nunca Base64 en SQLite); la BD guarda metadatos, licencia, hash y versión.
 * - Rutas relativas a MEDIA_DIR, validadas contra path traversal.
 * - Streaming con HTTP Range (206), ETag = sha256, If-None-Match / If-Range, reanudación de descargas.
 * - El manifiesto tiene versión global (manifestVersion) que sube con cada alta/cambio/baja.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type DB, all, get, run, transaction } from '../db/database.js';
import { AppError, notFound } from '../lib/errors.js';
import { nowIso, stableUuid, uuid } from '../lib/util.js';

export const MEDIA_SUBDIRS = ['avatars', 'skeletons', 'animations', 'equipment', 'textures', 'materials', 'rendered', 'thumbnails', 'manifests', 'licenses', 'incoming'] as const;

export const ASSET_TYPES = ['rendered_video', 'animation', 'avatar', 'skeleton', 'equipment', 'texture', 'material', 'thumbnail'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
/** Carpeta de destino por tipo (las rutas relativas del manifiesto deben empezar por ella). */
export const TYPE_DIR: Record<AssetType, string> = {
  rendered_video: 'rendered', animation: 'animations', avatar: 'avatars', skeleton: 'skeletons', equipment: 'equipment',
  texture: 'textures', material: 'materials', thumbnail: 'thumbnails',
};
/** Formatos admitidos y su Content-Type. GLB es el formato recomendado para 3D (autocontenido). */
export const FORMAT_MIME: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', gltf: 'model/gltf+json',
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', ktx2: 'image/ktx2', json: 'application/json',
};
export const TYPE_FORMATS: Record<AssetType, string[]> = {
  rendered_video: ['mp4', 'webm'], animation: ['glb', 'gltf'], avatar: ['glb', 'gltf'], skeleton: ['glb', 'gltf'], equipment: ['glb', 'gltf'],
  texture: ['webp', 'png', 'jpg', 'jpeg', 'ktx2'], material: ['json'], thumbnail: ['webp', 'jpg', 'jpeg', 'png'],
};
export function thumbMime(relPath: string): string {
  const ext = relPath.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/jpeg';
}

export function ensureMediaDirs(mediaDir: string): string {
  const root = resolve(mediaDir);
  for (const d of MEDIA_SUBDIRS) mkdirSync(join(root, d), { recursive: true });
  return root;
}

/** Resuelve una ruta relativa dentro de MEDIA_DIR; lanza si escapa de la carpeta. */
export function safeMediaPath(mediaDir: string, rel: string): string {
  const root = resolve(mediaDir);
  if (!rel || isAbsolute(rel) || rel.includes('\0')) throw new AppError(400, 'VALIDATION_ERROR', 'Ruta multimedia inválida');
  const abs = resolve(root, rel);
  const r = relative(root, abs);
  if (r.startsWith('..') || isAbsolute(r) || r.split(sep).includes('..')) throw new AppError(400, 'VALIDATION_ERROR', 'Ruta multimedia inválida');
  return abs;
}

export function sha256File(path: string): Promise<string> {
  return new Promise((ok, fail) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (c) => h.update(c)).on('error', fail).on('end', () => ok(h.digest('hex')));
  });
}

// ------------------------------------------------------------------ Licencias y registro de recursos
export interface LicenseInput { code: string; name: string; url: string | null; attributionRequired: boolean; shareAlike: boolean }
export function upsertLicense(db: DB, l: LicenseInput): string {
  const id = stableUuid(`media-license:${l.code}`);
  const now = nowIso();
  run(db, `INSERT INTO media_licenses (id, code, name, url, attribution_required, share_alike, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url, attribution_required=excluded.attribution_required, share_alike=excluded.share_alike, updated_at=excluded.updated_at`,
    id, l.code, l.name, l.url, l.attributionRequired ? 1 : 0, l.shareAlike ? 1 : 0, now, now);
  return id;
}

export interface AssetInput {
  sourceKey: string; kind: 'exercise' | 'warmup' | 'cooldown' | 'shared'; exerciseId: string | null; movementSlug: string | null;
  title: string; description: string | null; variant: string | null; angle: string | null; quality: 'sd' | 'hd' | 'lod0' | 'lod1' | 'lod2';
  contentType: string; codec: string | null; relPath: string; thumbRelPath: string | null;
  durationSeconds: number | null; width: number | null; height: number | null; hasAudio: boolean | null;
  sourceName: string; sourceUrl: string; author: string; licenseCode: string; attribution: string;
  reviewStatus: 'pending_review' | 'technical_ok' | 'visual_reviewed' | 'rejected'; reviewNotes: string | null;
  /** Avatar 3D (todos opcionales; por defecto: vídeo renderizado del avatar propio). */
  assetType?: AssetType; origin?: 'avatar_3d' | 'third_party'; format?: string | null;
  frameRate?: number | null; repetitions?: number | null; loopable?: boolean | null;
  muscles?: { primary: string[]; secondary: string[] } | null; equipment?: string[] | null;
  materials?: Record<string, string> | null; extra?: Record<string, unknown> | null;
  /** Dependencias por id de recurso (avatar, esqueleto, equipamiento, texturas, material, animación de origen). */
  dependencies?: Array<{ assetId: string; role: 'avatar' | 'skeleton' | 'equipment' | 'texture' | 'material' | 'rendered_from'; required?: boolean }>;
  /** Sólo lo publicado aparece en el manifiesto de la app. Por defecto true; la importación de Antigravity no publica hasta la revisión. */
  published?: boolean;
  /** Otros ejercicios/movimientos que aparecen en el mismo archivo (tabla exercise_media). */
  alsoShows?: Array<{ exerciseId?: string | null; movementSlug?: string | null; notes?: string | null; segmentStart?: number | null; segmentEnd?: number | null }>;
}
export const mediaAssetId = (sourceKey: string) => stableUuid(`media:${sourceKey}`);

function bumpManifest(db: DB, assetId: string): number {
  const v = Number(get(db, "SELECT value FROM media_meta WHERE key = 'manifestVersion'")?.value ?? 0) + 1;
  run(db, "UPDATE media_meta SET value = ? WHERE key = 'manifestVersion'", String(v));
  run(db, 'UPDATE media_assets SET manifest_version = ? WHERE id = ?', v, assetId);
  return v;
}
export function manifestVersion(db: DB): number {
  return Number(get(db, "SELECT value FROM media_meta WHERE key = 'manifestVersion'")?.value ?? 0);
}

/** Alta o actualización de metadatos de un recurso (el hash/tamaño los fija scanMedia). */
export function upsertAsset(db: DB, a: AssetInput): string {
  const id = mediaAssetId(a.sourceKey);
  const lic = get(db, 'SELECT id FROM media_licenses WHERE code = ?', a.licenseCode);
  if (!lic) throw new Error(`Licencia no registrada: ${a.licenseCode}`);
  const orientation = a.width && a.height ? (a.width > a.height ? 'landscape' : a.width < a.height ? 'portrait' : 'square') : null;
  const now = nowIso();
  const prev = get(db, 'SELECT id FROM media_assets WHERE id = ?', id);
  const j = (v: unknown) => (v == null ? null : JSON.stringify(v));
  const b = (v: boolean | null | undefined) => (v == null ? null : v ? 1 : 0);
  const names = ['source_key', 'kind', 'exercise_id', 'movement_slug', 'title', 'description', 'variant', 'angle', 'quality', 'content_type', 'codec', 'rel_path', 'thumb_rel_path',
    'duration_seconds', 'width', 'height', 'orientation', 'has_audio', 'source_name', 'source_url', 'author', 'license_id', 'attribution', 'review_status', 'review_notes',
    'asset_type', 'origin', 'format', 'frame_rate', 'repetitions', 'loopable', 'muscles', 'equipment', 'materials', 'extra', 'avatar_asset_id', 'skeleton_asset_id', 'published'];
  const deps = a.dependencies ?? [];
  const cols = [a.sourceKey, a.kind, a.exerciseId, a.movementSlug, a.title, a.description, a.variant, a.angle, a.quality, a.contentType, a.codec, a.relPath, a.thumbRelPath,
    a.durationSeconds, a.width, a.height, orientation, b(a.hasAudio), a.sourceName, a.sourceUrl, a.author, String(lic.id), a.attribution, a.reviewStatus, a.reviewNotes,
    a.assetType ?? 'rendered_video', a.origin ?? 'avatar_3d', a.format ?? null, a.frameRate ?? null, a.repetitions ?? null, b(a.loopable), j(a.muscles), j(a.equipment), j(a.materials), j(a.extra),
    deps.find((d) => d.role === 'avatar')?.assetId ?? null, deps.find((d) => d.role === 'skeleton')?.assetId ?? null, a.published === false ? 0 : 1];
  if (prev) {
    run(db, `UPDATE media_assets SET ${names.map((n) => `${n}=?`).join(', ')}, deleted_at=NULL, updated_at=? WHERE id=?`, ...cols, now, id);
  } else {
    run(db, `INSERT INTO media_assets (${names.join(', ')}, id, created_at, updated_at, availability) VALUES (${cols.map(() => '?').join(',')},?,?,?, 'missing')`, ...cols, id, now, now);
  }
  run(db, 'DELETE FROM media_dependencies WHERE asset_id = ?', id);
  for (const d of deps) {
    if (d.assetId === id) throw new Error('Un recurso no puede depender de sí mismo');
    run(db, 'INSERT OR REPLACE INTO media_dependencies (asset_id, depends_on_id, role, required) VALUES (?,?,?,?)', id, d.assetId, d.role, d.required === false ? 0 : 1);
  }
  // Enlaces ejercicio/movimiento: el principal y los que también aparecen en el archivo
  run(db, 'DELETE FROM exercise_media WHERE asset_id = ?', id);
  const links = [{ exerciseId: a.exerciseId, movementSlug: a.movementSlug, notes: null, segmentStart: null, segmentEnd: null, role: 'primary' }, ...(a.alsoShows ?? []).map((x) => ({ ...x, role: 'also_shows' }))];
  for (const l of links) {
    if (!l.exerciseId && !l.movementSlug) continue;
    run(db, 'INSERT OR IGNORE INTO exercise_media (id, asset_id, exercise_id, movement_slug, role, segment_start_seconds, segment_end_seconds, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      uuid(), id, l.exerciseId ?? null, l.movementSlug ?? null, l.role, l.segmentStart ?? null, l.segmentEnd ?? null, l.notes ?? null, now);
  }
  bumpManifest(db, id);
  return id;
}

/**
 * Inventario: comprueba existencia y SHA-256 de cada archivo. Si el contenido cambió, sube la versión del recurso
 * (y del manifiesto) para que la app lo actualice; si falta, queda 'missing' y no se ofrece para descargar.
 */
export async function scanMedia(db: DB, mediaDir: string): Promise<{ checked: number; available: number; missing: number; updated: number; totalBytes: number }> {
  const rows = all(db, 'SELECT id, rel_path, sha256, size_bytes, version, availability FROM media_assets WHERE deleted_at IS NULL');
  let available = 0, missing = 0, updated = 0, totalBytes = 0;
  for (const r of rows) {
    const abs = safeMediaPath(mediaDir, String(r.rel_path));
    if (!existsSync(abs)) {
      missing++;
      if (r.availability !== 'missing') transaction(db, () => { run(db, "UPDATE media_assets SET availability='missing', updated_at=? WHERE id=?", nowIso(), r.id); bumpManifest(db, String(r.id)); });
      continue;
    }
    const st = statSync(abs);
    const hash = await sha256File(abs);
    available++;
    totalBytes += st.size;
    if (hash !== r.sha256 || st.size !== Number(r.size_bytes) || r.availability !== 'available') {
      transaction(db, () => {
        const changed = r.sha256 != null && hash !== r.sha256;
        const version = changed ? Number(r.version) + 1 : Number(r.version);
        run(db, "UPDATE media_assets SET sha256=?, size_bytes=?, version=?, availability='available', updated_at=? WHERE id=?", hash, st.size, version, nowIso(), r.id);
        run(db, 'INSERT OR IGNORE INTO media_versions (id, asset_id, version, sha256, size_bytes, created_at) VALUES (?,?,?,?,?,?)', uuid(), r.id, version, hash, st.size, nowIso());
        bumpManifest(db, String(r.id));
      });
      updated++;
    }
  }
  return { checked: rows.length, available, missing, updated, totalBytes };
}

// ------------------------------------------------------------------ Serialización
const API = '/api/v1/media';
const parseJson = (v: unknown) => { if (v == null) return null; try { return JSON.parse(String(v)); } catch { return null; } };
export function serializeAsset(r: Record<string, unknown>, links: Array<Record<string, unknown>> = [], deps: Array<Record<string, unknown>> = []) {
  const exerciseIds = [...new Set([r.exercise_id, ...links.map((l) => l.exercise_id)].filter(Boolean).map(String))];
  const movementSlugs = [...new Set([r.movement_slug, ...links.map((l) => l.movement_slug)].filter(Boolean).map(String))];
  return {
    id: r.id, targetKind: r.kind, exerciseId: r.exercise_id ?? null, movementSlug: r.movement_slug ?? null,
    /** Todos los ejercicios/movimientos que muestra el archivo (incluye el principal). */
    exerciseIds, movementSlugs,
    segments: links.filter((l) => l.role === 'also_shows').map((l) => ({ exerciseId: l.exercise_id ?? null, movementSlug: l.movement_slug ?? null, startSeconds: l.segment_start_seconds ?? null, endSeconds: l.segment_end_seconds ?? null, notes: l.notes ?? null })),
    assetType: (r.asset_type ?? 'rendered_video') as AssetType, origin: r.origin ?? 'avatar_3d', format: r.format ?? null,
    title: r.title, description: r.description ?? null, variant: r.variant ?? null, angle: r.angle ?? null, quality: r.quality,
    frameRate: r.frame_rate == null ? null : Number(r.frame_rate), repetitions: r.repetitions == null ? null : Number(r.repetitions),
    loopable: r.loopable == null ? null : Number(r.loopable) === 1,
    muscles: parseJson(r.muscles) as { primary: string[]; secondary: string[] } | null, equipment: parseJson(r.equipment) as string[] | null,
    materials: parseJson(r.materials) as Record<string, string> | null, extra: parseJson(r.extra) as Record<string, unknown> | null,
    avatarAssetId: r.avatar_asset_id ?? null, skeletonAssetId: r.skeleton_asset_id ?? null,
    /** Recursos compartidos necesarios para usar éste (la app los descarga una sola vez). */
    dependencies: deps.map((d) => ({ assetId: String(d.depends_on_id), role: String(d.role), required: Number(d.required) === 1 })),
    published: Number(r.published ?? 1) === 1,
    contentType: r.content_type, codec: r.codec ?? null, durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
    sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes), resolution: r.width && r.height ? `${r.width}x${r.height}` : null,
    width: r.width ?? null, height: r.height ?? null, orientation: r.orientation ?? null, hasAudio: r.has_audio == null ? null : Number(r.has_audio) === 1,
    sha256: r.sha256 ?? null, version: Number(r.version), availability: r.availability, reviewStatus: r.review_status, reviewNotes: r.review_notes ?? null,
    // `source`, `license` y `author` como texto (formato propuesto por Antigravity); el detalle va en `sourceUrl` y `licenseInfo`
    source: r.source_name ?? null, sourceUrl: r.source_url ?? null, author: r.author ?? null,
    license: r.license_code ?? null,
    licenseInfo: { code: r.license_code ?? null, name: r.license_name ?? null, url: r.license_url ?? null, attributionRequired: Number(r.attribution_required ?? 1) === 1, shareAlike: Number(r.share_alike ?? 0) === 1 },
    attribution: r.attribution ?? null,
    url: `${API}/files/${r.id}`, thumbnailUrl: r.thumb_rel_path ? `${API}/thumbnails/${r.id}` : null, updatedAt: r.updated_at,
  };
}
export type MediaItem = ReturnType<typeof serializeAsset>;

const SELECT = `SELECT a.*, l.code AS license_code, l.name AS license_name, l.url AS license_url, l.attribution_required, l.share_alike
                  FROM media_assets a LEFT JOIN media_licenses l ON l.id = a.license_id`;

export function listAssets(db: DB, f: { kind?: string; exerciseId?: string; movementSlug?: string; quality?: string; assetType?: string; includeUnavailable?: boolean; includeUnpublished?: boolean; sinceVersion?: number; ids?: string[] } = {}): MediaItem[] {
  const w = ['a.deleted_at IS NULL', "a.review_status <> 'rejected'"];
  const p: unknown[] = [];
  if (!f.includeUnavailable) w.push("a.availability = 'available'");
  if (!f.includeUnpublished) w.push('a.published = 1');
  if (f.assetType) { w.push('a.asset_type = ?'); p.push(f.assetType); }
  if (f.ids) { if (!f.ids.length) return []; w.push(`a.id IN (${f.ids.map(() => '?').join(',')})`); p.push(...f.ids); }
  if (f.kind) { w.push('a.kind = ?'); p.push(f.kind); }
  if (f.exerciseId) { w.push('(a.exercise_id = ? OR a.id IN (SELECT asset_id FROM exercise_media WHERE exercise_id = ?))'); p.push(f.exerciseId, f.exerciseId); }
  if (f.movementSlug) { w.push('(a.movement_slug = ? OR a.id IN (SELECT asset_id FROM exercise_media WHERE movement_slug = ?))'); p.push(f.movementSlug, f.movementSlug); }
  if (f.quality) { w.push('a.quality = ?'); p.push(f.quality); }
  if (f.sinceVersion != null) { w.push('a.manifest_version > ?'); p.push(f.sinceVersion); }
  const rows = all(db, `${SELECT} WHERE ${w.join(' AND ')} ORDER BY a.kind, a.asset_type, a.title`, ...p);
  const group = (sql: string) => {
    const m = new Map<string, Array<Record<string, unknown>>>();
    for (const l of all(db, sql)) (m.get(String(l.asset_id)) ?? m.set(String(l.asset_id), []).get(String(l.asset_id))!).push(l);
    return m;
  };
  const links = group('SELECT * FROM exercise_media');
  const deps = group('SELECT * FROM media_dependencies ORDER BY role');
  return rows.map((r) => serializeAsset(r, links.get(String(r.id)) ?? [], deps.get(String(r.id)) ?? []));
}

/**
 * Cierre de dependencias: añade a la selección los recursos compartidos que necesita (avatar, esqueleto, equipamiento…),
 * una sola vez aunque los usen muchos ejercicios. Devuelve también las dependencias obligatorias no disponibles.
 * Sólo se añaden dependencias publicadas y disponibles.
 */
export function withDependencies(db: DB, selected: MediaItem[]): { items: MediaItem[]; unavailableDependencies: string[] } {
  const byId = new Map(selected.map((i) => [String(i.id), i]));
  // Sólo se siguen las dependencias obligatorias: una opcional (p. ej. el vídeo «rendered_from» su animación)
  // no debe arrastrar el avatar 3D completo a un dispositivo que sólo pidió el vídeo.
  const queue = selected.flatMap((i) => i.dependencies.filter((d) => d.required));
  const unavailable = new Set<string>();
  while (queue.length) {
    const d = queue.shift()!;
    if (byId.has(d.assetId) || unavailable.has(d.assetId)) continue;
    const [dep] = listAssets(db, { ids: [d.assetId] });
    if (!dep) { if (d.required) unavailable.add(d.assetId); continue; }
    byId.set(d.assetId, dep);
    queue.push(...dep.dependencies.filter((x) => x.required));
  }
  // Orden topológico: cada recurso aparece después de todo aquello de lo que depende
  // (esqueleto → avatar → equipamiento → animación → vídeo), así la app puede descargar en orden.
  const ordered: MediaItem[] = [];
  const placed = new Set<string>();
  const place = (id: string, stack: Set<string>) => {
    if (placed.has(id) || stack.has(id)) return;
    const it = byId.get(id);
    if (!it) return;
    stack.add(id);
    for (const d of it.dependencies) place(d.assetId, stack); // las opcionales sólo ordenan si ya están en el plan
    stack.delete(id);
    placed.add(id);
    ordered.push(it);
  };
  for (const id of byId.keys()) place(id, new Set());
  return { items: ordered, unavailableDependencies: [...unavailable] };
}
export function getAsset(db: DB, id: string): Record<string, unknown> | undefined {
  return get(db, `${SELECT} WHERE a.id = ? AND a.deleted_at IS NULL`, id);
}

// ------------------------------------------------------------------ Envío con Range
/**
 * Sirve un archivo con soporte completo de rangos (RFC 9110): 200 completo, 206 parcial, 416 fuera de rango,
 * 304 si el ETag coincide. Un solo rango por petición (lo que usan WebView/ExoPlayer y los gestores de descargas).
 */
export function sendRanged(req: FastifyRequest, reply: FastifyReply, abs: string, contentType: string, etagHash: string | null) {
  if (!existsSync(abs)) throw notFound('Archivo multimedia');
  const size = statSync(abs).size;
  const etag = etagHash ? `"${etagHash}"` : `"${size}-${statSync(abs).mtimeMs}"`;
  reply.header('Accept-Ranges', 'bytes').header('ETag', etag).header('Cache-Control', 'private, max-age=31536000, immutable')
    .header('X-Content-Type-Options', 'nosniff').header('Content-Type', contentType);
  if (etagHash) reply.header('X-Content-SHA256', etagHash);
  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag) && !req.headers.range) return reply.code(304).send();
  const range = req.headers.range;
  const ifRange = req.headers['if-range'];
  const rangeAllowed = !ifRange || ifRange === etag;
  if (range && rangeAllowed) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) {
      return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    }
    let start: number, end: number;
    if (m[1] === '') { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; } // sufijo: últimos n bytes
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`).header('Content-Length', String(end - start + 1));
    // En HEAD Fastify descarta el cuerpo y conserva Content-Length
    return reply.send(createReadStream(abs, { start, end }));
  }
  reply.code(200).header('Content-Length', String(size));
  return reply.send(createReadStream(abs));
}

// ------------------------------------------------------------------ Plan de descarga
export interface HaveItem { id: string; sha256?: string | null; version?: number | null }
export interface DownloadPlanItem { id: string; action: 'download' | 'update' | 'keep'; assetType: AssetType; title: string; exerciseId: string | null; movementSlug: string | null; url: string; thumbnailUrl: string | null; sha256: string | null; sizeBytes: number | null; version: number; reason: string }

export function buildDownloadPlan(items: MediaItem[], have: HaveItem[]): { items: DownloadPlanItem[]; totalBytes: number; downloadBytes: number; counts: Record<string, number> } {
  const haveMap = new Map(have.map((h) => [h.id, h]));
  const seen = new Set<string>();
  const out: DownloadPlanItem[] = [];
  for (const it of items) {
    if (seen.has(String(it.id))) continue;
    seen.add(String(it.id));
    const h = haveMap.get(String(it.id));
    let action: DownloadPlanItem['action'] = 'download';
    let reason = 'No está en el teléfono';
    // Mismo hash ⇒ nunca se vuelve a descargar (aunque cambie la versión de metadatos)
    if (h && h.sha256 && h.sha256 === it.sha256) { action = 'keep'; reason = 'Mismo SHA-256'; }
    else if (h) { action = 'update'; reason = h.sha256 ? 'El contenido cambió (SHA-256 distinto)' : 'Sin hash local: se verifica descargando'; }
    out.push({ id: String(it.id), action, assetType: it.assetType, title: String(it.title), exerciseId: it.exerciseId as string | null, movementSlug: it.movementSlug as string | null, url: it.url, thumbnailUrl: it.thumbnailUrl, sha256: it.sha256 as string | null, sizeBytes: it.sizeBytes, version: it.version, reason });
  }
  const totalBytes = out.reduce((a, x) => a + (x.sizeBytes ?? 0), 0);
  const downloadBytes = out.filter((x) => x.action !== 'keep').reduce((a, x) => a + (x.sizeBytes ?? 0), 0);
  const counts = { download: 0, update: 0, keep: 0 } as Record<string, number>;
  for (const x of out) counts[x.action]!++;
  return { items: out, totalBytes, downloadBytes, counts };
}

/** Lee el inventario de licencias generado por el script de obtención (para el informe y el panel). */
export function readMediaManifestFile(mediaDir: string): unknown {
  const f = join(resolve(mediaDir), 'manifests', 'library.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}

/** Ids retirados (borrados, rechazados o sin archivo) desde una versión del manifiesto. */
export function removedSince(db: DB, since: number): string[] {
  return all(db, "SELECT id FROM media_assets WHERE manifest_version > ? AND (deleted_at IS NOT NULL OR review_status = 'rejected' OR availability <> 'available' OR published = 0)", since).map((r) => String(r.id));
}

/** Revisión/publicación desde el panel: sólo se publica lo disponible y con revisión aprobada. */
export function setReview(db: DB, id: string, r: { reviewStatus?: 'pending_review' | 'technical_ok' | 'visual_reviewed' | 'rejected'; reviewNotes?: string | null; published?: boolean }): void {
  const a = get(db, 'SELECT availability, review_status FROM media_assets WHERE id = ? AND deleted_at IS NULL', id);
  if (!a) throw notFound('Recurso multimedia');
  const status = r.reviewStatus ?? String(a.review_status);
  if (r.published && (a.availability !== 'available' || status === 'rejected' || status === 'pending_review')) {
    throw new AppError(409, 'INVALID_STATE', 'Sólo se publica un recurso disponible y con revisión técnica o visual aprobada');
  }
  transaction(db, () => {
    run(db, 'UPDATE media_assets SET review_status = ?, review_notes = COALESCE(?, review_notes), published = COALESCE(?, published), updated_at = ? WHERE id = ?',
      status, r.reviewNotes ?? null, r.published == null ? null : r.published ? 1 : 0, nowIso(), id);
    bumpManifest(db, id);
  });
}
