import { Capacitor } from '@capacitor/core';

export interface ParsedQrPairingPayload {
  serverUrl: string;
  remoteUrl: string | null;
  pairingCode: string;
  serverId: string | null;
  serverName: string | null;
  expiresAt: string | null;
  fingerprint: string | null;
  caSha256: string | null;
  certSha256: string | null;
  connectionKind: 'lan' | 'remote' | 'localhost';
}

export type QrValidationResult =
  | { ok: true; payload: ParsedQrPairingPayload }
  | { ok: false; error: string };

const PRIVATE_IP_RE =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)$/i;

export function classifyServerUrl(rawUrl: string): 'lan' | 'remote' | 'localhost' {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return 'localhost';
    if (PRIVATE_IP_RE.test(host)) return 'lan';
    return 'remote';
  } catch {
    return 'remote';
  }
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/v1')) return trimmed;
  return `${trimmed}/api/v1`;
}

/**
 * Valida una URL de servidor recibida por QR o escrita manualmente.
 * - Solo acepta http:// o https://.
 * - Rechaza localhost/127.0.0.1 cuando se ejecuta en Android físico (nunca apunta al PC).
 * - Rechaza credenciales embebidas en URL y esquemas inseguros.
 */
export function validateServerUrl(
  rawUrl: string,
  options: { isNativeAndroid?: boolean } = {},
): { ok: true; normalizedUrl: string; connectionKind: 'lan' | 'remote' | 'localhost' } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'Introduce la dirección del servidor de tu PC.' };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Dirección inválida. Debe empezar por https://, por ejemplo https://mi-pc.ejemplo.ts.net',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Solo se permiten direcciones HTTP o HTTPS válidas.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Por seguridad, la URL no debe incluir contraseñas incrustadas.' };
  }

  const kind = classifyServerUrl(parsed.toString());
  const native = options.isNativeAndroid ?? Capacitor.isNativePlatform();
  if (native && kind === 'localhost') {
    return {
      ok: false,
      error:
        'En un teléfono Android, localhost apunta al propio teléfono y no a tu PC. Usa la dirección HTTPS LAN de tu PC (ej. https://192.168.x.x:3443/api/v1).',
    };
  }
  if (native && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error:
        'Por seguridad, Android exige HTTPS con la CA local verificada por QR (puerto 3443). No se permiten credenciales por HTTP sin cifrar.',
    };
  }

  const normalizedUrl = normalizeApiBaseUrl(parsed.toString());
  return { ok: true, normalizedUrl, connectionKind: kind };
}

/**
 * Parsea y valida el contenido de un código QR generado por el panel de TRUE Gym en el PC.
 * Soporta:
 * 1) JSON estructurado: { url|apiUrl|serverUrl, pairingCode|code, serverName?, fingerprint? }
 * 2) Deep-link: truegym://pair?url=...&code=...&name=...
 * 3) URL HTTPS/HTTP con query ?code=XXXX-YYYY
 */
export function parseQrPairingPayload(
  rawText: string,
  options: { isNativeAndroid?: boolean } = {},
): QrValidationResult {
  const input = rawText.trim();
  if (!input) return { ok: false, error: 'El código QR está vacío.' };

  let rawUrl = '';
  let remoteUrl: string | null = null;
  let pairingCode = '';
  let serverId: string | null = null;
  let serverName: string | null = null;
  let expiresAt: string | null = null;
  let fingerprint: string | null = null;
  let caSha256: string | null = null;
  let certSha256: string | null = null;

  if (input.startsWith('{')) {
    try {
      const obj = JSON.parse(input) as Record<string, unknown>;
      // Contrato RC3 v1.2.0: {"t":"truegym-pair","v":1,"serverId":...,"name":...,"urls":{"lan":...,"remote":...},"code":...,"exp":...,"tls":{"caSha256":...,"certSha256":...}}
      if (obj.t !== undefined && obj.t !== 'truegym-pair') {
        return {
          ok: false,
          error: 'Este código QR no pertenece a TRUE Gym.',
        };
      }
      if (typeof obj.v === 'number' && obj.v > 1) {
        return {
          ok: false,
          error: 'Actualiza la app TRUE Gym para escanear esta versión de QR.',
        };
      }
      if (typeof obj.exp === 'string') {
        expiresAt = obj.exp;
        const expMs = Date.parse(obj.exp);
        if (Number.isFinite(expMs) && expMs < Date.now()) {
          return {
            ok: false,
            error: 'El código QR ha caducado. Genera uno nuevo en el panel de tu PC.',
          };
        }
      }

      const urls =
        obj.urls && typeof obj.urls === 'object' ? (obj.urls as Record<string, unknown>) : null;
      if (urls) {
        const lan = typeof urls.lan === 'string' && urls.lan.trim() ? urls.lan.trim() : null;
        const remote =
          typeof urls.remote === 'string' && urls.remote.trim() ? urls.remote.trim() : null;
        const local =
          typeof urls.local === 'string' && urls.local.trim() ? urls.local.trim() : null;
        rawUrl = lan ?? remote ?? local ?? '';
        remoteUrl = remote;
      } else {
        rawUrl = String(obj.url ?? obj.apiUrl ?? obj.serverUrl ?? '').trim();
      }

      serverId = typeof obj.serverId === 'string' && obj.serverId.trim() ? obj.serverId.trim() : null;
      pairingCode = String(obj.pairingCode ?? obj.code ?? '').trim().toUpperCase();
      serverName = obj.serverName || obj.name ? String(obj.serverName ?? obj.name) : null;

      const tls =
        obj.tls && typeof obj.tls === 'object' ? (obj.tls as Record<string, unknown>) : null;
      caSha256 = typeof tls?.caSha256 === 'string' ? tls.caSha256 : null;
      certSha256 = typeof tls?.certSha256 === 'string' ? tls.certSha256 : null;
      fingerprint =
        caSha256 ?? certSha256 ?? (obj.fingerprint ? String(obj.fingerprint) : null);
    } catch {
      return { ok: false, error: 'El QR no contiene un JSON válido de TRUE Gym.' };
    }
  } else if (input.toLowerCase().startsWith('truegym://')) {
    try {
      const u = new URL(input);
      rawUrl = (u.searchParams.get('url') ?? u.searchParams.get('apiUrl') ?? '').trim();
      pairingCode = (u.searchParams.get('code') ?? u.searchParams.get('pairingCode') ?? '')
        .trim()
        .toUpperCase();
      serverName = u.searchParams.get('name') ?? u.searchParams.get('serverName');
      serverId = u.searchParams.get('serverId');
      fingerprint = u.searchParams.get('fp') ?? u.searchParams.get('fingerprint');
    } catch {
      return { ok: false, error: 'Enlace truegym:// mal formado.' };
    }
  } else if (/^https?:\/\//i.test(input)) {
    try {
      const u = new URL(input);
      pairingCode = (u.searchParams.get('code') ?? u.searchParams.get('pairingCode') ?? '')
        .trim()
        .toUpperCase();
      u.searchParams.delete('code');
      u.searchParams.delete('pairingCode');
      rawUrl = u.toString();
    } catch {
      return { ok: false, error: 'URL de QR no válida.' };
    }
  } else {
    return {
      ok: false,
      error: 'Código QR no reconocido. Escanea el QR de "Vincular dispositivo" en el panel de tu PC.',
    };
  }

  const urlCheck = validateServerUrl(rawUrl, options);
  if (!urlCheck.ok) return urlCheck;

  if (!pairingCode || pairingCode.length < 4) {
    return { ok: false, error: 'El QR no incluye un código de vinculación válido.' };
  }

  return {
    ok: true,
    payload: {
      serverUrl: urlCheck.normalizedUrl,
      remoteUrl: remoteUrl ? normalizeApiBaseUrl(remoteUrl) : null,
      pairingCode,
      serverId,
      serverName,
      expiresAt,
      fingerprint,
      caSha256,
      certSha256,
      connectionKind: urlCheck.connectionKind,
    },
  };
}
