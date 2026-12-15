import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import {
  findExerciseMedia,
  findWarmupMedia,
  getBundledMediaStats,
  type MediaManifestEntry,
} from '@/data/mediaManifest';
import { apiClient } from './apiClient';
import { decodeBase64ToArrayBuffer, isNativeAndroid, nativeSecurity } from './nativeSecurity';
import { storageService } from './storageService';

export type MediaQuality = 'sd' | 'hd';

export interface MediaPreferences {
  autoPlayDemos: boolean;
  wifiOnlyDownloads: boolean;
  autoDownloadOnPcConnect: boolean;
  allowMobileDataExplicit: boolean;
  preferredQuality: MediaQuality;
}

export interface DownloadedMediaItem {
  id: string;
  targetKind: 'exercise' | 'warmup' | 'cooldown' | 'shared';
  assetType?: 'rendered_video' | 'animation' | 'avatar' | 'skeleton' | 'equipment' | 'texture' | 'material' | 'thumbnail';
  exerciseId?: string;
  movementSlug?: string;
  title: string;
  /** Ruta nativa relativa en Directory.Data (Android) o clave de Cache API (Web). */
  storagePath: string;
  /** URI reproducible en WebView (Capacitor.convertFileSrc en Android o URL cacheada). */
  playableUri: string;
  contentType: 'video_mp4' | 'video_webm' | 'phase_sequence' | 'model_glb';
  sizeBytes: number;
  quality: MediaQuality;
  sha256: string | null;
  author?: string | null;
  license?: string | null;
  attribution?: string | null;
  sourceUrl?: string | null;
  downloadedAt: string;
  version: number;
}

export interface RemoteMediaPack {
  id: string;
  name: string;
  description: string;
  quality: MediaQuality;
  itemCount: number;
  totalBytes: number;
  updatedAt: string;
}

export interface RemoteMediaCatalogItem {
  id: string;
  targetKind: 'exercise' | 'warmup' | 'cooldown' | 'shared';
  assetType?: 'rendered_video' | 'animation' | 'avatar' | 'skeleton' | 'equipment' | 'texture' | 'material' | 'thumbnail';
  exerciseId?: string | null;
  movementSlug?: string | null;
  title?: string;
  contentType: 'video/mp4' | 'video/webm' | 'image/webp' | 'model/gltf-binary';
  angle?: 'front_3_4' | 'rear_3_4' | 'side' | 'front' | 'three_quarter' | 'back' | 'top' | 'orbit';
  quality: MediaQuality;
  resolution?: string;
  durationSeconds?: number;
  sizeBytes: number;
  sha256?: string | null;
  version: number;
  published?: boolean;
  author?: string;
  license?: string;
  attribution?: string | null;
  sourceUrl?: string | null;
  url: string;
  thumbnailUrl?: string | null;
}

export interface RemoteMediaManifest {
  available: boolean;
  manifestVersion: number;
  packs: RemoteMediaPack[];
  items: RemoteMediaCatalogItem[];
  fetchedAt: string;
  error?: string | null;
}

export interface DownloadQueueState {
  status: 'idle' | 'downloading' | 'paused' | 'completed' | 'cancelled' | 'error';
  totalItems: number;
  completedItems: number;
  failedItems: number;
  currentTitle: string | null;
  bytesDownloaded: number;
  totalBytes: number;
  lastError: string | null;
}

const PREFS_KEY = 'tg_media_preferences';
const CACHE_INDEX_KEY = 'tg_media_downloaded_index';
const LAST_MANIFEST_SYNC_KEY = 'tg_media_last_manifest_sync';
const CACHE_NAME = 'true-gym-media-v2';
const NATIVE_MEDIA_DIR = 'truegym-media';

export const DEFAULT_MEDIA_PREFERENCES: MediaPreferences = {
  autoPlayDemos: true,
  wifiOnlyDownloads: true,
  autoDownloadOnPcConnect: false,
  allowMobileDataExplicit: false,
  preferredQuality: 'sd',
};

/** Tamaño real de la anatomía base 3D empaquetada (front + back + side WebP). */
export const BUNDLED_ANATOMY_BYTES = 51382 + 43664 + 25486;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

class MediaService {
  private activePlayerId: string | null = null;
  private stopListeners = new Map<string, () => void>();
  private downloadedCache = new Map<string, DownloadedMediaItem>();
  private queueState: DownloadQueueState = {
    status: 'idle',
    totalItems: 0,
    completedItems: 0,
    failedItems: 0,
    currentTitle: null,
    bytesDownloaded: 0,
    totalBytes: 0,
    lastError: null,
  };
  private queueListeners = new Set<(s: DownloadQueueState) => void>();
  private pauseRequested = false;
  private cancelRequested = false;
  /** Búferes parciales para reanudar descargas interrumpidas vía Range + If-Range (RC3 §5.3). */
  private partialDownloads = new Map<string, { sha256: string | null; bytes: Uint8Array }>();

  /** Garantiza que nunca haya dos demostraciones reproduciéndose simultáneamente. */
  claimPlayback(playerId: string, onForcePause: () => void): void {
    if (this.activePlayerId && this.activePlayerId !== playerId) {
      const prevPause = this.stopListeners.get(this.activePlayerId);
      if (prevPause) prevPause();
    }
    this.activePlayerId = playerId;
    this.stopListeners.set(playerId, onForcePause);
  }

  releasePlayback(playerId: string): void {
    this.stopListeners.delete(playerId);
    if (this.activePlayerId === playerId) {
      this.activePlayerId = null;
    }
  }

  subscribeQueue(listener: (s: DownloadQueueState) => void): () => void {
    this.queueListeners.add(listener);
    listener(this.queueState);
    return () => {
      this.queueListeners.delete(listener);
    };
  }

  private emitQueue(patch: Partial<DownloadQueueState>) {
    this.queueState = { ...this.queueState, ...patch };
    this.queueListeners.forEach((fn) => fn(this.queueState));
  }

  pauseQueue(): void {
    this.pauseRequested = true;
    if (this.queueState.status === 'downloading') {
      this.emitQueue({ status: 'paused' });
    }
  }

  resumeQueue(): void {
    this.pauseRequested = false;
    if (this.queueState.status === 'paused') {
      this.emitQueue({ status: 'downloading' });
    }
  }

  cancelQueue(): void {
    this.cancelRequested = true;
    this.pauseRequested = false;
    this.emitQueue({ status: 'cancelled', currentTitle: null });
  }

  async getPreferences(): Promise<MediaPreferences> {
    try {
      const { value } = await Preferences.get({ key: PREFS_KEY });
      if (!value) return DEFAULT_MEDIA_PREFERENCES;
      return { ...DEFAULT_MEDIA_PREFERENCES, ...(JSON.parse(value) as Partial<MediaPreferences>) };
    } catch {
      return DEFAULT_MEDIA_PREFERENCES;
    }
  }

  async savePreferences(patch: Partial<MediaPreferences>): Promise<MediaPreferences> {
    const next = { ...(await this.getPreferences()), ...patch };
    await Preferences.set({ key: PREFS_KEY, value: JSON.stringify(next) });
    return next;
  }

  async listDownloadedItems(): Promise<DownloadedMediaItem[]> {
    try {
      const { value } = await Preferences.get({ key: CACHE_INDEX_KEY });
      const items: DownloadedMediaItem[] = value ? (JSON.parse(value) as DownloadedMediaItem[]) : [];
      this.downloadedCache.clear();
      items.forEach((it) => {
        if (it.exerciseId) this.downloadedCache.set(`ex:${it.exerciseId}`, it);
        if (it.movementSlug) this.downloadedCache.set(`mv:${it.movementSlug}`, it);
        this.downloadedCache.set(`id:${it.id}`, it);
      });
      return items;
    } catch {
      return [];
    }
  }

  async getConnectionInfo(): Promise<{
    connected: boolean;
    type: 'wifi' | 'cellular' | 'none' | 'unknown';
    label: string;
  }> {
    try {
      const status = await Network.getStatus();
      if (!status.connected) return { connected: false, type: 'none', label: 'Sin conexión' };
      if (status.connectionType === 'wifi') return { connected: true, type: 'wifi', label: 'Wi-Fi' };
      if (status.connectionType === 'cellular') {
        return { connected: true, type: 'cellular', label: 'Datos móviles' };
      }
      return { connected: true, type: 'unknown', label: 'Conectado' };
    } catch {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { connected: false, type: 'none', label: 'Sin conexión' };
      }
      return { connected: true, type: 'wifi', label: 'Red local' };
    }
  }

  async canDownloadNow(explicitMobileConsent = false): Promise<{ allowed: boolean; reason: string | null }> {
    const [prefs, net] = await Promise.all([this.getPreferences(), this.getConnectionInfo()]);
    if (!net.connected) {
      return { allowed: false, reason: 'Sin conexión a internet. La app continúa 100 % offline.' };
    }
    if (
      net.type === 'cellular' &&
      prefs.wifiOnlyDownloads &&
      !prefs.allowMobileDataExplicit &&
      !explicitMobileConsent
    ) {
      return {
        allowed: false,
        reason: 'Descarga bloqueada en datos móviles: activa Wi-Fi o autoriza datos móviles.',
      };
    }
    return { allowed: true, reason: null };
  }

  async getEstimatedFreeBytes(): Promise<number | null> {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (typeof est.quota === 'number' && typeof est.usage === 'number') {
          return Math.max(0, est.quota - est.usage);
        }
      }
    } catch {
      // Ignorar si no soportado
    }
    return null;
  }

  /**
   * Consulta el manifiesto multimedia real del PC personal (GET /api/v1/media/manifest).
   * Nunca inventa videos: si el servidor no expone aún el endpoint multimedia devuelve available: false.
   */
  async fetchServerMediaManifest(): Promise<RemoteMediaManifest> {
    const fetchedAt = new Date().toISOString();
    const [settings, tokens] = await Promise.all([
      storageService.getSettings(),
      storageService.getAuthTokens(),
    ]);
    if (!tokens || !settings.serverUrl) {
      return {
        available: false,
        manifestVersion: 0,
        packs: [],
        items: [],
        fetchedAt,
        error: 'Vincula tu PC para consultar la biblioteca de videos del servidor.',
      };
    }
    const base = settings.serverUrl.replace(/\/+$/, '');
    try {
      let status = 0;
      let rawText = '';
      if (isNativeAndroid() && base.toLowerCase().startsWith('https://') && (await nativeSecurity.hasPinnedHttpsFor(base))) {
        const res = await nativeSecurity.pinnedFetch({
          url: `${base}/media/manifest`,
          method: 'GET',
          headers: { Authorization: `Bearer ${tokens.accessToken}` },
          timeoutMs: 7000,
          responseType: 'text',
        });
        status = res.status;
        rawText = res.body ?? '';
      } else {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(`${base}/media/manifest`, {
          headers: { Authorization: `Bearer ${tokens.accessToken}` },
          signal: controller.signal,
        });
        clearTimeout(t);
        status = res.status;
        rawText = await res.text();
      }

      if (status === 404) {
        return {
          available: false,
          manifestVersion: 0,
          packs: [],
          items: [],
          fetchedAt,
          error: 'Tu PC conectado aún no tiene publicado el endpoint /media/manifest (RC3 pendiente en servidor).',
        };
      }
      if (status < 200 || status >= 300) {
        return {
          available: false,
          manifestVersion: 0,
          packs: [],
          items: [],
          fetchedAt,
          error: `Error al consultar el catálogo multimedia del PC (HTTP ${status}).`,
        };
      }

      const json = (rawText ? JSON.parse(rawText) : {}) as {
        data?: { manifestVersion?: number; packs?: RemoteMediaPack[]; items?: RemoteMediaCatalogItem[] };
      };
      // Respetar siempre la regla del contrato: solo recursos publicados
      const publishedItems = (json.data?.items ?? []).filter((it) => it.published !== false);
      await Preferences.set({ key: LAST_MANIFEST_SYNC_KEY, value: fetchedAt });
      return {
        available: true,
        manifestVersion: json.data?.manifestVersion ?? 1,
        packs: json.data?.packs ?? [],
        items: publishedItems,
        fetchedAt,
        error: null,
      };
    } catch {
      return {
        available: false,
        manifestVersion: 0,
        packs: [],
        items: [],
        fetchedAt,
        error: 'PC no disponible en la red en este momento.',
      };
    }
  }

  /**
   * Consulta POST /api/v1/media/download-plan pasando los archivos locales ya descargados (have)
   * para reutilizar dependencias por SHA-256 (keep), descargar dependencias compartidas una sola vez
   * y preferir el vídeo prerenderizado si falta una dependencia 3D obligatoria.
   */
  async buildServerDownloadPlan(
    scope: 'routine' | 'day' | 'week' | 'warmups' | 'favorites' | 'exercises' | 'missing' | 'updated' | 'all',
    opts: {
      routineDayId?: string | null;
      exerciseIds?: string[];
      includeWarmups?: boolean;
      assetTypes?: Array<'avatar' | 'skeleton' | 'equipment' | 'animation' | 'rendered_video' | 'thumbnail'>;
    } = {},
  ): Promise<{
    itemsToDownload: RemoteMediaCatalogItem[];
    keptCount: number;
    downloadBytes: number;
    lanPreferred: boolean;
    unavailableDependenciesCount: number;
  }> {
    const [prefs, existing] = await Promise.all([
      this.getPreferences(),
      this.listDownloadedItems(),
    ]);
    // Sin visor 3D GLB en el APK actual, pedir solo vídeos prerenderizados y miniaturas
    // (evita descargar el avatar Draco de ~10 MB que aún no se reproduce en el teléfono).
    const requestedAssetTypes = opts.assetTypes ?? ['rendered_video', 'thumbnail'];
    const plan = await apiClient.createMediaDownloadPlan({
      scope,
      routineDayId: opts.routineDayId ?? null,
      exerciseIds: opts.exerciseIds,
      quality: prefs.preferredQuality,
      assetTypes: requestedAssetTypes,
      include: { warmups: opts.includeWarmups ?? true },
      have: existing.map((d) => ({ id: d.id, sha256: d.sha256, version: d.version })),
    });

    const blockedIds = new Set((plan.unavailableDependencies ?? []).map((u) => u.assetId));
    const itemsToDownload: RemoteMediaCatalogItem[] = [];
    for (const item of plan.items) {
      if (item.action === 'keep') continue;
      // Si falta una dependencia 3D obligatoria, omitir la animación 3D y mantener el vídeo prerenderizado
      if (blockedIds.has(item.id) && item.assetType === 'animation') continue;
      const inferredMime: RemoteMediaCatalogItem['contentType'] =
        item.contentType === 'video/mp4' || item.format === 'mp4'
          ? 'video/mp4'
          : item.contentType === 'video/webm' || item.format === 'webm'
            ? 'video/webm'
            : item.contentType === 'model/gltf-binary' || item.format === 'glb'
              ? 'model/gltf-binary'
              : 'image/webp';
      itemsToDownload.push({
        id: item.id,
        targetKind: item.exerciseId
          ? 'exercise'
          : item.movementSlug
            ? 'warmup'
            : 'shared',
        assetType: item.assetType as RemoteMediaCatalogItem['assetType'],
        exerciseId: item.exerciseId,
        movementSlug: item.movementSlug,
        title: item.title,
        contentType: inferredMime,
        quality: prefs.preferredQuality,
        sizeBytes: item.sizeBytes ?? 0,
        sha256: item.sha256,
        version: item.version,
        url: item.url,
        thumbnailUrl: item.thumbnailUrl,
      });
    }

    return {
      itemsToDownload,
      keptCount: plan.counts.keep,
      downloadBytes: plan.downloadBytes,
      lanPreferred: plan.lanPreferred,
      unavailableDependenciesCount: plan.unavailableDependencies?.length ?? 0,
    };
  }

  /**
   * Descarga y verifica (SHA-256 + versión) un archivo multimedia con reanudación Range + If-Range
   * y almacenamiento persistente Android (`Directory.Data/truegym-media/`) o Cache API en web.
   */
  async downloadRemoteItem(
    remote: RemoteMediaCatalogItem,
    opts: { explicitMobileConsent?: boolean; allowRetryOnHashMismatch?: boolean } = {},
  ): Promise<{ ok: boolean; reason?: string; item?: DownloadedMediaItem; resumed?: boolean }> {
    const existing = await this.listDownloadedItems();
    // Reutilizar por SHA-256 (prioritario) o por id+versión
    const already = existing.find(
      (x) =>
        x.id === remote.id &&
        ((remote.sha256 && x.sha256 && x.sha256.toLowerCase() === remote.sha256.toLowerCase()) ||
          x.version === remote.version),
    );
    if (already) return { ok: true, reason: 'already_cached', item: already };

    const gate = await this.canDownloadNow(opts.explicitMobileConsent);
    if (!gate.allowed) return { ok: false, reason: gate.reason ?? 'Descarga no permitida.' };

    const [settings, tokens] = await Promise.all([
      storageService.getSettings(),
      storageService.getAuthTokens(),
    ]);
    const base = settings.serverUrl.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
    const fullUrl = remote.url.startsWith('http')
      ? remote.url
      : `${base}${remote.url.startsWith('/') ? remote.url : `/${remote.url}`}`;

    try {
      const headers: Record<string, string> = {};
      if (tokens?.accessToken) headers.Authorization = `Bearer ${tokens.accessToken}`;

      // Reanudación Range + If-Range si existe una descarga parcial previa
      const partial = this.partialDownloads.get(remote.id);
      let resumed = false;
      if (partial && partial.bytes.byteLength > 0) {
        headers.Range = `bytes=${partial.bytes.byteLength}-`;
        if (partial.sha256) headers['If-Range'] = `"${partial.sha256}"`;
      }

      let status = 0;
      let chunkBytes: Uint8Array;
      if (
        isNativeAndroid() &&
        fullUrl.toLowerCase().startsWith('https://') &&
        (await nativeSecurity.hasPinnedHttpsFor(fullUrl))
      ) {
        const res = await nativeSecurity.pinnedFetch({
          url: fullUrl,
          method: 'GET',
          headers,
          timeoutMs: 30000,
          responseType: 'base64',
        });
        status = res.status;
        chunkBytes = new Uint8Array(decodeBase64ToArrayBuffer(res.bodyBase64 ?? ''));
      } else {
        const res = await fetch(fullUrl, { headers });
        status = res.status;
        chunkBytes = new Uint8Array(await res.arrayBuffer());
      }

      if (status !== 200 && status !== 206) {
        return { ok: false, reason: `HTTP ${status} al descargar recurso.` };
      }

      let finalBytes: Uint8Array;
      if (status === 206 && partial && partial.bytes.byteLength > 0) {
        resumed = true;
        finalBytes = new Uint8Array(partial.bytes.byteLength + chunkBytes.byteLength);
        finalBytes.set(partial.bytes, 0);
        finalBytes.set(chunkBytes, partial.bytes.byteLength);
      } else {
        finalBytes = chunkBytes;
      }

      // Si el servidor devolvió una respuesta incompleta menor al tamaño esperado, guardar parcial para reanudar
      if (remote.sizeBytes > 0 && finalBytes.byteLength < remote.sizeBytes) {
        this.partialDownloads.set(remote.id, {
          sha256: remote.sha256 ?? null,
          bytes: finalBytes,
        });
        return { ok: false, reason: 'Descarga interrumpida; lista para reanudar con Range.' };
      }

      const copied = new Uint8Array(finalBytes.byteLength);
      copied.set(finalBytes);
      const buffer: ArrayBuffer = copied.buffer;
      const computedSha = await computeSha256Hex(buffer);
      if (remote.sha256 && computedSha && computedSha.toLowerCase() !== remote.sha256.toLowerCase()) {
        this.partialDownloads.delete(remote.id);
        // Contrato RC3 §5.3: si SHA-256 falla, descartar y reintentar una vez
        if (opts.allowRetryOnHashMismatch !== false) {
          return this.downloadRemoteItem(remote, {
            ...opts,
            allowRetryOnHashMismatch: false,
          });
        }
        return { ok: false, reason: 'Integridad SHA-256 inválida: archivo descartado.' };
      }
      this.partialDownloads.delete(remote.id);

      const ext =
        remote.contentType === 'video/mp4'
          ? 'mp4'
          : remote.contentType === 'video/webm'
            ? 'webm'
            : remote.contentType === 'model/gltf-binary'
              ? 'glb'
              : 'webp';
      const safeName = remote.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const storagePath = `${NATIVE_MEDIA_DIR}/${safeName}-v${remote.version}.${ext}`;
      let playableUri = fullUrl;

      if (Capacitor.isNativePlatform()) {
        await Filesystem.writeFile({
          path: storagePath,
          data: arrayBufferToBase64(buffer),
          directory: Directory.Data,
          recursive: true,
        });
        const uriRes = await Filesystem.getUri({
          path: storagePath,
          directory: Directory.Data,
        });
        playableUri = Capacitor.convertFileSrc(uriRes.uri);
      } else if (typeof caches !== 'undefined') {
        const cache = await caches.open(CACHE_NAME);
        const syntheticUrl = `/cached-media/${safeName}-v${remote.version}.${ext}`;
        await cache.put(
          syntheticUrl,
          new Response(buffer, { headers: { 'Content-Type': remote.contentType } }),
        );
        playableUri = syntheticUrl;
      }

      const contentType: DownloadedMediaItem['contentType'] =
        remote.contentType === 'video/mp4'
          ? 'video_mp4'
          : remote.contentType === 'video/webm'
            ? 'video_webm'
            : remote.contentType === 'model/gltf-binary'
              ? 'model_glb'
              : 'phase_sequence';

      const saved: DownloadedMediaItem = {
        id: remote.id,
        targetKind: remote.targetKind,
        assetType: remote.assetType,
        exerciseId: remote.exerciseId ?? undefined,
        movementSlug: remote.movementSlug ?? undefined,
        title: remote.title ?? remote.id,
        storagePath,
        playableUri,
        contentType,
        sizeBytes: buffer.byteLength || remote.sizeBytes,
        quality: remote.quality,
        sha256: computedSha ?? remote.sha256 ?? null,
        author: remote.author ?? null,
        license: remote.license ?? null,
        attribution: remote.attribution ?? null,
        sourceUrl: remote.sourceUrl ?? null,
        downloadedAt: new Date().toISOString(),
        version: remote.version,
      };

      const next = [...existing.filter((x) => x.id !== remote.id), saved];
      await Preferences.set({ key: CACHE_INDEX_KEY, value: JSON.stringify(next) });
      await this.listDownloadedItems();

      // RC3 v1.2.0 §5.2: confirmar descarga verificada al PC (vía apiClient con HTTPS fijado)
      if (saved.sha256 && tokens?.accessToken) {
        try {
          await apiClient.confirmMediaDownloads([{ id: saved.id, sha256: saved.sha256 }]);
        } catch {
          // Confirmación best-effort; el archivo local ya quedó verificado con SHA-256
        }
      }
      return { ok: true, item: saved, resumed };
    } catch {
      return { ok: false, reason: 'Error de red o almacenamiento al descargar el video.' };
    }
  }

  /** Permite sembrar un búfer parcial en pruebas automatizadas de interrupción y reanudación Range. */
  seedPartialDownloadForResume(id: string, bytes: Uint8Array, sha256: string | null): void {
    this.partialDownloads.set(id, { bytes, sha256 });
  }

  /**
   * Descarga por lotes con pausa, reanudación, cancelación y progreso en tiempo real.
   */
  async downloadBatch(
    items: RemoteMediaCatalogItem[],
    opts: { explicitMobileConsent?: boolean } = {},
  ): Promise<{ downloaded: number; failed: number; cancelled: boolean }> {
    this.pauseRequested = false;
    this.cancelRequested = false;
    const totalBytes = items.reduce((s, i) => s + i.sizeBytes, 0);
    this.emitQueue({
      status: 'downloading',
      totalItems: items.length,
      completedItems: 0,
      failedItems: 0,
      currentTitle: items[0]?.title ?? null,
      bytesDownloaded: 0,
      totalBytes,
      lastError: null,
    });

    let downloaded = 0;
    let failed = 0;
    let bytesDownloaded = 0;

    for (const item of items) {
      while (this.pauseRequested && !this.cancelRequested) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (this.cancelRequested) {
        return { downloaded, failed, cancelled: true };
      }

      this.emitQueue({ currentTitle: item.title ?? item.id });
      const res = await this.downloadRemoteItem(item, opts);
      if (res.ok) {
        downloaded++;
        bytesDownloaded += res.item?.sizeBytes ?? item.sizeBytes;
      } else {
        failed++;
        this.emitQueue({ lastError: res.reason ?? 'Error en descarga' });
      }
      this.emitQueue({ completedItems: downloaded, failedItems: failed, bytesDownloaded });
    }

    this.emitQueue({
      status: failed > 0 && downloaded === 0 ? 'error' : 'completed',
      currentTitle: null,
    });
    return { downloaded, failed, cancelled: false };
  }

  async deleteDownloadedItem(id: string): Promise<void> {
    const existing = await this.listDownloadedItems();
    const target = existing.find((x) => x.id === id);
    if (target) {
      if (Capacitor.isNativePlatform()) {
        try {
          await Filesystem.deleteFile({ path: target.storagePath, directory: Directory.Data });
        } catch {
          // Ignorar si ya no existía en disco
        }
      } else if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.delete(target.playableUri);
        } catch {
          // Ignorar
        }
      }
    }
    const next = existing.filter((x) => x.id !== id);
    await Preferences.set({ key: CACHE_INDEX_KEY, value: JSON.stringify(next) });
    await this.listDownloadedItems();
  }

  async clearAllDownloads(): Promise<void> {
    const existing = await this.listDownloadedItems();
    if (Capacitor.isNativePlatform()) {
      for (const item of existing) {
        try {
          await Filesystem.deleteFile({ path: item.storagePath, directory: Directory.Data });
        } catch {
          // Ignorar
        }
      }
    } else if (typeof caches !== 'undefined') {
      try {
        await caches.delete(CACHE_NAME);
      } catch {
        // Ignorar
      }
    }
    await Preferences.remove({ key: CACHE_INDEX_KEY });
    this.downloadedCache.clear();
  }

  async getLastManifestSyncAt(): Promise<string | null> {
    try {
      const { value } = await Preferences.get({ key: LAST_MANIFEST_SYNC_KEY });
      return value ?? null;
    } catch {
      return null;
    }
  }

  async getStorageSummary(): Promise<{
    bundledAnatomyBytes: number;
    bundledMediaBytes: number;
    downloadedBytes: number;
    totalBytes: number;
    freeBytes: number | null;
    downloadedCount: number;
    bundledExerciseSequences: number;
    bundledWarmupSequences: number;
    lastManifestSyncAt: string | null;
  }> {
    const [bundled, downloaded, freeBytes, lastManifestSyncAt] = await Promise.all([
      Promise.resolve(getBundledMediaStats()),
      this.listDownloadedItems(),
      this.getEstimatedFreeBytes(),
      this.getLastManifestSyncAt(),
    ]);
    const downloadedBytes = downloaded.reduce((acc, d) => acc + d.sizeBytes, 0);
    return {
      bundledAnatomyBytes: BUNDLED_ANATOMY_BYTES,
      bundledMediaBytes: bundled.totalBytes,
      downloadedBytes,
      totalBytes: BUNDLED_ANATOMY_BYTES + bundled.totalBytes + downloadedBytes,
      freeBytes,
      downloadedCount: downloaded.length,
      bundledExerciseSequences: bundled.exerciseSequences,
      bundledWarmupSequences: bundled.warmupSequences,
      lastManifestSyncAt,
    };
  }

  /** Resuelve la mejor demostración local disponible (primero video descargado en disco, luego secuencia integrada). */
  resolveExerciseMedia(exerciseId?: string | null): MediaManifestEntry | null {
    if (exerciseId) {
      const dl = this.downloadedCache.get(`ex:${exerciseId}`);
      // Priorizar vídeo prerenderizado (MP4/WebM) descargado localmente; si es GLB sin visor dedicado, caer a secuencia/anatomía
      if (dl && dl.contentType !== 'model_glb') {
        return {
          id: dl.id,
          targetKind: 'exercise',
          exerciseId: dl.exerciseId,
          title: dl.title,
          contentType: dl.contentType,
          uri: dl.playableUri,
          thumbnailUri: findExerciseMedia(exerciseId)?.entry.thumbnailUri ?? '/anatomy/front/male-athletic-front.webp',
          durationSeconds: 6,
          angle: 'front_3_4',
          resolution: dl.quality === 'hd' ? '720p' : '480p',
          sizeBytes: dl.sizeBytes,
          author: dl.author ?? 'Servidor personal TRUE Gym',
          license: dl.license ?? 'Personal-PC',
          attribution: dl.attribution ?? null,
          source: 'downloaded-local',
          sourceUrl: dl.sourceUrl ?? null,
          availability: 'cached_local',
          reviewStatus: 'visual_reviewed',
          version: dl.version,
          integrityHash: dl.sha256,
        };
      }
    }
    return findExerciseMedia(exerciseId)?.entry ?? null;
  }

  resolveWarmupMedia(movementSlug?: string | null): MediaManifestEntry | null {
    if (movementSlug) {
      const dl = this.downloadedCache.get(`mv:${movementSlug}`);
      if (dl && dl.contentType !== 'model_glb') {
        return {
          id: dl.id,
          targetKind: dl.targetKind === 'cooldown' ? 'cooldown' : 'warmup',
          movementSlugs: [movementSlug],
          title: dl.title,
          contentType: dl.contentType,
          uri: dl.playableUri,
          thumbnailUri: findWarmupMedia(movementSlug)?.entry.thumbnailUri ?? '/anatomy/front/male-athletic-front.webp',
          durationSeconds: 6,
          angle: 'front_3_4',
          resolution: dl.quality === 'hd' ? '720p' : '480p',
          sizeBytes: dl.sizeBytes,
          author: dl.author ?? 'Servidor personal TRUE Gym',
          license: dl.license ?? 'Personal-PC',
          attribution: dl.attribution ?? null,
          source: 'downloaded-local',
          sourceUrl: dl.sourceUrl ?? null,
          availability: 'cached_local',
          reviewStatus: 'visual_reviewed',
          version: dl.version,
          integrityHash: dl.sha256,
        };
      }
    }
    return findWarmupMedia(movementSlug)?.entry ?? null;
  }
}

export const mediaService = new MediaService();

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
