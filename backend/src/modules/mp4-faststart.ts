/**
 * «faststart» para MP4 sin FFmpeg: mueve la caja `moov` delante de `mdat` y corrige los offsets de los
 * fragmentos (`stco` de 32 bits y `co64` de 64 bits). Así Android puede empezar a reproducir y hacer seek
 * con HTTP Range sin descargar antes el final del archivo. No recodifica: los fotogramas quedan idénticos.
 *
 * Equivale a `qt-faststart` / `ffmpeg -movflags +faststart`. Blender no ofrece esta opción al exportar MP4.
 */

interface Box { type: string; start: number; size: number; headerSize: number }

function readBoxes(buf: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  let o = start;
  while (o + 8 <= end) {
    let size = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    let headerSize = 8;
    if (size === 1) {
      if (o + 16 > end) throw new Error('MP4 truncado (cabecera de 64 bits)');
      const big = buf.readBigUInt64BE(o + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Caja MP4 demasiado grande');
      size = Number(big);
      headerSize = 16;
    } else if (size === 0) {
      size = end - o; // hasta el final
    }
    if (size < headerSize || o + size > end) throw new Error(`Caja MP4 inválida (${type})`);
    out.push({ type, start: o, size, headerSize });
    o += size;
  }
  if (o !== end) throw new Error('MP4 con bytes sobrantes al final de una caja');
  return out;
}

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'mvex']);

/** Recorre moov y suma `delta` a cada offset de stco/co64. Devuelve false si un stco de 32 bits desbordaría. */
function patchChunkOffsets(moov: Buffer, delta: number): boolean {
  const walk = (start: number, end: number): boolean => {
    for (const b of readBoxes(moov, start, end)) {
      const body = b.start + b.headerSize;
      if (CONTAINERS.has(b.type)) { if (!walk(body, b.start + b.size)) return false; continue; }
      if (b.type === 'stco' || b.type === 'co64') {
        const count = moov.readUInt32BE(body + 4);
        const wide = b.type === 'co64';
        const need = body + 8 + count * (wide ? 8 : 4);
        if (need > b.start + b.size) throw new Error(`${b.type} truncada`);
        for (let i = 0; i < count; i++) {
          const p = body + 8 + i * (wide ? 8 : 4);
          if (wide) moov.writeBigUInt64BE(moov.readBigUInt64BE(p) + BigInt(delta), p);
          else {
            const v = moov.readUInt32BE(p) + delta;
            if (v > 0xffffffff) return false;
            moov.writeUInt32BE(v, p);
          }
        }
      }
    }
    return true;
  };
  return walk(0, moov.length);
}

export type FaststartResult =
  | { status: 'already'; buffer: Buffer }
  | { status: 'fixed'; buffer: Buffer; movedBytes: number }
  | { status: 'unsupported'; buffer: Buffer; reason: string };

/** Devuelve el MP4 con `moov` delante (o el original si ya lo estaba o no se puede arreglar con seguridad). */
export function faststartMp4(input: Buffer): FaststartResult {
  const top = readBoxes(input, 0, input.length);
  const moovIdx = top.findIndex((b) => b.type === 'moov');
  const mdatIdx = top.findIndex((b) => b.type === 'mdat');
  if (moovIdx < 0 || mdatIdx < 0) return { status: 'unsupported', buffer: input, reason: 'Falta moov o mdat' };
  if (top.filter((b) => b.type === 'moov').length > 1) return { status: 'unsupported', buffer: input, reason: 'Varias cajas moov' };
  if (top.some((b) => b.type === 'moof')) return { status: 'unsupported', buffer: input, reason: 'MP4 fragmentado' };
  if (moovIdx < mdatIdx) return { status: 'already', buffer: input };

  const moovBox = top[moovIdx]!;
  const moov = Buffer.from(input.subarray(moovBox.start, moovBox.start + moovBox.size)); // copia editable
  // Todo lo que estaba antes de moov y después de la primera mdat se desplaza moov.size bytes hacia adelante
  if (!patchChunkOffsets(moov, moovBox.size)) return { status: 'unsupported', buffer: input, reason: 'Los offsets no caben en stco de 32 bits' };
  // Nuevo orden: cajas antes de la primera mdat (ftyp, free…), moov, y el resto sin moov
  const firstMdat = top[mdatIdx]!;
  const head = top.filter((b, i) => i < mdatIdx);
  const tail = top.filter((b, i) => i >= mdatIdx && i !== moovIdx);
  // Sólo es correcto si moov estaba DESPUÉS de todas las mdat cuyos datos referencia (caso Blender/FFmpeg)
  if (tail.some((b) => b.start > moovBox.start && b.type === 'mdat')) return { status: 'unsupported', buffer: input, reason: 'mdat después de moov' };
  const parts = [...head.map((b) => input.subarray(b.start, b.start + b.size)), moov, ...tail.map((b) => input.subarray(b.start, b.start + b.size))];
  const out = Buffer.concat(parts);
  if (out.length !== input.length) throw new Error('faststart: tamaño inesperado');
  void firstMdat;
  return { status: 'fixed', buffer: out, movedBytes: moovBox.size };
}

/** true si `moov` va antes de `mdat` (o no se puede determinar). */
export function isFaststart(input: Buffer): boolean {
  try {
    const top = readBoxes(input, 0, input.length);
    const m = top.findIndex((b) => b.type === 'moov');
    const d = top.findIndex((b) => b.type === 'mdat');
    return m < 0 || d < 0 || m < d;
  } catch { return true; }
}

/** Offsets de fragmentos (para pruebas: comprobar que apuntan a los mismos bytes tras el cambio). */
export function chunkOffsets(input: Buffer): number[] {
  const top = readBoxes(input, 0, input.length);
  const moovBox = top.find((b) => b.type === 'moov');
  if (!moovBox) return [];
  const moov = input.subarray(moovBox.start, moovBox.start + moovBox.size);
  const out: number[] = [];
  const walk = (start: number, end: number) => {
    for (const b of readBoxes(moov, start, end)) {
      const body = b.start + b.headerSize;
      if (CONTAINERS.has(b.type)) walk(body, b.start + b.size);
      else if (b.type === 'stco' || b.type === 'co64') {
        const count = moov.readUInt32BE(body + 4);
        for (let i = 0; i < count; i++) out.push(b.type === 'co64' ? Number(moov.readBigUInt64BE(body + 8 + i * 8)) : moov.readUInt32BE(body + 8 + i * 4));
      }
    }
  };
  walk(0, moov.length);
  return out;
}
