/**
 * RC6 · Rutas de TRUE Coach (/api/v1/coach/…). Todas exigen el token de la app (mismo onRequest de /api/v1);
 * no existe ninguna ruta del coach en el panel administrativo (puerto 3000) y ninguna modifica datos de
 * entrenamiento ni preferencias: las propuestas se aplican desde la app tras confirmación del usuario.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../db/repository.js';
import { badRequest } from '../lib/errors.js';
import { ok, parse } from '../lib/http.js';
import * as coach from '../domain/coach.js';
import { progressionPrefs } from '../domain/r1-common.js';
import { explainRequestSchema, type CoachAi } from '../modules/coach-ai.js';
import { chatContext, chatRequestSchema, loadRequestSchema } from '../modules/coach-talk.js';

const uuid = z.string().uuid();
const unit = z.enum(['kg', 'lb']);
const recentLoad = z.array(z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/),
  hours: z.number().min(0).max(72), sets: z.number().min(0).max(200), score: z.number().min(0).max(1000).optional(),
  level: z.enum(['Baja', 'Media', 'Alta']),
}).strict()).max(80).nullable().optional();
const setSchema = z.object({
  id: z.string().max(80).nullable().optional(),
  setType: z.enum(['warmup', 'approach', 'normal', 'failure', 'drop', 'failed_attempt']),
  warmupKind: z.string().max(40).nullable().optional(),
  weightValue: z.number().min(0).max(2000).nullable(), weightUnit: unit.nullable(), weightKg: z.number().min(0).max(1000).nullable(),
  reps: z.number().int().min(0).max(500).nullable(), rir: z.number().min(0).max(10).nullable(), rpe: z.number().min(1).max(10).nullable(),
  completed: z.boolean(), verificationStatus: z.enum(['verified', 'pending', 'suspect', 'rejected', 'corrected']),
  effortSource: z.enum(['user', 'prefilled', 'imported']).nullable().optional(),
}).strict();

export function registerCoachApi(api: FastifyInstance, ai: CoachAi, ctxOf: (req: FastifyRequest) => Ctx): void {
  api.post('/coach/next-session', async (req) => {
    const b = parse(z.object({
      routineDayId: uuid.optional(), exerciseId: uuid.optional(), routineExerciseId: uuid.nullable().optional(),
      machineId: uuid.nullable().optional(), intensity: z.enum(['normal', 'light']).optional(),
      recentLoad, maxJumpPercent: z.number().min(1).max(100).optional(),
    }).strict(), req.body ?? {});
    const ctx = ctxOf(req);
    if (b.routineDayId) {
      const d = coach.nextSessionForDay(ctx, b.routineDayId, b.recentLoad ?? null, b.maxJumpPercent);
      return ok(d, { count: d.length, nextCursor: null });
    }
    if (!b.exerciseId) throw badRequest('Indica routineDayId o exerciseId');
    return ok(coach.nextSessionFor(ctx, { exerciseId: b.exerciseId, routineExerciseId: b.routineExerciseId ?? null, machineId: b.machineId, intensity: b.intensity, recentLoad: b.recentLoad ?? null, maxJumpPercent: b.maxJumpPercent }));
  });

  api.post('/coach/next-set', async (req) => {
    const b = parse(z.object({
      exerciseId: uuid.optional(), workoutExerciseId: uuid.optional(), routineExerciseId: uuid.nullable().optional(),
      machineId: uuid.nullable().optional(), intensity: z.enum(['normal', 'light']).optional(),
      todaySets: z.array(setSchema).max(60).optional(),
      plannedLoad: z.object({ weightValue: z.number().positive().max(2000), weightUnit: unit }).strict().nullable().optional(),
      discomfortNow: z.boolean().optional(), maxJumpPercent: z.number().min(1).max(100).optional(),
    }).strict(), req.body ?? {});
    if (!b.exerciseId && !b.workoutExerciseId) throw badRequest('Indica exerciseId o workoutExerciseId');
    return ok(coach.nextSetFor(ctxOf(req), b as coach.NextSetQuery));
  });

  api.get('/coach/ai/status', async (req) => ok(ai.status(ctxOf(req).userId)));
  api.put('/coach/ai/consent', async (req) => {
    const b = parse(z.object({ consent: z.boolean(), training: z.boolean().optional() }).strict(), req.body);
    ai.setConsent(ctxOf(req).userId, b.consent, b.training);
    return ok(ai.status(ctxOf(req).userId));
  });
  api.post('/coach/ai/load', async (req) => {
    const b = parse(loadRequestSchema, req.body);
    return ok(await ai.recommendLoad(ctxOf(req).userId, b.exercise, b.input));
  });
  api.post('/coach/ai/chat', async (req) => {
    const ctx = ctxOf(req);
    return ok(await ai.chat(ctx.userId, parse(chatRequestSchema, req.body), () => chatContext(ctx)));
  });
  api.post('/coach/ai/explain', async (req) => {
    const ctx = ctxOf(req);
    const b = parse(explainRequestSchema, req.body);
    return ok(await ai.explain(ctx.userId, b, progressionPrefs(ctx)));
  });
}
