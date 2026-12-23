/**
 * RC6 · Adaptador OPCIONAL de IA (Groq) para EXPLICAR reglas ya calculadas y PROPONER ajustes de preferencias.
 *
 * Garantías:
 *  - Desactivado por defecto (COACH_AI_ENABLED=false). Requiere además GROQ_API_KEY en el entorno del servidor
 *    y el consentimiento explícito del usuario (PUT /coach/ai/consent). La clave nunca sale del servidor.
 *  - Con el permiso `training` (aparte y revocable) se envían además pesos, series y datos del perfil para
 *    recomendar la próxima serie y responder preguntas abiertas (ver coach-talk.ts). Sin él, nada de eso sale.
 *  - Lo único que se envía al explicar reglas: tipo de sugerencia, resultado, CÓDIGOS de regla (con su significado fijo),
 *    incertidumbre y las preferencias permitidas (clave, rango y valor actual). Nunca historial, pesos,
 *    identificadores, notas, molestias, medidas ni datos de recuperación.
 *  - La respuesta se valida estrictamente (JSON, esquema, claves permitidas, rangos, sin enlaces ni cargas).
 *    Cualquier fallo (cuota, tiempo, formato, red) devuelve la explicación LOCAL: nunca un error al usuario.
 *  - Nunca se ejecuta nada generado: las propuestas sólo se aplican si la app las confirma con el usuario y
 *    llama a PATCH /api/v1/preferences por su cuenta.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { COACH_CODE_TEXT, localExplanation, type CoachCode } from '../../../shared/logic/progression.js';
import { planLoad, type AdvisorInput, type LoadAdvice } from '../../../shared/logic/load-advisor.js';
import { recordEvent } from './events.js';
import { CHAT_PROMPT, LOAD_PROMPT, chatMessage, chatSchema, loadMessage, loadSchema, mentionsUnknownWeight, readChat, readLoad, type ChatRequest } from './coach-talk.js';
import { progressionPrefsSchema } from '../db/entities.js';
import type { ProgressionPreferences } from '../../../shared/types.js';

export interface CoachAiProvider {
  readonly name: string;
  complete(req: { system: string; user: string; maxTokens: number; signal: AbortSignal; schema?: Record<string, unknown> }): Promise<string>;
}
export class CoachProviderError extends Error {
  constructor(readonly kind: 'quota' | 'invalid_key' | 'model_unavailable' | 'http' | 'network', readonly retryAfterSeconds: number | null = null) { super(kind); }
}

/** Modelos que Groq retiró y su sustituto: así un .env antiguo sigue funcionando. */
const RETIRED_MODELS: Record<string, string> = { 'llama-3.1-8b-instant': 'openai/gpt-oss-20b' };

/** Groq (API compatible con OpenAI). Sólo se crea si hay clave en el entorno. */
export function groqProvider(apiKey: string, model: string, baseUrl = 'https://api.groq.com/openai/v1'): CoachAiProvider {
  return {
    name: 'groq',
    async complete({ system, user, maxTokens, signal, schema }) {
      const ask = (format: Record<string, unknown>) =>
        fetch(`${baseUrl}/chat/completions`, {
          method: 'POST', signal,
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model, temperature: 0.2,
            ...(model.startsWith('openai/gpt-oss-')
              ? { reasoning_effort: 'low', include_reasoning: false, max_completion_tokens: maxTokens + 800 }
              : { max_tokens: maxTokens }),
            response_format: format,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          }),
        });
      const json = { type: 'json_object' };
      const strict = schema && model.startsWith('openai/gpt-oss-');
      let res: Response;
      try {
        res = await ask(strict ? { type: 'json_schema', json_schema: { name: 'explicacion', strict: true, schema } } : json);
        // Si Groq rechaza el formato estricto, el JSON simple se valida igual al recibirlo
        if (strict && res.status === 400) res = await ask(json);
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        throw new CoachProviderError('network');
      }
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'));
        throw new CoachProviderError('quota', Number.isFinite(ra) && ra > 0 ? ra : null);
      }
      if (res.status === 401 || res.status === 403) throw new CoachProviderError('invalid_key');
      if (res.status === 404) throw new CoachProviderError('model_unavailable');
      if (!res.ok) throw new CoachProviderError('http');
      const j = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
      const c = j?.choices?.[0]?.message?.content;
      if (typeof c !== 'string') throw new CoachProviderError('http');
      return c;
    },
  };
}

// ------------------------------------------------------------------ Preferencias que la IA puede PROPONER
export const AI_PREFERENCE_KEYS = ['minRirForIncrease', 'maxRpeForIncrease', 'reviewAfterSessionsBelowMin', 'fatigueBlockThreshold', 'cutPriority', 'bulkPriority'] as const;
export type AiPreferenceKey = (typeof AI_PREFERENCE_KEYS)[number];
const KEY_DESCRIPTION: Record<AiPreferenceKey, string> = {
  minRirForIncrease: 'RIR mínimo en todas las series para considerar subir carga (0–5)',
  maxRpeForIncrease: 'RPE máximo si sólo se registra RPE (5–10)',
  reviewAfterSessionsBelowMin: 'Sesiones seguidas por debajo del mínimo antes de sugerir revisar la carga (1–10)',
  fatigueBlockThreshold: 'Fatiga declarada (1–10) a partir de la cual no se sugiere subir',
  cutPriority: 'En definición: maintain_performance o progress',
  bulkPriority: 'En las demás etapas: progress o conservative',
};
const keySchema = (k: AiPreferenceKey) => progressionPrefsSchema.shape[k].unwrap();

export const explainRequestSchema = z.object({
  kind: z.enum(['next_session', 'next_set']),
  outcome: z.enum(['INCREASE_WEIGHT', 'MAINTAIN_WEIGHT', 'INCREASE_REPS', 'REVIEW_LOAD', 'INSUFFICIENT_DATA', 'NO_RECOMMENDATION']).optional(),
  action: z.enum(['REPEAT', 'REDUCE_LOAD', 'TARGET_REACHED', 'NO_RECOMMENDATION']).optional(),
  codes: z.array(z.enum(Object.keys(COACH_CODE_TEXT) as [CoachCode, ...CoachCode[]])).min(1).max(20),
  uncertainty: z.enum(['low', 'medium', 'high']),
  allowedChanges: z.array(z.enum(AI_PREFERENCE_KEYS)).max(AI_PREFERENCE_KEYS.length).optional(),
}).strict();
export type ExplainRequest = z.infer<typeof explainRequestSchema>;

const aiResponseSchema = z.object({
  explicacion: z.string().min(1).max(700),
  propuestas: z.array(z.unknown()).catch([]),
});
const proposalSchema = z.object({ clave: z.string(), valor: z.union([z.number(), z.string()]), motivo: z.string().min(1).max(240) }).strict();

/** Formato que se exige a Groq: sin preferencias permitidas sólo hay explicación. */
function responseJsonSchema(allowed: readonly string[]): Record<string, unknown> {
  const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  return object({
    explicacion: { type: 'string' },
    ...(allowed.length ? { propuestas: { type: 'array', items: object({ clave: { type: 'string', enum: allowed }, valor: { anyOf: [{ type: 'number' }, { type: 'string' }] }, motivo: { type: 'string' } }) } } : {}),
  });
}

export type FallbackReason = 'disabled' | 'no_key' | 'no_consent' | 'rate_limited' | 'quota' | 'timeout' | 'invalid_response' | 'invalid_key' | 'model_unavailable' | 'network' | 'provider_error';
export interface PreferenceProposal {
  key: AiPreferenceKey;
  value: number | string;
  current: number | string;
  reason: string;
  /** Lo que la app debe enviar SÓLO tras confirmación explícita del usuario. */
  apply: { method: 'PATCH'; path: '/api/v1/preferences'; body: { progression: Partial<Record<AiPreferenceKey, number | string>> } };
}
export interface ExplainResult {
  source: 'ai' | 'local';
  provider: string | null;
  explanation: string;
  localExplanation: string;
  proposals: PreferenceProposal[];
  requiresConfirmation: true;
  fallbackReason: FallbackReason | null;
  cached: boolean;
}

export interface CoachAiOptions {
  enabled: boolean;
  provider: CoachAiProvider | null;
  model: string;
  timeoutMs: number;
  perMinute: number;
  perDay: number;
  /** Fichero del consentimiento (en SERVER_DATA_DIR); null = sólo en memoria (pruebas). */
  consentFile: string | null;
  now?: () => number;
}

const SYSTEM_PROMPT = [
  'Eres el asistente de explicaciones de una app personal de gimnasio. Respondes SIEMPRE en español neutro.',
  'Recibes reglas YA CALCULADAS por la app (códigos con su significado). Tu tarea: explicarlas en 2 a 4 frases claras.',
  'Prohibido: inventar datos, dar cifras de peso o repeticiones, diagnosticar, dar consejos médicos o nutricionales, incluir enlaces.',
  'Sólo puedes proponer cambios de las preferencias listadas en "opcionesPermitidas", dentro de su rango, y sólo si ayudan a la situación descrita. Si no hace falta, no propongas nada.',
  'Responde ÚNICAMENTE con JSON: {"explicacion": string, "propuestas": [{"clave": string, "valor": number|string, "motivo": string}]}.',
].join('\n');

export class CoachAi {
  private consents = new Map<string, { consent: boolean; training?: boolean; at: string }>();
  private calls = new Map<string, number[]>();
  private cache = new Map<string, { at: number; result: ExplainResult }>();
  private cooldownUntil = 0;
  constructor(private o: CoachAiOptions) {
    if (o.consentFile && existsSync(o.consentFile)) {
      try {
        const j = JSON.parse(readFileSync(o.consentFile, 'utf8')) as { users?: Record<string, { consent: boolean; training?: boolean; at: string }> };
        for (const [k, v] of Object.entries(j.users ?? {})) if (typeof v?.consent === 'boolean') this.consents.set(k, v);
      } catch { /* fichero dañado: se trata como sin consentimiento */ }
    }
  }
  private now() { return (this.o.now ?? Date.now)(); }

  consentOf(userId: string) { return this.consents.get(userId) ?? { consent: false, training: false, at: null }; }
  /** `training` autoriza además a enviar pesos, series y datos del perfil. Un permiso antiguo no lo incluye. */
  setConsent(userId: string, consent: boolean, training = false) {
    const v = { consent, training: consent && training, at: new Date(this.now()).toISOString() };
    this.consents.set(userId, v);
    if (this.o.consentFile) {
      mkdirSync(dirname(resolve(this.o.consentFile)), { recursive: true });
      const tmp = `${this.o.consentFile}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, users: Object.fromEntries(this.consents) }, null, 2));
      renameSync(tmp, this.o.consentFile);
    }
    if (!consent) for (const k of [...this.cache.keys()]) if (k.startsWith(`${userId}:`)) this.cache.delete(k);
    return v;
  }
  private used(userId: string) {
    const t = this.now();
    const list = (this.calls.get(userId) ?? []).filter((x) => t - x < 24 * 3600_000);
    this.calls.set(userId, list);
    return { lastMinute: list.filter((x) => t - x < 60_000).length, today: list.length };
  }
  status(userId: string) {
    const c = this.consentOf(userId);
    const u = this.used(userId);
    return {
      enabled: this.o.enabled, configured: Boolean(this.o.provider), consent: c.consent, training: Boolean(c.training), consentAt: c.at,
      available: this.o.enabled && Boolean(this.o.provider) && c.consent,
      provider: this.o.provider?.name ?? null, model: this.o.provider ? this.o.model : null,
      limits: { perMinute: this.o.perMinute, perDay: this.o.perDay, usedToday: u.today, timeoutMs: this.o.timeoutMs },
      cooldownUntil: this.cooldownUntil > this.now() ? new Date(this.cooldownUntil).toISOString() : null,
      sends: ['tipo de sugerencia', 'resultado', 'códigos de regla', 'incertidumbre', 'preferencias permitidas (clave, rango, valor actual)',
        ...(c.training ? ['ejercicios, pesos, repeticiones y esfuerzo', 'fatiga del día', 'peso corporal, grasa, altura, sexo, objetivo y etapa', 'lo que escribes al entrenador'] : [])],
      neverSends: c.training ? ['nombre', 'identificadores', 'notas', 'molestias', 'fotos', 'fecha de nacimiento'] : ['historial', 'pesos', 'identificadores', 'notas', 'molestias', 'medidas', 'recuperación'],
    };
  }

  /** Construye el mensaje EXACTO que se enviaría (exportado para pruebas de privacidad). */
  buildUserMessage(req: ExplainRequest, prefs: ProgressionPreferences): string {
    return JSON.stringify({
      tipo: req.kind,
      resultado: req.outcome ?? req.action ?? null,
      codigos: req.codes.map((c) => ({ codigo: c, significado: COACH_CODE_TEXT[c] })),
      incertidumbre: req.uncertainty,
      opcionesPermitidas: (req.allowedChanges ?? []).map((k) => ({ clave: k, descripcion: KEY_DESCRIPTION[k], actual: prefs[k] })),
    });
  }

  validate(raw: string, req: ExplainRequest, prefs: ProgressionPreferences): Omit<ExplainResult, 'source' | 'provider' | 'localExplanation' | 'fallbackReason' | 'cached' | 'requiresConfirmation'> | null {
    let j: unknown;
    try { j = JSON.parse(raw); } catch { return null; }
    const p = aiResponseSchema.safeParse(j);
    if (!p.success) return null;
    const bad = /(https?:\/\/|www\.|<\/?[a-z]|\d+(?:[.,]\d+)?\s*(?:kg|lb|kilos?|libras?)\b)/i;
    if (bad.test(p.data.explicacion)) return null;
    const allowed = new Set(req.allowedChanges ?? []);
    const proposals: PreferenceProposal[] = [];
    // Una propuesta no permitida o mal formada se descarta; la explicación, ya validada, se conserva
    for (const item of p.data.propuestas) {
      const parsed = proposalSchema.safeParse(item);
      if (!parsed.success || proposals.length >= 3) continue;
      const x = parsed.data;
      if (!allowed.has(x.clave as AiPreferenceKey)) continue;
      const key = x.clave as AiPreferenceKey;
      const v = keySchema(key).safeParse(x.valor);
      if (!v.success || bad.test(x.motivo)) continue;
      const current = prefs[key] as number | string;
      if (v.data === current || proposals.some((q) => q.key === key)) continue; // sin cambio o duplicada
      proposals.push({ key, value: v.data as number | string, current, reason: x.motivo, apply: { method: 'PATCH', path: '/api/v1/preferences', body: { progression: { [key]: v.data } } } });
    }
    return { explanation: p.data.explicacion.trim(), proposals };
  }

  async explain(userId: string, req: ExplainRequest, prefs: ProgressionPreferences): Promise<ExplainResult> {
    const local = localExplanation(req.codes);
    const fallback = (reason: FallbackReason): ExplainResult => ({ source: 'local', provider: null, explanation: local, localExplanation: local, proposals: [], requiresConfirmation: true, fallbackReason: reason, cached: false });
    if (!this.o.enabled) return fallback('disabled');
    if (!this.o.provider) return fallback('no_key');
    if (!this.consentOf(userId).consent) return fallback('no_consent');
    const user = this.buildUserMessage(req, prefs);
    const key = `${userId}:${createHash('sha256').update(user).digest('hex')}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < 10 * 60_000) return { ...hit.result, cached: true };
    const asked = await this.ask(userId, { system: SYSTEM_PROMPT, user, maxTokens: 400, schema: responseJsonSchema(req.allowedChanges ?? []) });
    if ('reason' in asked) return fallback(asked.reason);
    const v = this.validate(asked.raw, req, prefs);
    if (!v) return fallback('invalid_response');
    const result: ExplainResult = { source: 'ai', provider: this.o.provider.name, ...v, localExplanation: local, requiresConfirmation: true, fallbackReason: null, cached: false };
    this.cache.set(key, { at: this.now(), result });
    return result;
  }

  private blocked(userId: string): FallbackReason | null {
    if (!this.o.enabled) return 'disabled';
    if (!this.o.provider) return 'no_key';
    return this.consentOf(userId).training ? null : 'no_consent';
  }

  /** Peso de la próxima serie: Groq elige entre las opciones calculadas; si no puede, vale la regla local. */
  async recommendLoad(userId: string, exercise: string, input: AdvisorInput): Promise<{ source: 'ai' | 'local'; advice: LoadAdvice | null; fallbackReason: FallbackReason | null }> {
    const plan = planLoad(input);
    if (!plan) return { source: 'local', advice: null, fallbackReason: null };
    const local = (fallbackReason: FallbackReason) => ({ source: 'local' as const, advice: plan.advice, fallbackReason });
    const no = this.blocked(userId);
    if (no) return local(no);
    const r = await this.ask(userId, { system: LOAD_PROMPT, user: loadMessage(exercise, input, plan), maxTokens: 300, schema: loadSchema(plan) });
    if ('reason' in r) return local(r.reason);
    const advice = readLoad(r.raw, plan);
    if (!advice || mentionsUnknownWeight(advice.reason, input, plan)) return local('invalid_response');
    return { source: 'ai', advice, fallbackReason: null };
  }

  /** Pregunta abierta. `context` sólo se calcula si se va a enviar. */
  async chat(userId: string, req: ChatRequest, context: () => Record<string, unknown>): Promise<{ answer: string | null; fallbackReason: FallbackReason | null }> {
    const no = this.blocked(userId);
    if (no) return { answer: null, fallbackReason: no };
    const r = await this.ask(userId, { system: CHAT_PROMPT, user: chatMessage(context(), req), maxTokens: 900, schema: chatSchema });
    if ('reason' in r) return { answer: null, fallbackReason: r.reason };
    const answer = readChat(r.raw);
    return { answer, fallbackReason: answer ? null : 'invalid_response' };
  }

  private async ask(userId: string, msg: { system: string; user: string; maxTokens: number; schema: Record<string, unknown> }): Promise<{ raw: string } | { reason: FallbackReason }> {
    if (this.now() < this.cooldownUntil) return { reason: 'quota' };
    const u = this.used(userId);
    if (u.lastMinute >= this.o.perMinute || u.today >= this.o.perDay) return { reason: 'rate_limited' };
    this.calls.get(userId)!.push(this.now());
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.o.timeoutMs);
    try {
      const raw = await Promise.race([
        this.o.provider!.complete({ ...msg, signal: ac.signal }),
        new Promise<never>((_, rej) => ac.signal.addEventListener('abort', () => rej(Object.assign(new Error('timeout'), { name: 'AbortError' })), { once: true })),
      ]);
      return { raw };
    } catch (e) {
      if (e instanceof CoachProviderError && e.kind === 'quota') {
        this.cooldownUntil = this.now() + Math.min(3600, e.retryAfterSeconds ?? 60) * 1000;
        return { reason: 'quota' };
      }
      const reason: FallbackReason = (e as Error).name === 'AbortError' ? 'timeout'
        : e instanceof CoachProviderError && e.kind !== 'http' && e.kind !== 'quota' ? e.kind : 'provider_error';
      recordEvent({ level: 'warn', surface: 'local', message: `Groq no respondió (${reason}); se usó la respuesta local` });
      return { reason };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Las superficies local/LAN/remota del mismo proceso comparten consentimiento, cuotas y caché. */
const sharedInstances = new Map<string, CoachAi>();

export function coachAiFromConfig(cfg: { COACH_AI_ENABLED: string; GROQ_API_KEY: string; COACH_AI_MODEL: string; COACH_AI_TIMEOUT_MS: number; COACH_AI_PER_MINUTE: number; COACH_AI_PER_DAY: number; SERVER_DATA_DIR: string }, provider?: CoachAiProvider | null): CoachAi {
  const consentFile = resolve(join(cfg.SERVER_DATA_DIR, 'coach-ai.json'));
  if (provider === undefined) {
    const hit = sharedInstances.get(consentFile);
    if (hit) return hit;
  }
  const model = RETIRED_MODELS[cfg.COACH_AI_MODEL] ?? cfg.COACH_AI_MODEL;
  const p = provider !== undefined ? provider : cfg.GROQ_API_KEY ? groqProvider(cfg.GROQ_API_KEY.trim(), model) : null;
  const ai = new CoachAi({
    enabled: cfg.COACH_AI_ENABLED === 'true', provider: p, model, timeoutMs: cfg.COACH_AI_TIMEOUT_MS,
    perMinute: cfg.COACH_AI_PER_MINUTE, perDay: cfg.COACH_AI_PER_DAY, consentFile,
  });
  if (provider === undefined) sharedInstances.set(consentFile, ai);
  return ai;
}
