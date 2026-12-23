import type {
  ApiError,
  ApiSuccess,
  AuthTokens,
  ImportPreview,
  PairRequest,
  RotationGenerateRequest,
  RotationPlan,
  SyncPullResponse,
  SyncPushRequest,
  SyncPushResponse,
  WeightUnit,
} from '@/types/api';
import { storageService } from './storageService';
import {
  assertSecureTransportForCredentials,
  isNativeAndroid,
  nativeSecurity,
} from './nativeSecurity';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown[];

  constructor(status: number, code: string, message: string, details: unknown[] = []) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function getBaseUrl(): Promise<string> {
  const settings = await storageService.getSettings();
  return settings.serverUrl.replace(/\/+$/, '');
}

async function executeTransport(
  url: string,
  init: { method: string; headers: Headers; body?: string; timeoutMs: number },
): Promise<{ status: number; ok: boolean; text: string }> {
  if (new URL(url).hostname.endsWith('.ngrok-free.app')) {
    init.headers.set('ngrok-skip-browser-warning', 'true');
  }
  if (isNativeAndroid() && url.toLowerCase().startsWith('https://')) {
    const pinned = await nativeSecurity.hasPinnedHttpsFor(url);
    if (pinned) {
      const headerRecord: Record<string, string> = {};
      init.headers.forEach((v, k) => {
        headerRecord[k] = v;
      });
      const res = await nativeSecurity.pinnedFetch({
        url,
        method: init.method,
        headers: headerRecord,
        body: init.body,
        timeoutMs: init.timeoutMs,
        responseType: 'text',
      });
      return {
        status: res.status,
        ok: res.status >= 200 && res.status < 300,
        text: res.body ?? '',
      };
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), init.timeoutMs);
  try {
    const res = await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
    });
    const text = await res.text();
    return { status: res.status, ok: res.ok, text };
  } finally {
    clearTimeout(timeout);
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; timeoutMs?: number; carriesCredentials?: boolean } = {},
): Promise<ApiSuccess<T>> {
  const baseUrl = await getBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const timeoutMs = options.timeoutMs ?? 12000;
  const method = options.method ?? 'GET';
  const bodyStr = typeof options.body === 'string' ? options.body : undefined;

  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && bodyStr) {
    headers.set('Content-Type', 'application/json');
  }

  let tokens = options.skipAuth ? null : await storageService.getAuthTokens();
  if (tokens?.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  // Nunca enviar tokens ni códigos de vinculación/login por HTTP sin cifrar fuera de loopback dev
  if (options.carriesCredentials || headers.has('Authorization')) {
    try {
      assertSecureTransportForCredentials(url);
    } catch (err) {
      throw new ApiClientError(
        0,
        'INSECURE_TRANSPORT',
        err instanceof Error ? err.message : 'Se requiere HTTPS para transmitir credenciales.',
      );
    }
  }

  try {
    let res = await executeTransport(url, { method, headers, body: bodyStr, timeoutMs });

    // Renovación automática de token en 401 si hay refreshToken
    if (res.status === 401 && !options.skipAuth && tokens?.refreshToken) {
      const refreshed = await refreshAuthToken(baseUrl, tokens.refreshToken);
      if (refreshed) {
        tokens = refreshed;
        headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
        res = await executeTransport(url, { method, headers, body: bodyStr, timeoutMs });
      }
    }

    const parsed = res.text ? (JSON.parse(res.text) as ApiSuccess<T> | ApiError) : null;

    if (!res.ok) {
      if (parsed && 'error' in parsed) {
        throw new ApiClientError(
          res.status,
          parsed.error.code,
          parsed.error.message,
          parsed.error.details ?? [],
        );
      }
      throw new ApiClientError(res.status, 'INTERNAL_ERROR', `Error HTTP ${res.status}`);
    }

    return (parsed as ApiSuccess<T>) ?? { data: null as T, meta: {} };
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiClientError(0, 'NETWORK_TIMEOUT', 'Tiempo de espera agotado al conectar con el PC.');
    }
    const msg = err instanceof Error ? err.message : '';
    if (/TLS|certificado|huella|pinned/i.test(msg)) {
      throw new ApiClientError(0, 'TLS_CERT_REJECTED', msg);
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'No se pudo conectar con el servidor del PC. Verifica la URL y que el servidor esté encendido.',
    );
  }
}

async function refreshAuthToken(baseUrl: string, refreshToken: string): Promise<AuthTokens | null> {
  try {
    const refreshUrl = `${baseUrl}/auth/refresh`;
    assertSecureTransportForCredentials(refreshUrl);
    const res = await executeTransport(refreshUrl, {
      method: 'POST',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ refreshToken }),
      timeoutMs: 8000,
    });
    if (!res.ok || !res.text) return null;
    const json = JSON.parse(res.text) as ApiSuccess<AuthTokens>;
    await storageService.setAuthTokens(json.data);
    return json.data;
  } catch {
    return null;
  }
}

export type CoachStatus = { enabled: boolean; configured: boolean; consent: boolean; training?: boolean; available: boolean };
export type ChatTurn = { role: 'user' | 'assistant'; content: string };
export const apiClient = {
  async coachStatus(consent?: boolean) {
    const result = consent === undefined
      ? await request<CoachStatus>('/coach/ai/status', { timeoutMs: 5000 })
      : await request<CoachStatus>('/coach/ai/consent', { method: 'PUT', body: JSON.stringify({ consent, training: consent }) });
    return result.data;
  },

  // Más que la espera del servidor (30 s como máximo): si no, la app se rinde antes que él
  async recommendLoad(exercise: string, input: import('@shared/logic/load-advisor').AdvisorInput) {
    const result = await request<{ source: 'local' | 'ai'; advice: import('@shared/logic/load-advisor').LoadAdvice | null; fallbackReason: string | null }>(
      '/coach/ai/load', { timeoutMs: 35000, method: 'POST', body: JSON.stringify({ exercise, input }) });
    return result.data;
  },

  async askCoach(messages: ChatTurn[], exercise?: string) {
    const result = await request<{ answer: string | null; fallbackReason: string | null }>(
      '/coach/ai/chat', { timeoutMs: 35000, method: 'POST', body: JSON.stringify({ messages, ...(exercise ? { exercise } : {}) }) });
    return result.data;
  },

  async probeServerInfo(
    overrideBaseUrl: string,
    expectedCaSha256?: string | null,
  ): Promise<{
    serverId: string | null;
    name: string | null;
    version: string;
    apiVersion: string;
    surface?: string;
    tls?: { caSha256: string; certSha256: string; validTo: string } | null;
    features?: { media: boolean; initialSync: boolean; remote: boolean };
    serverTime: string;
    timezone?: string;
  }> {
    const clean = overrideBaseUrl.trim().replace(/\/+$/, '');
    try {
      // Si recibimos huella CA fuera de banda (QR) sobre HTTPS, fijar y verificar la CA ANTES de consultar /server/info
      if (expectedCaSha256 && clean.toLowerCase().startsWith('https://')) {
        await nativeSecurity.pinCaAndVerify(clean, expectedCaSha256);
      }

      // RC3 v1.2.0: GET /api/v1/server/info (público, sin datos personales)
      const infoRes = await executeTransport(`${clean}/server/info`, {
        method: 'GET',
        headers: new Headers(),
        timeoutMs: 6000,
      });
      if (infoRes.ok) {
        const parsed = infoRes.text ? (JSON.parse(infoRes.text) as ApiSuccess<any>) : null;
        if (parsed && 'data' in parsed && parsed.data) {
          return {
            serverId: parsed.data.serverId ?? null,
            name: parsed.data.name ?? null,
            version: parsed.data.version ?? '1.2.0',
            apiVersion: parsed.data.apiVersion ?? 'v1',
            surface: parsed.data.surface,
            tls: parsed.data.tls ?? null,
            features: parsed.data.features,
            serverTime: parsed.data.serverTime ?? new Date().toISOString(),
            timezone: parsed.data.timezone,
          };
        }
      }
      // Fallback compatible con servidores v1.1.0 que solo exponen /health
      const health = await this.probeHealth(clean);
      return {
        serverId: null,
        name: null,
        version: health.version,
        apiVersion: health.apiVersion,
        serverTime: health.serverTime,
        timezone: health.timezone,
      };
    } catch (err) {
      if (err instanceof ApiClientError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/TLS|certificado|huella|CA|verificado/i.test(msg)) {
        throw new ApiClientError(0, 'TLS_PIN_MISMATCH', msg);
      }
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'No se pudo verificar la identidad del servidor. Comprueba que tu PC esté encendido y en la misma red Wi-Fi.',
      );
    }
  },

  async probeHealth(overrideBaseUrl: string): Promise<{
    status: string;
    version: string;
    apiVersion: string;
    serverTime: string;
    timezone: string;
  }> {
    const clean = overrideBaseUrl.trim().replace(/\/+$/, '');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(`${clean}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      const text = await res.text();
      const parsed = text ? (JSON.parse(text) as ApiSuccess<any> | ApiError) : null;
      if (!res.ok || !parsed || !('data' in parsed)) {
        throw new ApiClientError(
          res.status,
          'HEALTH_CHECK_FAILED',
          `El servidor no respondió correctamente a /health (HTTP ${res.status}).`,
        );
      }
      return parsed.data;
    } catch (err) {
      if (err instanceof ApiClientError) throw err;
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'No se pudo verificar la identidad del servidor. Comprueba que tu PC esté encendido y en la misma red Wi-Fi.',
      );
    } finally {
      clearTimeout(timeout);
    }
  },

  async health(): Promise<{
    status: string;
    version: string;
    apiVersion: string;
    serverTime: string;
    timezone: string;
  }> {
    const res = await request<{
      status: string;
      version: string;
      apiVersion: string;
      serverTime: string;
      timezone: string;
    }>('/health', { method: 'GET', skipAuth: true, timeoutMs: 5000 });
    return res.data;
  },

  async pair(payload: PairRequest): Promise<AuthTokens> {
    const res = await request<AuthTokens>('/auth/pair', {
      method: 'POST',
      skipAuth: true,
      carriesCredentials: true,
      body: JSON.stringify(payload),
    });
    await storageService.setAuthTokens(res.data);
    await storageService.setFullResync('pair');
    return res.data;
  },

  async signIn(payload: { username: string; password: string; deviceId: string; deviceName: string; platform: string }): Promise<AuthTokens> {
    const res = await request<AuthTokens>('/auth/sign-in', {
      method: 'POST',
      skipAuth: true,
      carriesCredentials: true,
      body: JSON.stringify(payload),
    });
    await storageService.setAuthTokens(res.data);
    await storageService.setFullResync('pair');
    return res.data;
  },

  async login(deviceId: string, password: string): Promise<AuthTokens> {
    const res = await request<AuthTokens>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      carriesCredentials: true,
      body: JSON.stringify({ deviceId, password }),
    });
    await storageService.setAuthTokens(res.data);
    return res.data;
  },

  async logout(): Promise<void> {
    try {
      await request('/auth/logout', { method: 'POST' });
    } catch {
      // PC apagado: el teléfono se desvincula igualmente
    } finally {
      await storageService.setAuthTokens(null);
    }
  },

  async syncPush(payload: SyncPushRequest): Promise<SyncPushResponse> {
    const res = await request<SyncPushResponse>('/sync/push', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async getSyncStatus(): Promise<{
    cursor: string;
    conflictsCount?: number;
    devicesCount?: number;
    serverTime?: string;
    complete?: boolean;
    blocking?: {
      pendingChangesForDevice: number;
      openConflicts: number;
      lastPushRejected: number;
      pendingMediaFiles: number;
    };
    lastPullAt?: string | null;
    lastPushSummary?: {
      applied: number;
      duplicate: number;
      conflict: number;
      rejected: number;
    } | null;
  }> {
    const res = await request<{
      cursor: string;
      conflictsCount?: number;
      devicesCount?: number;
      serverTime?: string;
      complete?: boolean;
      blocking?: {
        pendingChangesForDevice: number;
        openConflicts: number;
        lastPushRejected: number;
        pendingMediaFiles: number;
      };
      lastPullAt?: string | null;
      lastPushSummary?: {
        applied: number;
        duplicate: number;
        conflict: number;
        rejected: number;
      } | null;
    }>('/sync/status', { method: 'GET', timeoutMs: 6000 });
    return res.data;
  },

  async getInitialSyncSummary(): Promise<{
    workouts: number;
    sets: number;
    reps: number;
    routines: number;
    activeRoutine: { id: string; name: string } | null;
    firstWorkoutAt: string | null;
    lastWorkoutAt: string | null;
    bodyMeasurements: number;
    mediaAvailable: number;
    mediaBytes: number;
  }> {
    const res = await request<{
      workouts: number;
      sets: number;
      reps: number;
      routines: number;
      activeRoutine: { id: string; name: string } | null;
      firstWorkoutAt: string | null;
      lastWorkoutAt: string | null;
      bodyMeasurements: number;
      mediaAvailable: number;
      mediaBytes: number;
    }>('/sync/initial/summary', { method: 'GET', timeoutMs: 7000 });
    return res.data;
  },

  async createInitialSyncPlan(payload: {
    deviceId: string;
    lastSyncAt?: string | null;
    records: Array<{
      entity: string;
      id: string;
      version?: number;
      updatedAt?: string;
      deletedAt?: string | null;
      naturalKey?: Record<string, unknown>;
    }>;
  }): Promise<{
    planId: string;
    generatedAt: string;
    summary: {
      pcOnly: number;
      phoneOnly: number;
      same: number;
      duplicates: number;
      incompatible: number;
      conflicts: number;
      phoneNewer: number;
      pcNewer: number;
    };
    pcOnlyByEntity: Record<string, number>;
    remap: Record<string, string>;
    blocking: boolean;
  }> {
    const res = await request<any>('/sync/initial/plan', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 12000,
    });
    return res.data;
  },

  async createMediaDownloadPlan(payload: {
    scope: 'routine' | 'day' | 'week' | 'warmups' | 'favorites' | 'exercises' | 'missing' | 'updated' | 'all';
    routineDayId?: string | null;
    exerciseIds?: string[];
    quality?: 'sd' | 'hd';
    assetTypes?: Array<'avatar' | 'skeleton' | 'equipment' | 'animation' | 'rendered_video' | 'thumbnail'>;
    include?: { warmups?: boolean };
    have?: Array<{ id: string; sha256?: string | null; version?: number | null }>;
  }): Promise<{
    scope: string;
    items: Array<{
      id: string;
      action: 'download' | 'update' | 'keep';
      title: string;
      exerciseId: string | null;
      movementSlug: string | null;
      assetType?: string;
      format?: string;
      contentType?: string;
      url: string;
      thumbnailUrl: string | null;
      sha256: string | null;
      sizeBytes: number | null;
      version: number;
      reason: string;
    }>;
    counts: { download: number; update: number; keep: number };
    totalBytes: number;
    downloadBytes: number;
    surface: string;
    lanPreferred: boolean;
    missingExerciseIds: string[];
    unavailableDependencies?: Array<{ assetId: string; dependencyKey: string; reason: string }>;
  }> {
    const res = await request<any>('/media/download-plan', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 10000,
    });
    return res.data;
  },

  async confirmMediaDownloads(items: Array<{ id: string; sha256: string }>): Promise<void> {
    if (items.length === 0) return;
    await request('/media/downloads', {
      method: 'POST',
      body: JSON.stringify({ items }),
      timeoutMs: 6000,
    });
  },

  async getStatsOverview(): Promise<{
    workoutsCount?: number;
    totalWorkouts?: number;
    setsCount?: number;
    totalSets?: number;
    totalReps?: number;
    measurementsCount?: number;
    [k: string]: unknown;
  }> {
    const res = await request<{
      workoutsCount?: number;
      totalWorkouts?: number;
      setsCount?: number;
      totalSets?: number;
      totalReps?: number;
      measurementsCount?: number;
      [k: string]: unknown;
    }>('/stats/overview', { method: 'GET', timeoutMs: 7000 });
    return res.data ?? {};
  },

  async syncPull(cursor: string, limit = 500): Promise<SyncPullResponse> {
    const qs = new URLSearchParams({ cursor, limit: String(limit) });
    const res = await request<SyncPullResponse>(`/sync/pull?${qs.toString()}`, { method: 'GET' });
    return res.data;
  },

  async resolveConflict(
    conflictId: string,
    resolution: 'keep_server' | 'use_client' | 'merged',
    data?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const res = await request<{ record: Record<string, unknown> | null }>(`/sync/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution, data }),
    });
    return res.data.record;
  },

  async getRecord(resource: string, id: string): Promise<Record<string, unknown>> {
    return (await request<Record<string, unknown>>(`/${resource}/${id}`, { method: 'GET' })).data;
  },

  async previewHevyImport(payload: {
    workoutCsv?: string;
    measurementCsv?: string;
    fileName?: string;
  }): Promise<ImportPreview> {
    const res = await request<ImportPreview>('/imports/hevy/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 30000,
    });
    return res.data;
  },

  async updateHevyMapping(
    importId: string,
    payload: {
      exerciseMapping?: Record<string, string>;
      exerciseUnits?: Record<string, WeightUnit>;
      issueResolutions?: Record<string, 'accept' | 'reject' | 'pending' | 'as_lb'>;
    },
  ): Promise<ImportPreview> {
    const res = await request<ImportPreview>(`/imports/${importId}/mapping`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async commitHevyImport(importId: string): Promise<ImportPreview> {
    const res = await request<ImportPreview>(`/imports/${importId}/commit`, {
      method: 'POST',
      timeoutMs: 30000,
    });
    return res.data;
  },

  async undoHevyImport(importId: string): Promise<ImportPreview> {
    const res = await request<ImportPreview>(`/imports/${importId}/undo`, { method: 'POST' });
    return res.data;
  },

  async generateRotation(payload: RotationGenerateRequest): Promise<RotationPlan> {
    const res = await request<RotationPlan>('/rotations/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async applyRotationPlan(planId: string): Promise<RotationPlan> {
    const res = await request<RotationPlan>(`/rotations/${planId}/apply`, {
      method: 'POST',
    });
    return res.data;
  },

  async lockRotationWeek(planId: string, week: number, locked: boolean): Promise<RotationPlan> {
    const res = await request<RotationPlan>(`/rotations/${planId}/weeks/${week}/lock`, {
      method: 'POST',
      body: JSON.stringify({ locked }),
    });
    return res.data;
  },

  async regenerateRotationWeek(
    planId: string,
    week: number,
    variant?: number,
  ): Promise<RotationPlan> {
    const res = await request<RotationPlan>(`/rotations/${planId}/weeks/${week}/regenerate`, {
      method: 'POST',
      body: JSON.stringify(variant !== undefined ? { variant } : {}),
    });
    return res.data;
  },

  async getCurrentRotation(
    routineId: string,
    date?: string,
  ): Promise<{
    plan: RotationPlan | null;
    currentWeek: number | null;
    expired: boolean;
    date: string;
  }> {
    const qs = new URLSearchParams({ routineId });
    if (date) qs.set('date', date);
    const res = await request<RotationPlan | null>(`/rotations/current?${qs.toString()}`, {
      method: 'GET',
    });
    const meta = (res.meta ?? {}) as {
      currentWeek?: number | null;
      expired?: boolean;
      date?: string;
    };
    return {
      plan: res.data ?? null,
      currentWeek: meta.currentWeek ?? null,
      expired: Boolean(meta.expired),
      date: meta.date ?? date ?? new Date().toISOString().slice(0, 10),
    };
  },

  async getRotationUsage(routineId?: string): Promise<
    Array<{
      exerciseId: string;
      timesUsed: number;
      lastUsedAt: string | null;
      rating: 'like' | 'neutral' | 'dislike' | null;
    }>
  > {
    const qs = routineId ? `?${new URLSearchParams({ routineId }).toString()}` : '';
    const res = await request<
      Array<{
        exerciseId: string;
        timesUsed: number;
        lastUsedAt: string | null;
        rating: 'like' | 'neutral' | 'dislike' | null;
      }>
    >(`/rotations/usage${qs}`, { method: 'GET' });
    return res.data ?? [];
  },

  async substituteRotation(payload: {
    exerciseId: string;
    reason: 'boredom' | 'equipment_busy' | 'unwanted' | 'equipment_unavailable' | 'discomfort' | 'try_new';
    availableEquipmentIds?: string[];
  }): Promise<{
    reason: string;
    reasonLabel: string;
    autoRecommended: boolean;
    warning: string | null;
    candidates: Array<{ exerciseId: string; name: string }>;
  }> {
    const res = await request<{
      reason: string;
      reasonLabel: string;
      autoRecommended: boolean;
      warning: string | null;
      candidates: Array<{ exerciseId: string; name: string }>;
    }>('/rotations/substitute', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async createBackup(): Promise<{ id: string; fileName?: string; createdAt?: string }> {
    const res = await request<{ id: string; fileName?: string; createdAt?: string }>('/backups', {
      method: 'POST',
    });
    return res.data;
  },
};
