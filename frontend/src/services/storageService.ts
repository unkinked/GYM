import { Preferences as CapPreferences } from '@capacitor/preferences';
import type { AuthTokens } from '@/types/api';
import type { AppSettingsLocal, RestTimerState } from '@/types/app';
import { generateUUID } from '@/utils/uuid';

const KEYS = {
  DEVICE_ID: 'tg_device_id',
  AUTH_TOKENS: 'tg_auth_tokens',
  SYNC_CURSOR: 'tg_sync_cursor',
  LAST_SYNC_AT: 'tg_last_sync_at',
  APP_SETTINGS: 'tg_app_settings',
  REST_TIMER: 'tg_rest_timer',
  SEED_VERSION: 'tg_seed_version',
} as const;

export const DEFAULT_APP_SETTINGS: AppSettingsLocal = {
  serverUrl: 'http://localhost:3000/api/v1',
  soundEnabled: true,
  vibrationEnabled: true,
  autoStartRestTimer: true,
  keepScreenAwake: true,
  defaultBarWeightKg: 20,
  accentColor: 'lime',
  theme: 'dark',
  showDualUnits: true,
  workoutViewMode: 'focus',
  defaultWarmupPreset: 'normal',
  cooldownEnabled: true,
  defaultTechniqueLevel: 'summary',
  exerciseTechniqueLevels: {},
  reducedMotion: false,
};

async function getRaw(key: string): Promise<string | null> {
  try {
    const { value } = await CapPreferences.get({ key });
    return value ?? null;
  } catch {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  }
}

async function setRaw(key: string, value: string): Promise<void> {
  try {
    await CapPreferences.set({ key, value });
  } catch {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  }
}

async function removeRaw(key: string): Promise<void> {
  try {
    await CapPreferences.remove({ key });
  } catch {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  }
}

/**
 * En Android, @capacitor/preferences utiliza SharedPreferences privado de la app
 * (MODE_PRIVATE). Para credenciales (tokens JWT/refresh) además aplicamos
 * aislamiento por clave dedicada y jamás almacenamos contraseñas en texto plano.
 */
export const storageService = {
  async getDeviceId(): Promise<string> {
    let id = await getRaw(KEYS.DEVICE_ID);
    if (!id) {
      id = generateUUID();
      await setRaw(KEYS.DEVICE_ID, id);
    }
    return id;
  },

  async getAuthTokens(): Promise<AuthTokens | null> {
    const raw = await getRaw(KEYS.AUTH_TOKENS);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthTokens;
    } catch {
      return null;
    }
  },

  async setAuthTokens(tokens: AuthTokens | null): Promise<void> {
    if (!tokens) {
      await removeRaw(KEYS.AUTH_TOKENS);
      return;
    }
    await setRaw(KEYS.AUTH_TOKENS, JSON.stringify(tokens));
  },

  async getSyncCursor(): Promise<string> {
    return (await getRaw(KEYS.SYNC_CURSOR)) ?? '0';
  },

  async setSyncCursor(cursor: string): Promise<void> {
    await setRaw(KEYS.SYNC_CURSOR, cursor);
  },

  async getLastSyncAt(): Promise<string | null> {
    return getRaw(KEYS.LAST_SYNC_AT);
  },

  async setLastSyncAt(iso: string): Promise<void> {
    await setRaw(KEYS.LAST_SYNC_AT, iso);
  },

  async getSettings(): Promise<AppSettingsLocal> {
    const raw = await getRaw(KEYS.APP_SETTINGS);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    try {
      const parsed = JSON.parse(raw) as Partial<AppSettingsLocal>;
      return {
        ...DEFAULT_APP_SETTINGS,
        ...parsed,
        exerciseTechniqueLevels: {
          ...DEFAULT_APP_SETTINGS.exerciseTechniqueLevels,
          ...(parsed.exerciseTechniqueLevels ?? {}),
        },
      };
    } catch {
      return { ...DEFAULT_APP_SETTINGS };
    }
  },

  async saveSettings(partial: Partial<AppSettingsLocal>): Promise<AppSettingsLocal> {
    const current = await this.getSettings();
    const next: AppSettingsLocal = {
      ...current,
      ...partial,
      exerciseTechniqueLevels: partial.exerciseTechniqueLevels
        ? { ...current.exerciseTechniqueLevels, ...partial.exerciseTechniqueLevels }
        : current.exerciseTechniqueLevels,
    };
    await setRaw(KEYS.APP_SETTINGS, JSON.stringify(next));
    return next;
  },

  async getRestTimer(): Promise<RestTimerState | null> {
    const raw = await getRaw(KEYS.REST_TIMER);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RestTimerState;
    } catch {
      return null;
    }
  },

  async saveRestTimer(timer: RestTimerState | null): Promise<void> {
    if (!timer) {
      await removeRaw(KEYS.REST_TIMER);
      return;
    }
    await setRaw(KEYS.REST_TIMER, JSON.stringify(timer));
  },

  async getSeedVersion(): Promise<string | null> {
    return getRaw(KEYS.SEED_VERSION);
  },

  async setSeedVersion(version: string): Promise<void> {
    await setRaw(KEYS.SEED_VERSION, version);
  },
};
