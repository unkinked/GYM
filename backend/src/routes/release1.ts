/**
 * Rutas de la Release 1 (API v1.1). Se registran antes del CRUD genérico.
 * Ver shared/RELEASE_1_CONTRACT.md.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import type { Config } from '../config.js';
import { type DB, schemaVersion } from '../db/database.js';
import { type Ctx, findById, update } from '../db/repository.js';
import { badRequest, notFound } from '../lib/errors.js';
import { ok, parse } from '../lib/http.js';
import * as warm from '../domain/warmups.js';
import * as prog from '../domain/progression.js';
import * as st from '../domain/stats-r1.js';
import * as exp from '../domain/export.js';
import { createBackup, listBackups, pruneBackups, resolveBackup, verifyBackup } from '../modules/backup.js';

const uuid = z.string().uuid();
const unit = z.enum(['kg', 'lb']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDT = z.string().datetime({ offset: true });

/** Comprueba la firma real del archivo (no sólo la cabecera Content-Type). */
export function imageKind(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function registerRelease1(api: FastifyInstance, db: DB, config: Config, ctxOf: (req: FastifyRequest) => Ctx, version: string): void {
  // ---------------------------------------------------------- Calentamiento y movilidad
  const genBody = z.object({
    kind: z.enum(['warmup', 'cooldown']).optional(), routineDayId: uuid.optional(), weekday: z.number().int().min(1).max(7).optional(),
    mode: z.enum(['quick', 'normal', 'complete', 'custom']).optional(), customSeconds: z.number().int().min(120).max(1800).optional(),
    workingLoads: z.array(z.object({ exerciseId: uuid, weightValue: z.number().positive(), weightUnit: unit })).max(30).optional(), save: z.boolean().optional(),
  });
  api.post('/warmups/generate', async (req, reply) => {
    const b = parse(genBody, req.body ?? {});
    const plan = warm.generatePlan(ctxOf(req), b);
    if (b.save) reply.code(201);
    return ok(plan);
  });
  api.get<{ Params: { routineDayId: string }; Querystring: { mode?: string; kind?: string; customSeconds?: string } }>('/warmups/day/:routineDayId', async (req) => {
    const q = parse(z.object({ mode: z.enum(['quick', 'normal', 'complete', 'custom']).optional(), kind: z.enum(['warmup', 'cooldown']).optional(), customSeconds: z.coerce.number().int().min(120).max(1800).optional() }), req.query);
    return ok(warm.generatePlan(ctxOf(req), { routineDayId: parse(uuid, req.params.routineDayId), ...q }));
  });
  api.post('/warmup-sessions/start', async (req, reply) => {
    const b = parse(z.object({
      id: uuid.optional(), planId: uuid.optional(), kind: z.enum(['warmup', 'cooldown']).optional(), workoutId: uuid.optional(), startedAt: isoDT.optional(),
      plan: z.object({ steps: z.array(z.record(z.string(), z.unknown())).min(1).max(60) }).optional(),
    }), req.body ?? {});
    reply.code(201);
    return ok(warm.startSession(ctxOf(req), b as Parameters<typeof warm.startSession>[1]));
  });
  api.get<{ Querystring: { kind?: string } }>('/warmup-sessions/active', async (req) => ok(warm.activeSession(ctxOf(req), req.query.kind === 'cooldown' ? 'cooldown' : 'warmup')));
  api.post<{ Params: { id: string; stepId: string } }>('/warmup-sessions/:id/steps/:stepId', async (req) => {
    const b = parse(z.object({ action: z.enum(['done', 'skip', 'replace', 'repeat', 'undo']), replacementSlug: z.string().max(80).optional() }), req.body);
    return ok(warm.stepAction(ctxOf(req), req.params.id, req.params.stepId, b.action, b.replacementSlug ?? null));
  });
  api.post<{ Params: { id: string } }>('/warmup-sessions/:id/pause', async (req) => ok(warm.pauseSession(ctxOf(req), req.params.id)));
  api.post<{ Params: { id: string } }>('/warmup-sessions/:id/resume', async (req) => ok(warm.resumeSession(ctxOf(req), req.params.id)));
  api.post<{ Params: { id: string } }>('/warmup-sessions/:id/finish', async (req) => {
    const b = parse(z.object({ status: z.enum(['completed', 'partial']).optional(), endedAt: isoDT.optional(), notes: z.string().max(2000).optional() }), req.body ?? {});
    return ok(warm.finishSession(ctxOf(req), req.params.id, b));
  });
  api.post<{ Params: { id: string } }>('/warmup-sessions/:id/skip', async (req) => ok(warm.skipSession(ctxOf(req), req.params.id)));

  // ---------------------------------------------------------- Aproximación
  api.post('/approach-sets', async (req) => {
    const b = parse(z.object({ exerciseId: uuid, workingWeightValue: z.number().positive(), workingWeightUnit: unit, machineId: uuid.nullable().optional(), muscleAlreadyWarm: z.boolean().optional(), lightDay: z.boolean().optional() }), req.body);
    return ok(warm.approachFor(ctxOf(req), { exerciseId: b.exerciseId, workingValue: b.workingWeightValue, workingUnit: b.workingWeightUnit, machineId: b.machineId ?? null, muscleAlreadyWarm: b.muscleAlreadyWarm, lightDay: b.lightDay }));
  });

  // ---------------------------------------------------------- Progresión
  api.get<{ Querystring: { routineDayId?: string } }>('/progression/suggestions', async (req) => {
    const id = parse(uuid, req.query.routineDayId);
    const d = prog.suggestionsForDay(ctxOf(req), id);
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.get<{ Params: { exerciseId: string }; Querystring: Record<string, string> }>('/progression/exercises/:exerciseId', async (req) => {
    const q = parse(z.object({ machineId: z.union([uuid, z.literal('none')]).optional(), intensity: z.enum(['normal', 'light']).optional(), routineExerciseId: uuid.optional() }), req.query);
    return ok(prog.suggestionFor(ctxOf(req), { exerciseId: parse(uuid, req.params.exerciseId), machineId: q.machineId === 'none' ? null : q.machineId, intensity: q.intensity, routineExerciseId: q.routineExerciseId ?? null }));
  });

  // ---------------------------------------------------------- Mi gimnasio
  api.get<{ Params: { id: string } }>('/machines/:id/history', async (req) => {
    const d = st.machineHistory(ctxOf(req), req.params.id);
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.put<{ Params: { id: string } }>('/scale-captures/:id/file', { bodyLimit: MAX_IMAGE_BYTES }, async (req) => {
    const ctx = ctxOf(req);
    if (!findById(ctx, 'scale-captures', req.params.id)) throw notFound('Captura');
    if (!Buffer.isBuffer(req.body)) throw badRequest('Envía la imagen como image/jpeg, image/png o image/webp');
    const kind = imageKind(req.body);
    if (!kind) throw badRequest('El archivo no es una imagen JPEG, PNG o WebP válida');
    const dir = resolve(config.PHOTOS_DIR, ctx.userId, 'scales');
    mkdirSync(dir, { recursive: true });
    const fileName = `${req.params.id}.${kind}`;
    writeFileSync(join(dir, fileName), req.body);
    return ok(update(ctx, 'scale-captures', req.params.id, { fileName, hasFile: true }, { internal: true }));
  });
  api.get<{ Params: { id: string } }>('/scale-captures/:id/file', async (req, reply) => {
    const ctx = ctxOf(req);
    const p = findById(ctx, 'scale-captures', req.params.id);
    if (!p?.fileName) throw notFound('Captura');
    const file = join(resolve(config.PHOTOS_DIR, ctx.userId, 'scales'), String(p.fileName));
    if (!existsSync(file)) throw notFound('Archivo');
    const ext = String(p.fileName).split('.').pop();
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff').type(ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
    return readFileSync(file);
  });

  // ---------------------------------------------------------- Estadísticas
  api.get<{ Querystring: { from?: string; to?: string } }>('/stats/body', async (req) => {
    const q = parse(z.object({ from: isoDate.optional(), to: isoDate.optional() }), req.query);
    return ok(st.bodyStats(ctxOf(req), q.from, q.to));
  });
  api.get<{ Querystring: Record<string, string> }>('/stats/compare', async (req) => {
    const q = parse(z.object({ period: z.enum(['last_equivalent', 'previous_week', 'last_30_days', 'last_90_days', 'phase_start', 'custom']).default('last_30_days'), from: isoDate.optional(), to: isoDate.optional(), workoutId: uuid.optional() }), req.query);
    return ok(st.compare(ctxOf(req), q.period, q));
  });
  const weeksQ = z.object({ weeks: z.coerce.number().int().min(1).max(104).default(12) });
  api.get('/stats/muscle-sets', async (req) => {
    const d = st.muscleSets(ctxOf(req), parse(weeksQ, req.query).weeks);
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.get('/stats/frequency', async (req) => {
    const d = st.frequency(ctxOf(req), parse(weeksQ, req.query).weeks);
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.get<{ Querystring: { from?: string; to?: string } }>('/stats/recovery', async (req) => {
    const q = parse(z.object({ from: isoDate.optional(), to: isoDate.optional() }), req.query);
    const d = st.recovery(ctxOf(req), q.from, q.to);
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.get<{ Params: { exerciseId: string } }>('/stats/relative-strength/:exerciseId', async (req) => ok(st.relativeStrength(ctxOf(req), parse(uuid, req.params.exerciseId))));

  // ---------------------------------------------------------- Resumen
  api.get<{ Params: { id: string } }>('/workouts/:id/summary', async (req) => {
    const w = findById(ctxOf(req), 'workouts', req.params.id);
    if (!w) throw notFound('Entrenamiento');
    return ok(w.summary ?? null, { status: w.status });
  });

  // ---------------------------------------------------------- Copias y exportación
  api.get('/backups', async () => {
    const d = listBackups(config.BACKUP_DIR).map(({ path: _p, ...b }) => b); // sin rutas absolutas del sistema
    return ok(d, { count: d.length, nextCursor: null });
  });
  api.post('/backups', async (req, reply) => {
    const b = parse(z.object({ label: z.string().max(40).regex(/^[a-zA-Z0-9-]*$/).optional() }), req.body ?? {});
    const r = createBackup(db, config.BACKUP_DIR, { photosDir: config.PHOTOS_DIR, label: b.label || 'manual' });
    const pruned = pruneBackups(config.BACKUP_DIR, config.BACKUP_KEEP);
    reply.code(201);
    const { path: _p, ...rest } = r;
    return ok({ ...rest, manifest: { ...r.manifest, files: r.manifest.files.length } }, { pruned });
  });
  api.post<{ Params: { name: string } }>('/backups/:name/verify', async (req) => {
    const info = resolveBackup(config.BACKUP_DIR, req.params.name);
    if (!info) throw notFound('Copia');
    return ok(verifyBackup(info));
  });
  api.get('/export/json', async (req, reply) => {
    reply.header('Content-Disposition', 'attachment; filename="true-gym-export.json"').header('Cache-Control', 'private, no-store');
    return exp.exportJson(ctxOf(req), version, schemaVersion(db));
  });
  api.get<{ Querystring: { type?: string } }>('/export/csv', async (req, reply) => {
    const r = exp.exportCsv(ctxOf(req), String(req.query.type ?? ''));
    reply.header('Content-Disposition', `attachment; filename="${r.fileName}"`).header('Cache-Control', 'private, no-store').type('text/csv; charset=utf-8');
    return `﻿${r.csv}`;
  });

}
