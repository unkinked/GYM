import { Capacitor, registerPlugin } from '@capacitor/core';

export interface PinnedCaInfo {
  pinned: boolean;
  origin?: string;
  caSha256?: string | null;
  certSha256?: string | null;
}

export interface PinnedFetchResult {
  status: number;
  headers: Record<string, string>;
  body?: string;
  bodyBase64?: string;
}

interface TrueGymSecurityPluginInterface {
  setSecret(opts: { key: string; value: string }): Promise<{ ok: boolean; backedBy: string }>;
  getSecret(opts: { key: string }): Promise<{ value: string | null; backedBy: string }>;
  removeSecret(opts: { key: string }): Promise<{ ok: boolean }>;
  pinCaAndVerify(opts: {
    baseUrl: string;
    expectedCaSha256: string;
  }): Promise<{ ok: boolean; origin: string; caSha256: string; certSha256: string }>;
  getPinnedCa(opts: { baseUrl: string }): Promise<PinnedCaInfo>;
  clearPinnedCa(opts: { baseUrl?: string }): Promise<{ ok: boolean }>;
  pinnedFetch(opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    responseType?: 'text' | 'base64';
  }): Promise<PinnedFetchResult>;
}

const TrueGymSecurity = registerPlugin<TrueGymSecurityPluginInterface>('TrueGymSecurity');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function normalizeFingerprint(fp: string | null | undefined): string {
  return (fp ?? '').trim().replace(/-/g, ':').toUpperCase();
}

/**
 * Calcula la huella SHA-256 (formato AA:BB:...) de un certificado X.509 en formato PEM.
 * Permite verificar fuera de banda GET /api/v1/server/ca.pem contra tls.caSha256 del QR
 * tanto en Android nativo como en pruebas automatizadas Node/WebCrypto.
 */
export async function computePemCertSha256Colon(pem: string): Promise<string | null> {
  const match = pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/);
  if (!match) return null;
  const b64 = match[1].replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', bytes.buffer);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Política estricta de transporte de credenciales:
 * - En Android físico, NUNCA permite enviar tokens ni códigos de vinculación por HTTP plano.
 * - Solo permite HTTP en entorno de desarrollo/pruebas local (localhost/127.0.0.1 fuera de Android).
 */
export function assertSecureTransportForCredentials(
  url: string,
  options: { isNative?: boolean } = {},
): void {
  const native = options.isNative ?? isNativeAndroid();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('URL de servidor inválida.');
  }
  if (parsed.protocol === 'https:') return;
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (native || !isLoopback) {
    throw new Error(
      'Por seguridad, TRUE Gym no transmite credenciales ni tokens por HTTP sin cifrar. Usa HTTPS con la CA local verificada por QR.',
    );
  }
}

export const nativeSecurity = {
  async setSecret(key: string, value: string): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      await TrueGymSecurity.setSecret({ key, value });
      return true;
    } catch {
      return false;
    }
  },

  async getSecret(key: string): Promise<string | null | undefined> {
    if (!isNativeAndroid()) return undefined;
    try {
      const res = await TrueGymSecurity.getSecret({ key });
      return res.value ?? null;
    } catch {
      return undefined;
    }
  },

  async removeSecret(key: string): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      await TrueGymSecurity.removeSecret({ key });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Fija y verifica la CA local del PC contra la huella caSha256 del QR antes de cualquier intercambio autenticado.
   */
  async pinCaAndVerify(
    baseUrl: string,
    expectedCaSha256: string,
  ): Promise<{ ok: boolean; caSha256: string; certSha256?: string }> {
    const cleanExpected = normalizeFingerprint(expectedCaSha256);
    if (!cleanExpected) {
      throw new Error('Falta la huella SHA-256 de la CA del servidor.');
    }
    if (isNativeAndroid()) {
      const res = await TrueGymSecurity.pinCaAndVerify({
        baseUrl,
        expectedCaSha256: cleanExpected,
      });
      return { ok: res.ok, caSha256: res.caSha256, certSha256: res.certSha256 };
    }
    // En navegador/pruebas: descargar /server/ca.pem y verificar su huella SHA-256 DER contra el QR
    const cleanBase = baseUrl.trim().replace(/\/+$/, '');
    const resp = await fetch(`${cleanBase}/server/ca.pem`, { method: 'GET' });
    if (!resp.ok) {
      throw new Error(`No se pudo obtener la CA pública del servidor (HTTP ${resp.status}).`);
    }
    const pem = await resp.text();
    const computed = await computePemCertSha256Colon(pem);
    if (!computed || computed !== cleanExpected) {
      throw new Error(
        'Servidor no verificado: el certificado CA descargado no coincide con la huella SHA-256 del código QR.',
      );
    }
    return { ok: true, caSha256: computed };
  },

  async getPinnedCa(baseUrl: string): Promise<PinnedCaInfo> {
    if (!isNativeAndroid()) return { pinned: false };
    try {
      return await TrueGymSecurity.getPinnedCa({ baseUrl });
    } catch {
      return { pinned: false };
    }
  },

  async clearPinnedCa(baseUrl?: string): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await TrueGymSecurity.clearPinnedCa({ baseUrl });
    } catch {
      // noop
    }
  },

  async hasPinnedHttpsFor(url: string): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    if (!url.toLowerCase().startsWith('https://')) return false;
    const info = await this.getPinnedCa(url);
    return info.pinned;
  },

  async pinnedFetch(opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    responseType?: 'text' | 'base64';
  }): Promise<PinnedFetchResult> {
    return TrueGymSecurity.pinnedFetch(opts);
  },
};
