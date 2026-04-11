import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppSettings, ModelInfo, ProviderStatus } from "@picode/shared";

type SettingsFile = {
  settings: AppSettings;
};

type JsonObject = Record<string, unknown>;

const FAST_MODE_PROVIDERS = ["openai", "openai-codex"] as const;
const PREVIEW_URL_SOURCES = ["manual", "detected"] as const;

function isRecord(value: unknown): value is JsonObject {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function normalizeSettings(settings: AppSettings): AppSettings {
  const previewUrlSource = PREVIEW_URL_SOURCES.includes(settings.previewUrlSource as (typeof PREVIEW_URL_SOURCES)[number])
    ? settings.previewUrlSource
    : undefined;

  return {
    ...settings,
    autoCompaction: typeof settings.autoCompaction === "boolean" ? settings.autoCompaction : undefined,
    openAIFastMode: typeof settings.openAIFastMode === "boolean" ? settings.openAIFastMode : undefined,
    inAppCompletionNotifications:
      typeof settings.inAppCompletionNotifications === "boolean"
        ? settings.inAppCompletionNotifications
        : undefined,
    notifyOnActiveThreadCompletion:
      typeof settings.notifyOnActiveThreadCompletion === "boolean"
        ? settings.notifyOnActiveThreadCompletion
        : undefined,
    previewUrl: typeof settings.previewUrl === "string" ? settings.previewUrl : undefined,
    previewOpen: typeof settings.previewOpen === "boolean" ? settings.previewOpen : undefined,
    previewAutoDetect: typeof settings.previewAutoDetect === "boolean" ? settings.previewAutoDetect : undefined,
    previewUrlSource,
    previewUrlWorkspaceId: typeof settings.previewUrlWorkspaceId === "string" ? settings.previewUrlWorkspaceId : undefined,
  };
}

export class SettingsBridge {
  private readonly configDir: string;
  private readonly filePath: string;
  private readonly piAuthPath: string;
  private readonly piModelsPath: string;
  private data: SettingsFile = { settings: {} };

  constructor() {
    this.configDir = path.join(os.homedir(), ".pi-code");
    this.filePath = path.join(this.configDir, "settings.json");
    this.piAuthPath = path.join(os.homedir(), ".pi", "agent", "auth.json");
    this.piModelsPath = path.join(os.homedir(), ".pi", "agent", "models.json");
    this.load();
  }

  load(): AppSettings {
    this.ensureConfigDir();

    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (isRecord(parsed)) {
        this.data = {
          settings: normalizeSettings((isRecord(parsed.settings) ? parsed.settings : parsed) as AppSettings),
        };
      }
    } catch {
      this.data = { settings: {} };
    }

    if (this.data.settings.openAIFastMode === undefined) {
      const inferredFastMode = this.readOpenAIFastModeFromPiModels();
      if (inferredFastMode !== undefined) {
        this.data.settings = {
          ...this.data.settings,
          openAIFastMode: inferredFastMode,
        };
      }
    }

    this.data.settings = normalizeSettings(this.data.settings);
    return this.get();
  }

  save(): void {
    this.ensureConfigDir();
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
    } catch {}
  }

  get(): AppSettings {
    return normalizeSettings(this.data.settings);
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.data.settings = normalizeSettings({ ...this.data.settings, ...patch });
    this.save();

    if (Object.prototype.hasOwnProperty.call(patch, "openAIFastMode")) {
      this.syncOpenAIFastModeToPiModels(this.data.settings.openAIFastMode === true);
    }

    return this.get();
  }

  setApiKey(provider: string, apiKey: string): void {
    try {
      const piAuth = this.readPiAuth();
      piAuth[provider] = { type: "api_key", key: apiKey };
      const authDir = path.dirname(this.piAuthPath);
      fs.mkdirSync(authDir, { recursive: true });
      fs.writeFileSync(this.piAuthPath, JSON.stringify(piAuth, null, 2), "utf8");
    } catch {}
  }

  removeApiKey(provider: string): void {
    try {
      const piAuth = this.readPiAuth();
      delete piAuth[provider];
      fs.writeFileSync(this.piAuthPath, JSON.stringify(piAuth, null, 2), "utf8");
    } catch {}
  }

  getConfiguredProviders(): ProviderStatus[] {
    const piAuth = this.readPiAuth();

    return Object.keys(piAuth)
      .filter((provider) => piAuth[provider] != null && typeof piAuth[provider] === "object")
      .sort()
      .map((provider) => ({
        provider,
        configured: true,
        modelCount: 0,
      }));
  }

  getAvailableModels(): ModelInfo[] {
    return [];
  }

  private readPiAuth(): Record<string, unknown> {
    try {
      const raw = fs.readFileSync(this.piAuthPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {}
    return {};
  }

  private readOpenAIFastModeFromPiModels(): boolean | undefined {
    const modelsConfig = this.readPiModelsConfig();
    if (!modelsConfig) {
      return undefined;
    }

    const providers = isRecord(modelsConfig.providers) ? modelsConfig.providers : null;
    if (!providers) {
      return undefined;
    }

    for (const providerName of FAST_MODE_PROVIDERS) {
      const provider = isRecord(providers[providerName]) ? providers[providerName] : null;
      const compat = provider && isRecord(provider.compat) ? provider.compat : null;
      if (typeof compat?.fastMode === "boolean") {
        return compat.fastMode;
      }
    }

    return undefined;
  }

  private syncOpenAIFastModeToPiModels(enabled: boolean): void {
    const modelsConfig = this.readPiModelsConfig();
    if (!modelsConfig) {
      return;
    }

    const providers = isRecord(modelsConfig.providers) ? { ...modelsConfig.providers } : {};

    for (const providerName of FAST_MODE_PROVIDERS) {
      const provider = isRecord(providers[providerName]) ? { ...providers[providerName] } : {};
      const compat = isRecord(provider.compat) ? { ...provider.compat } : {};

      if (enabled) {
        compat.fastMode = true;
      } else {
        delete compat.fastMode;
      }

      if (Object.keys(compat).length > 0) {
        provider.compat = compat;
      } else {
        delete provider.compat;
      }

      if (Object.keys(provider).length > 0) {
        providers[providerName] = provider;
      } else {
        delete providers[providerName];
      }
    }

    if (Object.keys(providers).length > 0) {
      modelsConfig.providers = providers;
    } else {
      delete modelsConfig.providers;
    }

    this.writePiModelsConfig(modelsConfig);
  }

  private readPiModelsConfig(): JsonObject | null {
    try {
      if (!fs.existsSync(this.piModelsPath)) {
        return {};
      }

      const raw = fs.readFileSync(this.piModelsPath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      return isRecord(parsed) ? parsed : {};
    } catch {
      return null;
    }
  }

  private writePiModelsConfig(config: JsonObject): void {
    try {
      fs.mkdirSync(path.dirname(this.piModelsPath), { recursive: true });
      fs.writeFileSync(this.piModelsPath, JSON.stringify(config, null, 2), "utf8");
    } catch {}
  }

  private ensureConfigDir(): void {
    try {
      fs.mkdirSync(this.configDir, { recursive: true });
    } catch {}
  }
}
