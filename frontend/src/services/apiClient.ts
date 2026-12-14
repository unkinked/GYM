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

async function request<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; timeoutMs?: number } = {},
): Promise<ApiSuccess<T>> {
  const baseUrl = await getBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12000);

  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  let tokens = options.skipAuth ? null : await storageService.getAuthTokens();
  if (tokens?.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  try {
    let res = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    // Renovación automática de token en 401 si hay refreshToken
    if (res.status === 401 && !options.skipAuth && tokens?.refreshToken) {
      const refreshed = await refreshAuthToken(baseUrl, tokens.refreshToken);
      if (refreshed) {
        tokens = refreshed;
        headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
        res = await fetch(url, { ...options, headers, signal: controller.signal });
      }
    }

    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as ApiSuccess<T> | ApiError) : null;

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
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'No se pudo conectar con el servidor del PC. Verifica la URL y que el servidor esté encendido.',
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshAuthToken(baseUrl: string, refreshToken: string): Promise<AuthTokens | null> {
  try {
    const res = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ApiSuccess<AuthTokens>;
    await storageService.setAuthTokens(json.data);
    return json.data;
  } catch {
    return null;
  }
}

export const apiClient = {
  async probeServerInfo(overrideBaseUrl: string): Promise<{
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
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      // RC3 v1.2.0: GET /api/v1/server/info (público, sin datos personales)
      const infoRes = await fetch(`${clean}/server/info`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (infoRes.ok) {
        const text = await infoRes.text();
        const parsed = text ? (JSON.parse(text) as ApiSuccess<any>) : null;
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
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'No se pudo verificar la identidad del servidor. Comprueba que tu PC esté encendido y en la misma red Wi-Fi.',
      );
    } finally {
      clearTimeout(timeout);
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
      body: JSON.stringify(payload),
    });
    await storageService.setAuthTokens(res.data);
    return res.data;
  },

  async login(deviceId: string, password: string): Promise<AuthTokens> {
    const res = await request<AuthTokens>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ deviceId, password }),
    });
    await storageService.setAuthTokens(res.data);
    return res.data;
  },

  async logout(): Promise<void> {
    try {
      await request('/auth/logout', { method: 'POST' });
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
  ): Promise<void> {
    await request(`/sync/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution, data }),
    });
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

  async createBackup(): Promise<{ id: string; fileName?: string; createdAt?: string }> {
    const res = await request<{ id: string; fileName?: string; createdAt?: string }>('/backups', {
      method: 'POST',
    });
    return res.data;
  },
};
