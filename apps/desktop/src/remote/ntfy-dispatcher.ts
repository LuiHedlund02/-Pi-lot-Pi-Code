import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const STATE_DIR = path.resolve(os.homedir(), ".pi-code");
const STATE_PATH = path.join(STATE_DIR, "ntfy.json");
const DEFAULT_THROTTLE_WINDOW_MS = 30_000;

type NtfyPriority = 1 | 2 | 3 | 4 | 5;

export interface NtfyConfig {
  enabled: boolean;
  /** Full https URL to the topic, e.g. "https://ntfy.sh/my-secret-topic-3a8x2" */
  topicUrl: string | null;
  /** Optional priority override per category. Defaults are sane. */
  priorities?: {
    approval?: NtfyPriority;
    completed?: NtfyPriority;
    error?: NtfyPriority;
  };
}

interface NtfyConfigFile extends NtfyConfig {
  version: 1;
}

export interface NtfyPushPayload {
  title: string;
  body: string;
  /** ntfy priority 1–5. 5 = max, surfaces with sound + heads-up. */
  priority: NtfyPriority;
  /** Tags become emoji icons in the notification (e.g. "warning", "white_check_mark"). */
  tags?: string[];
  /** Click URL — optional, opens when user taps the notification. */
  click?: string;
}

const DEFAULT_CONFIG: NtfyConfig = {
  enabled: false,
  topicUrl: null,
};

export class NtfyDispatcher {
  private config: NtfyConfig = { ...DEFAULT_CONFIG };
  private loaded = false;
  private readonly lastFiredAt = new Map<string, number>();

  load(): void {
    try {
      if (!fs.existsSync(STATE_PATH)) {
        this.config = { ...DEFAULT_CONFIG };
        this.loaded = true;
        return;
      }

      const raw = fs.readFileSync(STATE_PATH, "utf8");
      const parsed = JSON.parse(raw) as Partial<NtfyConfigFile>;
      this.config = {
        enabled: parsed.enabled === true,
        topicUrl: this.normalizeStoredTopicUrl(parsed.topicUrl),
        priorities: this.sanitizePriorities(parsed.priorities),
      };
      this.loaded = true;
    } catch (error) {
      console.error("[remote] ntfy config load failed, defaulting to disabled:", error);
      this.config = { ...DEFAULT_CONFIG };
      this.loaded = true;
    }
  }

  getConfig(): NtfyConfig {
    this.ensureLoaded();
    return {
      ...this.config,
      priorities: this.config.priorities ? { ...this.config.priorities } : undefined,
    };
  }

  setConfig(config: NtfyConfig): void {
    this.ensureLoaded();

    const nextConfig: NtfyConfig = {
      enabled: config.enabled === true,
      topicUrl: this.normalizeTopicUrl(config.topicUrl),
      priorities: Object.prototype.hasOwnProperty.call(config, "priorities")
        ? this.sanitizePriorities(config.priorities)
        : this.config.priorities,
    };

    this.config = nextConfig;
    this.persist();
  }

  enabled(): boolean {
    this.ensureLoaded();
    return this.config.enabled && typeof this.config.topicUrl === "string" && this.config.topicUrl.length > 0;
  }

  /** Fire and forget. Errors are logged but never thrown. */
  send(payload: NtfyPushPayload): void {
    if (!this.enabled()) {
      return;
    }

    void this.sendInternal(payload).catch((error) => {
      console.warn("[remote] ntfy dispatch failed:", error);
    });
  }

  /** Returns true if a push for this session has fired in the last `windowMs` ms. */
  isThrottled(sessionPath: string, windowMs = DEFAULT_THROTTLE_WINDOW_MS): boolean {
    const now = Date.now();
    const lastFiredAt = this.lastFiredAt.get(sessionPath);
    if (typeof lastFiredAt === "number" && now - lastFiredAt < windowMs) {
      return true;
    }

    this.lastFiredAt.set(sessionPath, now);
    return false;
  }

  private ensureLoaded(): void {
    if (!this.loaded) {
      this.load();
    }
  }

  private persist(): void {
    const payload: NtfyConfigFile = {
      version: 1,
      enabled: this.config.enabled,
      topicUrl: this.config.topicUrl,
      ...(this.config.priorities ? { priorities: this.config.priorities } : {}),
    };

    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(STATE_PATH, JSON.stringify(payload, null, 2), "utf8");
  }

  private normalizeTopicUrl(topicUrl: string | null | undefined): string | null {
    if (topicUrl == null) {
      return null;
    }

    const normalized = topicUrl.trim();
    if (!normalized) {
      return null;
    }

    if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
      throw new Error("Topic URL must start with http:// or https://.");
    }

    return normalized;
  }

  private normalizeStoredTopicUrl(topicUrl: string | null | undefined): string | null {
    try {
      return this.normalizeTopicUrl(topicUrl);
    } catch {
      return null;
    }
  }

  private sanitizePriorities(priorities: NtfyConfig["priorities"]): NtfyConfig["priorities"] {
    if (!priorities || typeof priorities !== "object") {
      return undefined;
    }

    const normalized: NonNullable<NtfyConfig["priorities"]> = {};
    if (this.isPriority(priorities.approval)) {
      normalized.approval = priorities.approval;
    }
    if (this.isPriority(priorities.completed)) {
      normalized.completed = priorities.completed;
    }
    if (this.isPriority(priorities.error)) {
      normalized.error = priorities.error;
    }

    return Object.keys(normalized).length > 0 ? normalized : undefined;
  }

  private isPriority(value: unknown): value is NtfyPriority {
    return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
  }

  private async sendInternal(payload: NtfyPushPayload): Promise<void> {
    const topicUrl = this.config.topicUrl;
    if (!topicUrl) {
      return;
    }

    const url = new URL(topicUrl);
    const requestImpl = url.protocol === "http:" ? http.request : https.request;

    await new Promise<void>((resolve, reject) => {
      const request = requestImpl(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          method: "POST",
          headers: {
            Title: payload.title,
            Priority: String(payload.priority),
            ...(payload.tags?.length ? { Tags: payload.tags.join(",") } : {}),
            ...(payload.click ? { Click: payload.click } : {}),
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Length": Buffer.byteLength(payload.body),
          },
        },
        (response) => {
          const statusCode = response.statusCode ?? 0;
          response.resume();
          response.on("end", () => {
            if (statusCode >= 400) {
              reject(new Error(`ntfy returned HTTP ${statusCode}`));
              return;
            }
            resolve();
          });
        },
      );

      request.setTimeout(5_000, () => {
        request.destroy(new Error("ntfy request timed out after 5s"));
      });

      request.on("error", reject);
      request.end(payload.body);
    });
  }
}
