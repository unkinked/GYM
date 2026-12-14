/** Lectura de exportaciones CSV de Hevy (formato en español). */

/** Parser CSV RFC 4180 (comillas dobles, comas y saltos de línea dentro de campos). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export function csvObjects(text: string): Array<Record<string, string>> {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const MONTHS: Record<string, number> = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12,
};

/** Desfase (ms) de una zona horaria en un instante dado. */
export function tzOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs;
}
export function localToUtcIso(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): string {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ts = guess - tzOffsetMs(guess, timeZone);
  ts = guess - tzOffsetMs(ts, timeZone);
  return new Date(ts).toISOString();
}

/**
 * Fechas de Hevy en español: "11 dic 2026, 17:40" (hora local). También admite ISO y "dd/mm/yyyy hh:mm".
 * Devuelve ISO UTC o null si no se puede interpretar.
 */
export function parseHevyDate(raw: string, timeZone: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\./g, '');
  let m = s.match(/^(\d{1,2})\s+([a-zñ]+)\s+(\d{4}),?\s+(\d{1,2}):(\d{2})$/);
  if (m) {
    const mo = MONTHS[m[2]!];
    if (!mo) return null;
    return localToUtcIso(+m[3]!, mo, +m[1]!, +m[4]!, +m[5]!, timeZone);
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (m) return localToUtcIso(+m[3]!, +m[2]!, +m[1]!, +m[4]!, +m[5]!, timeZone);
  const iso = Date.parse(raw);
  return Number.isNaN(iso) ? null : new Date(iso).toISOString();
}

export const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
