/**
 * Genera shared/AVATAR_PRODUCTION_PLAN.json: qué debe animar Antigravity, en qué orden y con qué datos.
 *   npm run media:plan
 *
 * Fuentes (no se inventa nada):
 *  - shared/RC3_MEDIA_COVERAGE.json (npm run media:coverage): qué ejercicios están activos, en qué día y su estado.
 *  - backend/src/seed/catalog.ts: nombre, músculo principal y secundarios, equipamiento, tipo de carga y patrón.
 * La técnica concreta (agarre, apoyos, recorrido) NO está en el catálogo: queda «por_definir» y requiere revisión.
 * No lee ni escribe la base de datos. Archivo generado: no editar a mano.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EQUIPMENT, EXERCISES, MUSCLES, exerciseId } from '../src/seed/catalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const COVERAGE = resolve(here, '../../shared/RC3_MEDIA_COVERAGE.json');
const OUT = resolve(here, '../../shared/AVATAR_PRODUCTION_PLAN.json');
const METRICS = resolve(here, '../../frontend/avatar-pipeline/out/avatar-pilots-2026-12-15/render-metrics.json');

type CovItem = { id: string; slug: string; name: string; category: string; day: string | null; variantOf: string | null; status: string; pilot?: boolean };
const cov = JSON.parse(readFileSync(COVERAGE, 'utf8')) as { generatedAt: string; items: CovItem[] };
const bySlug = new Map(EXERCISES.map((e) => [e.slug, e]));
const muscleName = new Map(MUSCLES.map(([s, n]) => [s, n]));
const equipName = new Map(EQUIPMENT.map(([s, n]) => [s, n]));
// Peso corporal no es un aparato, pero el movimiento necesita un soporte (paralelas, banco…) que depende de la técnica
equipName.set('peso_corporal', 'Soporte para peso corporal (paralelas, banco… según la técnica)');

// Equipamiento 3D ya producido (paquete piloto) y a qué equipamiento del catálogo corresponde.
// Sólo se declara lo evidente; bancos, soportes o poleas concretas dependen de la técnica (por definir).
const EXISTING_3D: Record<string, string[]> = {
  mancuernas: ['equipment/dumbbell-v1'],
  barra: ['equipment/barbell-olympic-v1', 'equipment/plate-20kg-v1'],
};
const PILOT_EQUIPMENT_EXTRA = ['equipment/incline-bench-v1', 'equipment/squat-rack-v1'];
const DAY_ORDER = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

// Métricas reales de los pilotos (Intel UHD 630, Eevee, 720×720, 30 fps, 5 s). Si no está el archivo local,
// se usan las medidas del informe POST_RC3 (15-12-2026).
let metrics: Array<{ slug: string; renderMp4Seconds?: number; totalSeconds?: number; mp4Bytes?: number }> = [];
if (existsSync(METRICS)) { try { metrics = JSON.parse(readFileSync(METRICS, 'utf8')); } catch { metrics = []; } }
// Una ejecución parcial del pipeline puede dejar el archivo incompleto (p. ej. renderMp4Seconds 0): sólo cuentan medidas reales
const measured = metrics.filter((m) => (m.renderMp4Seconds ?? 0) > 0 && (m.mp4Bytes ?? 0) > 0);
const avgRender = measured.length ? measured.reduce((a, m) => a + m.renderMp4Seconds!, 0) / measured.length : (260.3 + 197.6 + 240.1) / 3;
const avgMp4 = measured.length ? measured.reduce((a, m) => a + m.mp4Bytes!, 0) / measured.length : (319_198 + 379_412 + 553_135) / 3;

// Ejercicios principales activos únicos (el inventario repite los que aparecen en varios días)
const principal = new Map<string, { item: CovItem; days: string[] }>();
for (const it of cov.items) {
  if (it.category !== 'principal' || it.status === 'unavailable') continue;
  const cur = principal.get(it.slug);
  if (cur) { if (it.day && !cur.days.includes(it.day)) cur.days.push(it.day); }
  else principal.set(it.slug, { item: it, days: it.day ? [it.day] : [] });
}
const PILOTS = new Set(['press-inclinado-mancuernas', 'curl-mancuernas', 'sentadilla-barra']);

const problems: string[] = [];
const entries = [...principal.values()].filter(({ item }) => !PILOTS.has(item.slug)).map(({ item, days }) => {
  const ex = bySlug.get(item.slug);
  if (!ex) { problems.push(`${item.slug}: no está en el catálogo`); return null; }
  if (exerciseId(ex.slug) !== item.id) problems.push(`${item.slug}: UUID distinto entre catálogo e inventario`);
  const reuse = EXISTING_3D[ex.equipment] ?? [];
  const sortedDays = [...days].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));
  return {
    exerciseId: item.id,
    slug: ex.slug,
    name: ex.name,
    days: sortedDays,
    status: item.status,
    muscles: {
      primary: [ex.primary],
      secondary: ex.secondary ?? [],
      labels: { primary: muscleName.get(ex.primary) ?? ex.primary, secondary: (ex.secondary ?? []).map((m) => muscleName.get(m) ?? m) },
    },
    equipment: { catalog: ex.equipment, label: equipName.get(ex.equipment) ?? ex.equipment, loadType: ex.load, entryMode: ex.mode ?? null, laterality: ex.laterality ?? 'bilateral', reuse3D: reuse, needsNew3D: reuse.length === 0 && ex.equipment !== 'ninguno' },
    movementPattern: ex.pattern,
    technique: { status: 'por_definir', note: 'El catálogo no describe agarre, apoyos ni recorrido. Definir y revisar antes de animar; no presentar como técnica certificada.' },
    deliverables: {
      animation: { key: `anim/${ex.slug}`, file: `animations/${ex.slug}.glb` },
      video: { key: `render/${ex.slug}/three_quarter/sd`, file: `rendered/${ex.slug}--three_quarter--sd.mp4` },
      thumbnail: { file: `thumbnails/${ex.slug}--three_quarter.webp` },
      dependencies: ['skeleton/truegym-rig-v1', 'avatar/athlete-v1', ...reuse],
    },
  };
}).filter((x): x is NonNullable<typeof x> => x !== null);

// Orden: primero lo que reutiliza equipamiento ya modelado; después, por equipo nuevo que desbloquea más ejercicios
const newEquipCount = new Map<string, number>();
for (const e of entries) if (e.equipment.needsNew3D) newEquipCount.set(e.equipment.catalog, (newEquipCount.get(e.equipment.catalog) ?? 0) + 1);
const firstDay = (e: (typeof entries)[number]) => Math.min(...e.days.map((d) => DAY_ORDER.indexOf(d)).filter((i) => i >= 0), 99);
entries.sort((a, b) => {
  const ga = a.equipment.needsNew3D ? 1 : 0, gb = b.equipment.needsNew3D ? 1 : 0;
  if (ga !== gb) return ga - gb;
  if (ga === 1) { const d = (newEquipCount.get(b.equipment.catalog) ?? 0) - (newEquipCount.get(a.equipment.catalog) ?? 0); if (d) return d; if (a.equipment.catalog !== b.equipment.catalog) return a.equipment.catalog.localeCompare(b.equipment.catalog); }
  return firstDay(a) - firstDay(b) || a.slug.localeCompare(b.slug);
});
const ordered = entries.map((e, i) => ({ order: i + 1, batch: e.equipment.needsNew3D ? `B · necesita ${e.equipment.label}` : 'A · reutiliza equipo ya modelado', ...e }));

// Fase 2: variantes y sustituciones del inventario (mismo esquema, después de los principales)
const phase2 = [...new Map(cov.items.filter((i) => i.category === 'variante' || i.category === 'sustitucion').map((i) => [i.slug, i])).values()]
  .map((i) => ({ slug: i.slug, name: i.name, category: i.category, variantOf: i.variantOf, equipment: bySlug.get(i.slug)?.equipment ?? null }))
  .sort((a, b) => a.slug.localeCompare(b.slug));

const missingEquipment = [...newEquipCount.entries()].sort((a, b) => b[1] - a[1]).map(([slug, n]) => ({ equipment: slug, label: equipName.get(slug) ?? slug, exercises: n, slugs: ordered.filter((e) => e.equipment.catalog === slug).map((e) => e.slug) }));

const plan = {
  format: 'truegym-avatar-production-plan',
  version: 1,
  source: { coverageGeneratedAt: cov.generatedAt, catalog: 'backend/src/seed/catalog.ts' },
  rules: [
    'Generado con npm run media:plan desde backend/. No editar a mano.',
    'Músculos y equipamiento salen del catálogo; la técnica (agarre, apoyos, recorrido) está por definir y requiere revisión.',
    'Mismo avatar, esqueleto y estilo que los pilotos (shared/AVATAR_MEDIA_CONTRACT.md). Ángulo three_quarter, 720×720, 30 fps, MP4 H.264 sin audio.',
    'Cada paquete se valida con npm run media:validate y queda sin publicar hasta que el usuario lo apruebe en el panel.',
    'Farmer Walk está excluido. Los 3 pilotos no están en esta lista.',
  ],
  pilotsDone: [...PILOTS],
  pilotOnlyEquipment3D: PILOT_EQUIPMENT_EXTRA,
  summary: {
    activePrincipal: principal.size,
    remaining: ordered.length,
    reuseExisting3D: ordered.filter((e) => !e.equipment.needsNew3D).length,
    needNew3D: ordered.filter((e) => e.equipment.needsNew3D).length,
    phase2: phase2.length,
    estimate: {
      basis: measured.length ? `render-metrics.json (${measured.length} pilotos)` : 'medidas de los pilotos en POST_RC3_REPORT (15-12-2026)',
      renderSecondsPerClip: Math.round(avgRender),
      renderHoursRemaining: +((avgRender * ordered.length) / 3600).toFixed(1),
      mp4BytesPerClip: Math.round(avgMp4),
      mp4MegabytesRemaining: +((avgMp4 * ordered.length) / 1_000_000).toFixed(1),
    },
  },
  missingEquipment3D: missingEquipment,
  exercises: ordered,
  phase2,
  problems,
};
writeFileSync(OUT, `${JSON.stringify(plan, null, 2)}\n`);
console.log(JSON.stringify({ out: OUT, ...plan.summary, missingEquipment3D: missingEquipment.map((m) => `${m.label}: ${m.exercises}`), problems }, null, 2));
if (problems.length) process.exitCode = 1;
