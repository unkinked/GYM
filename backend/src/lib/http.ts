import type { ZodTypeAny, z } from 'zod';
import { badRequest } from './errors.js';

export const ok = <T>(data: T, meta: Record<string, unknown> = {}) => ({ data, meta });

export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input ?? {});
  if (!r.success) {
    throw badRequest('Datos inválidos', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code })));
  }
  return r.data;
}
