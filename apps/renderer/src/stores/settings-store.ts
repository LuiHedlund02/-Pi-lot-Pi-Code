import { create } from "zustand";
import type { AppSettings, ModelInfo, ProviderStatus } from "@picode/shared";
import { api } from "../api";

const DEFAULT_SETTINGS: Pick<AppSettings, "autoCompaction" | "openAIFastMode" | "inAppCompletionNotifications" | "notifyOnActiveThreadCompletion"> = {
  autoCompaction: false,
  openAIFastMode: false,
  inAppCompletionNotifications: true,
  notifyOnActiveThreadCompletion: false,
};

function withDefaultSettings(settings: AppSettings): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
  };
}

interface SettingsState {
  settings: AppSettings;
  providers: ProviderStatus[];
  models: ModelInfo[];
  loading: boolean;
  loadSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  loadProviders: () => Promise<void>;
  loadModels: () => Promise<void>;
  setApiKey: (provider: string, apiKey: string) => Promise<void>;
  removeApiKey: (provider: string) => Promise<void>;
  shouldNotifyThreadCompletion: (isActiveSession: boolean) => boolean;
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  let pendingLoads = 0;

  const beginLoading = () => {
    pendingLoads += 1;
    set({ loading: true });
  };

  const endLoading = () => {
    pendingLoads = Math.max(0, pendingLoads - 1);
    if (pendingLoads === 0) {
      set({ loading: false });
    }
  };

  return {
    settings: withDefaultSettings({}),
    providers: [],
    models: [],
    loading: false,
    loadSettings: async () => {
      beginLoading();

      try {
        const settings = await api.getSettings();
        set({ settings: withDefaultSettings(settings) });
      } finally {
        endLoading();
      }
    },
    updateSettings: async (patch) => {
      beginLoading();

      try {
        await api.updateSettings(patch);
        set((state) => ({
          settings: withDefaultSettings({
            ...state.settings,
            ...patch,
          }),
        }));
      } finally {
        endLoading();
      }
    },
    loadProviders: async () => {
      beginLoading();

      try {
        const providers = await api.getConfiguredProviders();
        set({ providers });
      } finally {
        endLoading();
      }
    },
    loadModels: async () => {
      beginLoading();

      try {
        const models = await api.getAvailableModels();
        set({ models });
      } finally {
        endLoading();
      }
    },
    setApiKey: async (provider, apiKey) => {
      beginLoading();

      try {
        await api.setApiKey(provider, apiKey);
        await Promise.all([get().loadProviders(), get().loadModels()]);
      } finally {
        endLoading();
      }
    },
    removeApiKey: async (provider) => {
      beginLoading();

      try {
        await api.removeApiKey(provider);
        await Promise.all([get().loadProviders(), get().loadModels()]);
      } finally {
        endLoading();
      }
    },
    shouldNotifyThreadCompletion: (isActiveSession) => {
      const settings = withDefaultSettings(get().settings);
      return settings.inAppCompletionNotifications === true
        && (!isActiveSession || settings.notifyOnActiveThreadCompletion === true);
    },
  };
});
