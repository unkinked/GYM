import type { WeightUnit } from '@/types/api';

/** Lee un número con coma o punto decimal. Vacío o ilegible ⇒ null (nunca 0). */
export function parseDecimal(raw: string | number | null | undefined): number | null {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  return Number(text);
}

export const HEIGHT_MIN_CM = 100;
export const HEIGHT_MAX_CM = 250;

export type HeightResult =
  | { ok: true; cm: number | null; converted: boolean }
  | { ok: false; error: string };

/** Altura en cm. "1.78" o "1,78" se entiende como metros; vacío ⇒ null (borrar). */
export function parseHeightCm(raw: string): HeightResult {
  const text = raw.trim().replace(/\s*(cms?|mts?|m)\.?$/i, '');
  if (!text) return { ok: true, cm: null, converted: false };
  const value = parseDecimal(text);
  const inMeters = value !== null && value >= HEIGHT_MIN_CM / 100 && value <= HEIGHT_MAX_CM / 100;
  const cm = value === null ? null : inMeters ? Math.round(value * 1000) / 10 : value;
  if (cm === null || cm < HEIGHT_MIN_CM || cm > HEIGHT_MAX_CM) {
    return { ok: false, error: `Escribe la altura en cm, entre ${HEIGHT_MIN_CM} y ${HEIGHT_MAX_CM} (por ejemplo 178).` };
  }
  return { ok: true, cm, converted: inMeters };
}

/** Texto de ayuda bajo el campo de altura: error o conversión aplicada. */
export function heightFeedback(raw: string): { hint?: string; error?: string } {
  const r = parseHeightCm(raw);
  if (!r.ok) return { error: r.error };
  return r.converted ? { hint: `Se guardará como ${r.cm} cm` } : {};
}

/** Mensaje si un campo opcional tiene un valor ilegible o fuera de rango; undefined si está vacío o es válido. */
export function rangeError(raw: string, min: number, max: number): string | undefined {
  if (!raw.trim()) return undefined;
  const n = parseDecimal(raw);
  return n === null || n < min || n > max ? `Escribe un número entre ${min} y ${max}.` : undefined;
}

export const SCALE_RULE_HINT =
  'Separa los pesos con espacios, punto y coma o saltos de línea. La coma es decimal: 2,5 es dos y medio. Una lista como 5,10,15 también se entiende.';

export interface ParsedScale {
  values: number[];
  /** Trozos que no se pudieron leer como peso. */
  ignored: string[];
  /** Unidad escrita junto a los números: una, las dos mezcladas o ninguna. */
  unit: WeightUnit | 'mixed' | null;
}

/**
 * Lee la escala de pesos de una máquina.
 * Separan: espacios, ";", saltos de línea y la coma seguida de espacio.
 * Una coma entre dos cifras es decimal ("2,5"); si un mismo trozo tiene varias comas es una lista ("5,10,15").
 */
export function parseScaleValues(raw: string): ParsedScale {
  const units = new Set<WeightUnit>();
  const cleaned = raw
    .replace(/(\d)\s*(kilogramos?|kilos?|kgs?|libras?|lbs?)(?![a-záéíóúñ])\.?/gi, (_m, digit: string, unit: string) => {
      units.add(/^k/i.test(unit) ? 'kg' : 'lb');
      return `${digit} `;
    });
  const values = new Set<number>();
  const ignored: string[] = [];
  for (const chunk of cleaned.split(/[;\s]+|,(?=\s|$)/)) {
    const token = chunk.replace(/^,+|,+$/g, '');
    if (!token) continue;
    const parts = token.split(',').length > 2 ? token.split(',') : [token];
    for (const part of parts) {
      const n = parseDecimal(part);
      if (n !== null && n > 0) values.add(n);
      else if (part) ignored.push(part);
    }
  }
  return {
    values: [...values].sort((a, b) => a - b),
    ignored,
    unit: units.size > 1 ? 'mixed' : ([...units][0] ?? null),
  };
}
