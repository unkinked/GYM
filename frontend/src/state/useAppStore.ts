import { create } from 'zustand';
import type { Preferences, Profile } from '@/types/api';
import type { AppSettingsLocal, MainTab, SubView, SyncVisualState, ToastMessage } from '@/types/app';
import { DEFAULT_APP_SETTINGS, storageService } from '@/services/storageService';
import { profileRepo } from '@/repositories/profileRepo';
import { ensureSeededDatabase } from '@/persistence/seedData';
import { nativeSqlite } from '@/persistence/sqliteAdapter';
import { syncEngine } from '@/services/syncEngine';

interface AppState {
  bootstrapped: boolean;
  profile: Profile | null;
  preferences: Preferences | null;
  settings: AppSettingsLocal;
  activeTab: MainTab;
  subView: SubView;
  subViewStack: SubView[];
  syncState: SyncVisualState;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  syncError: string | null;
  online: boolean;
  toasts: ToastMessage[];
  dataVersion: number;

  bootstrap: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettingsLocal>) => Promise<void>;
  setTab: (tab: MainTab) => void;
  pushSubView: (view: SubView) => void;
  popSubView: () => boolean;
  clearSubViews: () => void;
  showToast: (
    message: string,
    variant?: ToastMessage['variant'],
    action?: { label: string; onAction: () => void },
  ) => void;
  dismissToast: (id: string) => void;
  bumpDataVersion: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  bootstrapped: false,
  profile: null,
  preferences: null,
  settings: { ...DEFAULT_APP_SETTINGS },
  activeTab: 'home',
  subView: { type: 'none' },
  subViewStack: [],
  syncState: 'offline',
  pendingSyncCount: 0,
  lastSyncAt: null,
  syncError: null,
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  toasts: [],
  dataVersion: 0,

  bootstrap: async () => {
    await nativeSqlite.init();
    await ensureSeededDatabase();
    await syncEngine.init();

    syncEngine.onRemoteChanges = () => {
      void get().refreshProfile(); // también avisa a las pantallas con dataVersion
    };
    syncEngine.subscribe((info) => {
      set({
        syncState: info.state,
        pendingSyncCount: info.pendingCount,
        lastSyncAt: info.lastSyncAt,
        syncError: info.lastError,
        online: info.online,
      });
    });

    const [profile, preferences, settings] = await Promise.all([
      profileRepo.getProfile(),
      profileRepo.getPreferences(),
      storageService.getSettings(),
    ]);

    set({
      bootstrapped: true,
      profile,
      preferences,
      settings,
    });
  },

  refreshProfile: async () => {
    const [profile, preferences] = await Promise.all([
      profileRepo.getProfile(),
      profileRepo.getPreferences(),
    ]);
    set((s) => ({ profile, preferences, dataVersion: s.dataVersion + 1 }));
  },

  updateSettings: async (partial) => {
    const next = await storageService.saveSettings(partial);
    set({ settings: next });
  },

  setTab: (tab) => {
    set({ activeTab: tab, subView: { type: 'none' }, subViewStack: [] });
  },

  pushSubView: (view) => {
    set((s) => ({
      subViewStack: s.subView.type !== 'none' ? [...s.subViewStack, s.subView] : s.subViewStack,
      subView: view,
    }));
  },

  popSubView: () => {
    const { subView, subViewStack } = get();
    if (subView.type === 'none') return false;
    if (subViewStack.length > 0) {
      const next = subViewStack[subViewStack.length - 1];
      set({ subView: next, subViewStack: subViewStack.slice(0, -1) });
    } else {
      set({ subView: { type: 'none' } });
    }
    return true;
  },

  clearSubViews: () => set({ subView: { type: 'none' }, subViewStack: [] }),

  showToast: (message, variant = 'info', action) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const toast: ToastMessage = {
      id,
      message,
      variant,
      actionLabel: action?.label,
      onAction: action?.onAction,
    };
    set((s) => ({ toasts: [...s.toasts.slice(-2), toast] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, action ? 5500 : 3200);
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  bumpDataVersion: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
}));
