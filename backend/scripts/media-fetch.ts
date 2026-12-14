/**
 * RC3 — Obtiene los vídeos con licencia libre listados en media-sources/rc3-sources.json y los registra
 * en la biblioteca multimedia (backend/data/media + tablas media_*).
 *
 *   npm run media:fetch                 descarga lo que falte y registra metadatos
 *   npm run media:fetch -- --dry-run    sólo comprueba licencias y tamaños (no descarga ni escribe)
 *
 * Reglas:
 *  - Antes de descargar, la licencia se vuelve a leer de la API pública de Wikimedia Commons (extmetadata).
 *    Sólo se aceptan: dominio público, CC0, CC BY y CC BY-SA. Cualquier otra ⇒ se omite.
 *  - Nada de plataformas de suscripción ni sitios sin permiso de reutilización (no hay otras fuentes aquí).
 *  - Si un archivo ya existe con el mismo SHA-256, no se vuelve a descargar.
 *  - Sólo escribe en las tablas multimedia; no toca datos personales.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { openDatabase, pendingMigrations } from '../src/db/database.js';
import { exerciseId } from '../src/seed/catalog.js';
import { ensureMediaDirs, scanMedia, upsertAsset, upsertLicense } from '../src/modules/media.js';

// SUSPENDIDO (2026-12-14): el usuario decidió no usar vídeos de personas reales. Las demostraciones serán del avatar 3D
// propio (ver shared/AVATAR_MEDIA_CONTRACT.md y scripts/media-import.ts). Se conserva el script sólo como registro.
console.error("media:fetch está suspendido: TRUE Gym ya no usa vídeos de personas reales. Usa npm run media:import con los paquetes del avatar 3D.");
process.exit(2);

async function archivedMediaFetch() {
const here = dirname(fileURLToPath(import.meta.url));
const SOURCES = resolve(here, '../media-sources/rc3-sources.json');
const UA = 'TrueGymLocalMediaLibrary/1.0 (personal offline fitness app; downloads freely licensed media once)';
const API = 'https://commons.wikimedia.org/w/api.php';
const dryRun = process.argv.includes('--dry-run');

interface Source {
  key: string;
  commonsTitle: string;
  kind: 'exercise' | 'warmup' | 'cooldown';
  exercise?: string | null;
  movement?: string | null;
  variant: string;
  angle?: string | null;
  use?: string; // 'original' o clave de derivado de Commons (p. ej. '480p.vp9.webm')
  alsoShows?: Array<{ exercise?: string; movement?: string; notes?: string; start?: number; end?: number }>;
  review: 'pending_review' | 'technical_ok' | 'visual_reviewed';
  reviewNotes?: string;
  titleEs: string;
}

const LICENSES: Record<string, { code: string; name: string; url: string | null; attribution: boolean; sa: boolean }> = {
  'public domain': { code: 'PD', name: 'Dominio público', url: null, attribution: false, sa: false },
  'cc0': { code: 'CC0-1.0', name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', attribution: false, sa: false },
  'cc by 3.0': { code: 'CC-BY-3.0', name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/', attribution: true, sa: false },
  'cc by 4.0': { code: 'CC-BY-4.0', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', attribution: true, sa: false },
  'cc by-sa 3.0': { code: 'CC-BY-SA-3.0', name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/', attribution: true, sa: true },
  'cc by-sa 4.0': { code: 'CC-BY-SA-4.0', name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', attribution: true, sa: true },
};

const strip = (h: unknown) => String(h ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
async function api(params: Record<string, string>): Promise<Record<string, any>> {
  const url = `${API}?${new URLSearchParams({ ...params, format: 'json' })}`;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (r.ok) return (await r.json()) as Record<string, any>;
    } catch { /* reintento */ }
    await new Promise((ok) => setTimeout(ok, 2000 * (i + 1)));
  }
  throw new Error('Commons no respondió');
}
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Descarga con reintentos; respeta Retry-After (Wikimedia limita la frecuencia de descargas). */
async function download(url: string, dest: string): Promise<void> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (r.ok && r.body) {
      const tmp = `${dest}.part`;
      await pipeline(Readable.fromWeb(r.body as never), createWriteStream(tmp));
      renameSync(tmp, dest);
      return;
    }
    if (r.status !== 429 && r.status < 500) throw new Error(`HTTP ${r.status} al descargar`);
    const wait = Math.min(120, Number(r.headers.get('retry-after')) || 10 * attempt);
    console.log(`  (HTTP ${r.status}; reintento ${attempt}/6 en ${wait} s)`);
    await sleep(wait * 1000);
  }
  throw new Error('Demasiados reintentos al descargar');
}
const slugFile = (t: string) => t.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const cfg = loadConfig();
const sources = JSON.parse(readFileSync(SOURCES, 'utf8')).sources as Source[];
const db = dryRun ? null : openDatabase(cfg.DATABASE_PATH);
if (db && pendingMigrations(db).length) { console.error('Hay migraciones pendientes: ejecuta npm run migrate'); process.exit(1); }
const root = ensureMediaDirs(cfg.MEDIA_DIR);
const library: Array<Record<string, unknown>> = [];
let ok = 0, skipped = 0, downloaded = 0;

for (let i = 0; i < sources.length; i += 20) {
  const batch = sources.slice(i, i + 20);
  const info = await api({ action: 'query', titles: batch.map((s) => s.commonsTitle).join('|'), prop: 'imageinfo|videoinfo', iiprop: 'url|size|mime|sha1|extmetadata', iiurlwidth: '480', viprop: 'derivatives' });
  const pages = Object.values(info.query?.pages ?? {}) as Array<Record<string, any>>;
  const norm = new Map<string, string>((info.query?.normalized ?? []).map((n: { from: string; to: string }) => [n.from, n.to]));
  for (const s of batch) {
    const title = norm.get(s.commonsTitle) ?? s.commonsTitle;
    const p = pages.find((x) => x.title === title);
    const ii = p?.imageinfo?.[0];
    if (!ii) { console.log(`OMITIDO ${s.key}: no encontrado en Commons`); skipped++; continue; }
    const em = ii.extmetadata ?? {};
    const licName = strip(em.LicenseShortName?.value).toLowerCase();
    const lic = LICENSES[licName];
    if (!lic) { console.log(`OMITIDO ${s.key}: licencia no admitida («${licName}»)`); skipped++; continue; }
    const author = strip(em.Artist?.value) || 'Autor desconocido';
    const derivs = (p?.videoinfo?.[0]?.derivatives ?? []) as Array<{ src: string; type: string; width: number; height: number; transcodekey?: string }>;
    const hasAudio = derivs.length ? derivs.some((d) => /opus|vorbis|aac|mp4a/.test(d.type)) : null;
    let url = ii.url as string, width = ii.width as number, height = ii.height as number, mime = ii.mime as string, codec: string | null = null;
    if (s.use && s.use !== 'original') {
      const d = derivs.find((x) => x.transcodekey === s.use);
      if (!d) { console.log(`OMITIDO ${s.key}: no existe el derivado ${s.use}`); skipped++; continue; }
      url = d.src; width = d.width; height = d.height; mime = 'video/webm'; codec = /vp9/.test(d.type) ? 'vp9' : /vp8/.test(d.type) ? 'vp8' : null;
    }
    const duration = Number(ii.duration ?? p?.videoinfo?.[0]?.duration ?? NaN);
    const exId = s.exercise ? exerciseId(s.exercise) : null;
    if (s.exercise && !db?.prepare('SELECT 1 FROM exercises WHERE id = ?').get(exId) && !dryRun) { console.log(`OMITIDO ${s.key}: ejercicio ${s.exercise} no existe en el catálogo`); skipped++; continue; }
    const sub = s.kind === 'exercise' ? 'exercises' : s.kind === 'warmup' ? 'warmups' : 'cooldowns';
    const base = `${s.exercise ?? s.movement}--${slugFile(title)}${s.use && s.use !== 'original' ? `-${s.use.split('.')[0]}` : ''}`;
    const rel = `${sub}/${base}.webm`;
    const thumbRel = `thumbnails/${base}.jpg`;
    const descUrl = String(ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`);
    const attribution = lic.attribution
      ? `«${title.replace(/^File:/, '')}» por ${author}, ${lic.name}${s.use && s.use !== 'original' ? ' (transcodificación de Wikimedia)' : ''}, vía Wikimedia Commons — ${descUrl}`
      : `«${title.replace(/^File:/, '')}» (${lic.name}), vía Wikimedia Commons — ${descUrl}`;
    console.log(`${dryRun ? 'OK (simulación)' : 'OK'} ${s.key} · ${lic.code} · ${author} · ${width}x${height} · ${Number.isFinite(duration) ? `${duration.toFixed(1)} s` : ''}`);
    library.push({ key: s.key, title, rel, license: lic.code, author, sourceUrl: descUrl, exercise: s.exercise ?? null, movement: s.movement ?? null, variant: s.variant, review: s.review });
    ok++;
    if (dryRun || !db) continue;

    const abs = join(root, rel);
    if (!existsSync(abs)) {
      await download(url, abs);
      downloaded++;
      // Comprobación de integridad contra el SHA-1 que publica Commons (sólo para el original)
      if (!s.use || s.use === 'original') {
        const sha1 = createHash('sha1').update(readFileSync(abs)).digest('hex');
        if (ii.sha1 && sha1 !== ii.sha1) { rmSync(abs); throw new Error(`SHA-1 distinto en ${s.key}: descarga corrupta`); }
      }
      await sleep(3000);
    }
    if (ii.thumburl && !existsSync(join(root, thumbRel))) { await download(ii.thumburl, join(root, thumbRel)); await sleep(2000); }
    upsertLicense(db, { code: lic.code, name: lic.name, url: lic.url, attributionRequired: lic.attribution, shareAlike: lic.sa });

    upsertAsset(db, {
      sourceKey: s.key, kind: s.kind, exerciseId: exId, movementSlug: s.movement ?? null, title: s.titleEs, description: strip(em.ImageDescription?.value).slice(0, 500) || null,
      variant: s.variant, angle: s.angle ?? null, quality: height >= 720 && width >= 720 ? 'hd' : 'sd', contentType: mime, codec,
      relPath: rel, thumbRelPath: existsSync(join(root, thumbRel)) ? thumbRel : null, durationSeconds: Number.isFinite(duration) ? duration : null,
      width, height, hasAudio, sourceName: 'Wikimedia Commons', sourceUrl: descUrl, author, licenseCode: lic.code, attribution,
      reviewStatus: s.review, reviewNotes: s.reviewNotes ?? null,
      alsoShows: (s.alsoShows ?? []).map((a) => ({ exerciseId: a.exercise ? exerciseId(a.exercise) : null, movementSlug: a.movement ?? null, notes: a.notes ?? null, segmentStart: a.start ?? null, segmentEnd: a.end ?? null })),
    });

  }
}

if (db) {
  const scan = await scanMedia(db, cfg.MEDIA_DIR);
  mkdirSync(join(root, 'manifests'), { recursive: true });
  writeFileSync(join(root, 'manifests', 'library.json'), JSON.stringify({ generatedAt: new Date().toISOString(), items: library }, null, 2));
  for (const code of new Set(library.map((l) => String(l.license)))) {
    const l = Object.values(LICENSES).find((x) => x.code === code)!;
    writeFileSync(join(root, 'licenses', `${code}.txt`), `${l.name}\n${l.url ?? 'Obra en dominio público (sin restricciones de copyright conocidas).'}\n\nArchivos con esta licencia: ver manifests/library.json y docs/backend/RC3_MEDIA_LICENSES.md\n`);
  }
  console.log(`\nRegistrados ${ok}, omitidos ${skipped}, descargados ahora ${downloaded}. Inventario: ${scan.available} disponibles, ${scan.missing} faltan, ${(scan.totalBytes / 1048576).toFixed(1)} MB.`);
  db.close();
} else {
  console.log(`\nSimulación: ${ok} válidos, ${skipped} omitidos.`);
}


}
