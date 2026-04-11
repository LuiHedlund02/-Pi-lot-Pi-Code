import { utilityProcess, dialog } from "electron";
import { nanoid } from "nanoid";
import {
  type ExtensionUIRequest,
  type SessionEvent,
  type SessionMeta,
  type UtilityPush,
  type UtilityRequest,
  type UtilityResponse,
  type WorkspaceMeta,
} from "@picode/shared";

/**
 * Lifecycle status emitted whenever the underlying utility process changes state.
 *
 *  - `ready`       — process spawned, signalled ready, accepting requests
 *  - `restarting`  — process exited; backoff timer scheduled before respawn
 *  - `crashed`     — restart budget exhausted; user must restart the app
 */
export type UtilityStatus = "ready" | "crashed" | "restarting";

/**
 * Push event subscribers. The gateway is the *only* consumer of `UtilityPush`
 * messages from the utility process — all downstream consumers (renderer IPC,
 * future remote/mobile server) attach via these typed callbacks instead of
 * subscribing to the raw process directly. This is the "one authoritative
 * event broker" the architecture review insisted on.
 */
export interface UtilityGatewayHandlers {
  onSessionEvent: (event: SessionEvent) => void;
  onSessionListChanged: (workspaceId: string, sessions: SessionMeta[]) => void;
  onWorkspaceListChanged: (workspaces: WorkspaceMeta[]) => void;
  onExtensionUIRequest: (request: ExtensionUIRequest) => void;
  onStatus: (status: UtilityStatus) => void;
}

const MAX_RESTART_ATTEMPTS = 3;

/**
 * Owns the Pi SDK utility process and provides a typed RPC surface to the
 * Electron main process. Centralises:
 *
 *   - utility lifecycle (spawn / exit / restart with backoff)
 *   - request/response correlation via a single `pendingRequests` map and
 *     a single `nanoid()` ID space (no collision risk between callers)
 *   - push event fan-out to typed handlers
 *
 * Both the existing renderer IPC layer and the future remote server (Phase 1)
 * call `gateway.call()` — they never reach into the utility process directly.
 * This guarantees the "single gateway invariant": every mutation flows through
 * one code path with one set of guarantees.
 */
export class UtilityGateway {
  private utility: Electron.UtilityProcess | null = null;
  private readonly pendingRequests = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (reason?: unknown) => void;
    }
  >();
  private restartAttempts = 0;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((reason?: unknown) => void) | null = null;
  private readyPromise: Promise<void> = Promise.resolve();
  private quitting = false;
  private lastStatus: UtilityStatus | null = null;

  constructor(
    private readonly entryPath: string,
    private readonly handlers: UtilityGatewayHandlers,
  ) {}

  /** Last status broadcast to handlers, or null if the gateway has never started. */
  get status(): UtilityStatus | null {
    return this.lastStatus;
  }

  /** Spawn the utility process and begin accepting calls. */
  start(): void {
    this.spawn();
  }

  /**
   * Invoke a method on the utility process and await its response.
   * Waits for the utility to signal readiness before dispatching, so callers
   * never need to coordinate with restart timing.
   */
  async call(method: string, ...params: unknown[]): Promise<unknown> {
    while (true) {
      try {
        await this.readyPromise;
        break;
      } catch (error) {
        if (this.quitting || this.lastStatus === "crashed") {
          throw error;
        }
      }
    }

    if (!this.utility) {
      throw new Error("Utility process is not running.");
    }

    const id = nanoid();
    const request: UtilityRequest = { id, method, params };

    return new Promise<unknown>((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });
      this.utility!.postMessage(request);
    });
  }

  /** Stop the utility process and prevent future restarts. Idempotent. */
  shutdown(): void {
    this.quitting = true;
    this.utility?.kill();
  }

  private setStatus(status: UtilityStatus): void {
    this.lastStatus = status;
    this.handlers.onStatus(status);
  }

  private rejectPending(error: Error): void {
    for (const [id, pending] of this.pendingRequests) {
      pending.reject(error);
      this.pendingRequests.delete(id);
    }
  }

  private spawn(): void {
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    this.utility = utilityProcess.fork(this.entryPath, [], {
      env: process.env,
      stdio: "pipe",
    });

    // Pipe utility process stdout/stderr to main process console for visibility.
    this.utility.stdout?.on("data", (d: Buffer) => process.stdout.write(`[utility] ${d}`));
    this.utility.stderr?.on("data", (d: Buffer) => process.stderr.write(`[utility-err] ${d}`));

    this.utility.on("message", (message) => this.onMessage(message));
    this.utility.on("exit", () => this.onExit());
  }

  private onMessage(message: unknown): void {
    if (!message || typeof message !== "object") {
      return;
    }

    const payload = message as Record<string, unknown>;
    const payloadType = typeof payload.type === "string" ? payload.type : undefined;

    // RPC response: correlate by id and resolve/reject the pending promise.
    if (typeof payload.id === "string" && typeof payload.ok === "boolean") {
      const pending = this.pendingRequests.get(payload.id);
      if (!pending) {
        return;
      }

      this.pendingRequests.delete(payload.id);
      if (payload.ok) {
        pending.resolve((payload as UtilityResponse & { ok: true }).result);
      } else {
        pending.reject(new Error((payload as UtilityResponse & { ok: false }).error));
      }
      return;
    }

    // Lifecycle: utility process is ready to accept calls.
    if (payloadType === "ready") {
      this.restartAttempts = 0;
      this.readyResolve?.();
      this.readyResolve = null;
      this.readyReject = null;
      this.setStatus("ready");
      return;
    }

    // Push events fan out to typed handlers.
    if (payloadType === "event") {
      this.handlers.onSessionEvent((payload as UtilityPush & { type: "event" }).event);
      return;
    }

    if (payloadType === "session_list_changed") {
      const typedPayload = payload as UtilityPush & { type: "session_list_changed" };
      const sessions = typedPayload.sessions ?? [];
      const workspaceId =
        typeof typedPayload.workspaceId === "string"
          ? typedPayload.workspaceId
          : sessions[0]?.workspaceId ?? "";
      this.handlers.onSessionListChanged(workspaceId, sessions);
      return;
    }

    if (payloadType === "workspace_list_changed") {
      this.handlers.onWorkspaceListChanged((payload as UtilityPush & { type: "workspace_list_changed" }).workspaces ?? []);
      return;
    }

    if (payloadType === "extension_ui_request") {
      this.handlers.onExtensionUIRequest((payload as UtilityPush & { type: "extension_ui_request" }).request);
      return;
    }
  }

  private onExit(): void {
    this.utility = null;

    const readyReject = this.readyReject;
    this.readyResolve = null;
    this.readyReject = null;

    if (this.quitting) {
      readyReject?.(new Error("Utility process shut down before becoming ready."));
      return;
    }

    readyReject?.(new Error("Utility process exited before becoming ready."));
    this.rejectPending(new Error("Utility process exited before completing the request."));
    this.scheduleRestart();
    this.restartAttempts += 1;
  }

  private scheduleRestart(): void {
    if (this.restartAttempts >= MAX_RESTART_ATTEMPTS) {
      this.setStatus("crashed");
      void dialog.showMessageBox({
        type: "error",
        title: "Pi Code",
        message: "Agent process failed.",
        detail: "The utility process crashed too many times. Restart the app?",
      });
      return;
    }

    const delayMs = 1000 * 2 ** this.restartAttempts;
    this.setStatus("restarting");

    setTimeout(() => {
      if (this.quitting) {
        return;
      }
      this.spawn();
    }, delayMs);
  }
}
