import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Feature flag for the remote server. Three layers, all required:
 *
 *   1. Persisted setting `remote.enabled` (default: false). Toggled in the
 *      desktop Settings UI. The "I want this on every day" knob.
 *   2. Environment override `PI_REMOTE=off`. Forces disabled regardless of
 *      the persisted setting. The "I'm somewhere weird, kill it" knob.
 *   3. Crash-safe auto-disable. The server writes a `starting` marker on
 *      every spawn and clears it on clean shutdown. Two consecutive crash
 *      cycles flip the persisted flag to off and surface an error to the
 *      renderer. The "stop wedging the main process" safety net.
 *
 * Storage: `~/.pi-code/remote-flag.json`. Single user, plain JSON.
 */


interface FlagState {
  version: 1;
  enabled: boolean;
  /** Number of consecutive unclean starts. Reset to 0 on clean shutdown. */
  consecutiveUncleanStarts: number;
  /** True while the server is running; cleared on shutdown. */
  starting: boolean;
  preferredPort: number | null;
}

const DEFAULT_PREFERRED_PORT = 43117;

const DEFAULT_STATE: FlagState = {
  version: 1,
  enabled: false,
  consecutiveUncleanStarts: 0,
  starting: false,
  preferredPort: null,
};

const MAX_CONSECUTIVE_UNCLEAN = 2;

export type RemoteFlagReason = "ok" | "disabled_by_user" | "disabled_by_env" | "disabled_by_crash_loop";

export interface RemoteFlagDecision {
  enabled: boolean;
  reason: RemoteFlagReason;
}

export class RemoteFeatureFlag {
  private readonly stateDir: string;
  private readonly statePath: string;
  private state: FlagState = { ...DEFAULT_STATE };
  private loaded = false;

  constructor(stateDir = path.resolve(os.homedir(), ".pi-code")) {
    this.stateDir = stateDir;
    this.statePath = path.join(this.stateDir, "remote-flag.json");
  }

  load(): void {
    try {
      if (!fs.existsSync(this.statePath)) {
        this.state = { ...DEFAULT_STATE };
        this.loaded = true;
        return;
      }
      const raw = fs.readFileSync(this.statePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<FlagState>;
      this.state = {
        version: 1,
        enabled: parsed.enabled === true,
        consecutiveUncleanStarts: typeof parsed.consecutiveUncleanStarts === "number" ? parsed.consecutiveUncleanStarts : 0,
        starting: parsed.starting === true,
        preferredPort: typeof parsed.preferredPort === "number" ? parsed.preferredPort : null,
      };
      this.loaded = true;
    } catch (error) {
      console.error("[remote] feature flag load failed, defaulting to off:", error);
      this.state = { ...DEFAULT_STATE };
      this.loaded = true;
    }
  }

  private ensureLoaded(): void {
    if (!this.loaded) this.load();
  }

  private persist(): void {
    fs.mkdirSync(this.stateDir, { recursive: true });
    fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2), "utf8");
  }

  /**
   * Decide at boot whether the remote server should start. This consults all
   * three layers (env, persisted setting, crash counter) and returns the
   * single decision plus the reason it was made (for surfacing in the UI).
   *
   * IMPORTANT: this also detects an unclean start (the previous run set
   * `starting=true` and never cleared it) and increments the counter. On
   * the second consecutive unclean start, the persisted flag flips to off
   * and the user has to re-enable manually.
   */
  evaluateAtBoot(): RemoteFlagDecision {
    this.ensureLoaded();

    // Env override has highest priority.
    const envOverride = process.env.PI_REMOTE?.toLowerCase();
    if (envOverride === "off" || envOverride === "false" || envOverride === "0") {
      return { enabled: false, reason: "disabled_by_env" };
    }

    // Detect unclean start: previous boot set starting=true and never cleared.
    if (this.state.starting) {
      this.state.consecutiveUncleanStarts += 1;
      if (this.state.consecutiveUncleanStarts >= MAX_CONSECUTIVE_UNCLEAN) {
        this.state.enabled = false;
        this.state.starting = false;
        this.persist();
        return { enabled: false, reason: "disabled_by_crash_loop" };
      }
      this.persist();
    }

    if (!this.state.enabled) {
      return { enabled: false, reason: "disabled_by_user" };
    }

    return { enabled: true, reason: "ok" };
  }

  /** Mark the server as starting. Called immediately before bind(). */
  markStarting(): void {
    this.ensureLoaded();
    this.state.starting = true;
    this.persist();
  }

  /** Mark the server as cleanly running and reset the crash counter. */
  markRunning(): void {
    this.ensureLoaded();
    this.state.starting = false;
    this.state.consecutiveUncleanStarts = 0;
    this.persist();
  }

  /** Mark the server as cleanly stopped. Idempotent. */
  markStopped(): void {
    this.ensureLoaded();
    this.state.starting = false;
    this.persist();
  }

  /** User-facing setter for the persisted enable flag. */
  setEnabled(enabled: boolean): void {
    this.ensureLoaded();
    this.state.enabled = enabled;
    if (enabled) {
      // User explicitly opted in: clear the crash counter so a previous
      // crash loop doesn't haunt them.
      this.state.consecutiveUncleanStarts = 0;
    }
    this.persist();
  }

  /** Read the current persisted enable flag (without env/crash overrides). */
  getEnabled(): boolean {
    this.ensureLoaded();
    return this.state.enabled;
  }

  getPreferredPort(): number | null {
    this.ensureLoaded();
    return this.state.preferredPort ?? DEFAULT_PREFERRED_PORT;
  }

  setPreferredPort(port: number | null): void {
    this.ensureLoaded();
    this.state.preferredPort = typeof port === "number" && Number.isInteger(port) && port > 0 ? port : null;
    this.persist();
  }

  /** Diagnostic snapshot for the Settings UI. */
  snapshot(): FlagState {
    this.ensureLoaded();
    return { ...this.state };
  }
}
