/**
 * RC3 — Genera shared/RC3_MEDIA_COVERAGE.json (sólo lectura de la base).
 *   npm run media:coverage
 *
 * Estados:
 *  video_available               vídeo real con licencia libre, disponible en el PC y revisado
 *  original_animation_available  animación propia continua (Antigravity). Hoy: ninguna
 *  illustration_only             sólo ilustración o secuencia de 3 fases (NO cuenta como vídeo)
 *  pending_source                sin fuente libre encontrada ⇒ Antigravity debe animarlo
 *  pending_review                hay un candidato con licencia válida pero no se confirmó que muestre exactamente el ejercicio
 *  unavailable                   excluido de la programación (p. ej. Farmer Walk)
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.js';
import { EXERCISES, exerciseId } from '../src/seed/catalog.js';
import { MOBILITY_MOVEMENTS } from '../../shared/data/mobility-movements.js';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../shared/RC3_MEDIA_COVERAGE.json');
const cfg = loadConfig();
const db = new DatabaseSync(resolve(cfg.DATABASE_PATH), { readOnly: true });
const all = (sql: string, ...p: unknown[]) => db.prepare(sql).all(...(p as never[])) as Array<Record<string, unknown>>;

const slugById = new Map<string, string>(EXERCISES.map((e) => [exerciseId(e.slug), e.slug]));
const nameById = new Map<string, string>(all('SELECT id, name FROM exercises').map((r) => [String(r.id), String(r.name)]));

// Secuencias ilustradas de 3 fases del frontend (docs/frontend/RC2_ANATOMY_REPORT.md): NO son vídeo
const PHASE_SEQUENCES: Record<string, string> = {
  'press-inclinado-mancuernas': 'press-inclinado-mancuernas', 'press-banca-barra': 'press-plano-barra', 'press-hombro-mancuernas': 'press-hombro-mancuernas',
  'elevaciones-laterales-mancuernas': 'elevaciones-laterales', 'jalon-pecho-polea': 'jalon-pecho',
};
const PHASE_MOVEMENTS = new Set(['wu-shoulder-circles', 'arm-swings', 'wall-slides', 'wu-scap-control', 'wu-band-pull', 'wu-hip-opener', 'wu-leg-swing', 'wu-squat-pry', 'glute-bridge', 'general-march']);

// Candidatos con licencia válida descartados o sin confirmar (documentados para no repetir la búsqueda)
const CANDIDATES: Record<string, { file: string; license: string; reason: string }> = {
  caminata: { file: 'File:Fit walking.webmhd.webm', license: 'CC BY-SA 3.0', reason: 'Muestra marcha rápida subiendo escaleras al aire libre: no es «caminata suave».' },
  'cd-hip-flexor': { file: 'File:누구나 해야하는 장요근 스트레칭 I The ultimate hip stretch, iliopsoas stretching.webm', license: 'CC BY 3.0', reason: 'Vídeo de 12:46 en coreano con varias variantes; habría que recortar un segmento y revisarlo (no hay FFmpeg).' },
};

// Vídeos registrados por ejercicio / movimiento
const media = all(`SELECT a.id, a.title, a.variant, a.review_status, a.availability, a.author, a.source_url, l.code AS license, em.exercise_id, em.movement_slug, em.role
                     FROM exercise_media em JOIN media_assets a ON a.id = em.asset_id LEFT JOIN media_licenses l ON l.id = a.license_id
                    WHERE a.deleted_at IS NULL AND a.review_status <> 'rejected'`);
const byTarget = new Map<string, Array<Record<string, unknown>>>();
for (const m of media) {
  const k = m.exercise_id ? `ex:${m.exercise_id}` : `mv:${m.movement_slug}`;
  (byTarget.get(k) ?? byTarget.set(k, []).get(k)!).push(m);
}

interface Row { id: string; slug: string; name: string; category: string; day: string | null; variantOf: string | null; status: string; resources: unknown[]; license: string | null; owner: string; needsAnimation: boolean; reason: string }
const rows: Row[] = [];
const seen = new Set<string>();

function statusFor(key: string, slug: string, excluded = false): Pick<Row, 'status' | 'resources' | 'license' | 'owner' | 'needsAnimation' | 'reason'> {
  if (excluded) return { status: 'unavailable', resources: [], license: null, owner: '—', needsAnimation: false, reason: 'Excluido de la programación activa (decisión del usuario).' };
  const vids = (byTarget.get(key) ?? []).filter((m) => m.availability === 'available');
  if (vids.length) {
    return {
      status: 'video_available',
      resources: vids.map((v) => ({ mediaId: v.id, title: v.title, variant: v.variant, review: v.review_status, author: v.author, license: v.license, sourceUrl: v.source_url, role: v.role })),
      license: [...new Set(vids.map((v) => String(v.license)))].join(', '), owner: 'backend (PC)', needsAnimation: false,
      reason: vids.some((v) => v.review_status === 'visual_reviewed') ? 'Vídeo real con licencia libre, revisado visualmente.' : 'Vídeo real con licencia libre; título, descripción y miniatura coherentes (revisión parcial: ver reviewNotes en el manifiesto).',
    };
  }
  const cand = CANDIDATES[slug];
  if (cand) return { status: 'pending_review', resources: [{ candidate: cand.file }], license: cand.license, owner: 'usuario/backend', needsAnimation: true, reason: cand.reason };
  const seq = PHASE_SEQUENCES[slug] ?? (PHASE_MOVEMENTS.has(slug) ? slug : null);
  if (seq) return { status: 'illustration_only', resources: [{ frontend: `phase_sequence:${seq}` }], license: 'Propia (Antigravity)', owner: 'Antigravity', needsAnimation: true, reason: 'Sólo secuencia ilustrada de 3 fases (no cuenta como vídeo). Sin vídeo libre exacto encontrado.' };
  return { status: 'pending_source', resources: [], license: null, owner: 'Antigravity', needsAnimation: true, reason: 'Sin vídeo con licencia libre que muestre exactamente este ejercicio en Wikimedia Commons (búsqueda RC3). Animar.' };
}

// 1) Rutina activa por día (incluye los ejercicios inactivos/excluidos de la rutina)
const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const routine = all(`SELECT rd.weekday, rd.name AS day_name, re.exercise_id, re.is_active, re.position FROM routine_exercises re JOIN routine_days rd ON rd.id = re.routine_day_id JOIN routines r ON r.id = rd.routine_id
                      WHERE r.user_id IS NOT NULL AND r.deleted_at IS NULL AND r.archived_at IS NULL AND rd.deleted_at IS NULL AND re.deleted_at IS NULL AND re.exercise_id IS NOT NULL
                      ORDER BY rd.weekday, re.position`);
const mainIds: string[] = [];
for (const r of routine) {
  const id = String(r.exercise_id);
  const slug = slugById.get(id) ?? id;
  const day = DAYS[Number(r.weekday)] ?? null;
  const excluded = Number(r.is_active) === 0;
  rows.push({ id, slug, name: nameById.get(id) ?? slug, category: 'principal', day, variantOf: null, ...statusFor(`ex:${id}`, slug, excluded) });
  if (!excluded) mainIds.push(id);
  seen.add(id);
}
// 2) Variantes y sustituciones de los ejercicios activos
for (const id of [...new Set(mainIds)]) {
  const rel = [
    ...all('SELECT variant_exercise_id AS x FROM exercise_variants WHERE exercise_id = ? AND deleted_at IS NULL', id).map((r) => ({ x: String(r.x), cat: 'variante' })),
    ...all('SELECT substitute_id AS x FROM exercise_substitutions WHERE exercise_id = ? AND deleted_at IS NULL', id).map((r) => ({ x: String(r.x), cat: 'sustitucion' })),
  ];
  for (const { x, cat } of rel) {
    if (seen.has(x)) continue;
    seen.add(x);
    const slug = slugById.get(x) ?? x;
    rows.push({ id: x, slug, name: nameById.get(x) ?? slug, category: cat, day: null, variantOf: slugById.get(id) ?? id, ...statusFor(`ex:${x}`, slug) });
  }
}
// 3) Calentamiento, movilidad, estiramientos y vuelta a la calma (catálogo compartido de 38 movimientos)
for (const m of MOBILITY_MOVEMENTS as Array<{ slug: string; name: string; phase?: string; category?: string }>) {
  const cat = m.slug.startsWith('cd-') ? 'vuelta_a_la_calma/estiramiento' : m.slug.startsWith('general-') ? 'calentamiento_general' : 'calentamiento/movilidad';
  rows.push({ id: m.slug, slug: m.slug, name: m.name, category: cat, day: null, variantOf: null, ...statusFor(`mv:${m.slug}`, m.slug) });
}

const count = (st: string) => rows.filter((r) => r.status === st).length;
const exRows = rows.filter((r) => !r.category.includes('calent') && !r.category.includes('calma'));
const out = {
  generatedAt: new Date().toISOString(),
  contract: 'RC3 1.2.0',
  rules: [
    'Sólo cuenta como vídeo un clip real del mismo ejercicio con licencia libre comprobada (dominio público, CC BY, CC BY-SA).',
    'Una imagen fija o una secuencia de 3 fases NO es vídeo (illustration_only).',
    'No se usan vídeos de otro ejercicio para inflar la cobertura.',
    'Farmer Walk sigue excluido (unavailable).',
  ],
  summary: {
    total: rows.length, exercises: exRows.length, movements: rows.length - exRows.length,
    video_available: count('video_available'), original_animation_available: count('original_animation_available'), illustration_only: count('illustration_only'),
    pending_source: count('pending_source'), pending_review: count('pending_review'), unavailable: count('unavailable'),
    activeRoutineWithVideo: `${new Set(rows.filter((r) => r.category === 'principal' && r.status === 'video_available').map((r) => r.id)).size}/${new Set(rows.filter((r) => r.category === 'principal' && r.status !== 'unavailable').map((r) => r.id)).size}`,
  },
  items: rows,
};
writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.summary, null, 2));
db.close();
