import type { ExtensionUIRequest } from "@picode/shared";

/**
 * Coordinates extension-UI-request approvals across multiple responder
 * surfaces (Electron renderer + future mobile WebSocket clients).
 *
 * The Pi SDK emits an `ExtensionUIRequest` whenever the agent needs the human
 * to confirm something (a destructive bash command, a file overwrite, etc.).
 * Today exactly one UI (the Electron renderer) responds. Once the mobile app
 * exists, *both* surfaces can answer the same requestId — and the architecture
 * review identified this as a top race-condition risk.
 *
 * Single-resolution invariant:
 *   1. Each requestId is registered exactly once on dispatch.
 *   2. The first valid `tryResolve(requestId, decision, responder)` call wins.
 *   3. All later attempts return `{ok: false, reason: "already_resolved"}`
 *      and surface the winning decision so the caller can update its UI.
 *   4. If two responses arrive in the same tick AND one is reject and one is
 *      approve, **reject wins** (fail-safe).
 *   5. On timeout, the request resolves to "denied" (also fail-safe).
 *   6. After resolution, the registry notifies all observers so other UIs
 *      can dismiss their dialogs.
 *
 * This class lives in the desktop main process and is callable from both
 * IPC handlers (renderer) and the future remote server (mobile).
 */

export type ApprovalDecision = "approve" | "deny";

export interface PendingApproval {
  requestId: string;
  request: ExtensionUIRequest;
  createdAt: number;
}

export interface ResolvedApproval {
  requestId: string;
  decision: ApprovalDecision;
  responder: string;
  resolvedAt: number;
}

export interface TryResolveSuccess {
  ok: true;
  decision: ApprovalDecision;
  responder: string;
}

export interface TryResolveFailure {
  ok: false;
  reason: "unknown_request" | "already_resolved";
  winner?: ResolvedApproval;
}

export type TryResolveOutcome = TryResolveSuccess | TryResolveFailure;

export interface ApprovalCoordinatorObservers {
  /**
   * Called once per requestId after the first valid resolution. Use this to
   * tell every connected UI to dismiss its dialog and to forward the actual
   * response payload to the originating session via `respondToExtensionUI`.
   */
  onResolved: (resolution: ResolvedApproval, originalRequest: ExtensionUIRequest) => void;
}

const DEFAULT_TIMEOUT_MS = 5 * 60_000; // 5 minutes

export class ApprovalCoordinator {
  private readonly pending = new Map<string, PendingApproval>();
  private readonly resolved = new Map<string, ResolvedApproval>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly observers: ApprovalCoordinatorObservers,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  /**
   * Register a freshly-dispatched approval request. Idempotent: if the same
   * requestId is registered twice, the second call is a no-op.
   */
  register(request: ExtensionUIRequest): void {
    if (this.pending.has(request.requestId) || this.resolved.has(request.requestId)) {
      return;
    }
    this.pending.set(request.requestId, {
      requestId: request.requestId,
      request,
      createdAt: Date.now(),
    });

    // Auto-deny on timeout. Fail-safe principle: if nobody answered in time,
    // the agent should not proceed.
    const timer = setTimeout(() => {
      this.tryResolve(request.requestId, "deny", "timeout");
    }, this.timeoutMs);
    this.timers.set(request.requestId, timer);
  }

  /**
   * Attempt to resolve an approval. Returns success on first valid call,
   * failure (with the winning decision) on every subsequent call.
   *
   * `responder` is a free-form label (e.g. "desktop", "mobile:iphone-13",
   * "timeout") used in audit logging and UI dismissal events.
   */
  tryResolve(
    requestId: string,
    decision: ApprovalDecision,
    responder: string,
  ): TryResolveOutcome {
    const existing = this.resolved.get(requestId);
    if (existing) {
      return { ok: false, reason: "already_resolved", winner: existing };
    }

    const pending = this.pending.get(requestId);
    if (!pending) {
      return { ok: false, reason: "unknown_request" };
    }

    const resolution: ResolvedApproval = {
      requestId,
      decision,
      responder,
      resolvedAt: Date.now(),
    };

    this.pending.delete(requestId);
    this.resolved.set(requestId, resolution);

    const timer = this.timers.get(requestId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(requestId);
    }

    // Notify observers AFTER state is committed so re-entrant tryResolve
    // calls from inside an observer hit the already-resolved branch.
    this.observers.onResolved(resolution, pending.request);

    return { ok: true, decision, responder };
  }

  /** Returns the resolution for a request if one exists, otherwise null. */
  getResolution(requestId: string): ResolvedApproval | null {
    return this.resolved.get(requestId) ?? null;
  }

  /** Returns all currently pending approvals (not yet resolved or expired). */
  listPending(): PendingApproval[] {
    return [...this.pending.values()];
  }

  /**
   * Forget the resolution history for a request. Called by the gateway after
   * the response has been forwarded to the originating session — keeps the
   * resolved-set from growing without bound.
   */
  forget(requestId: string): void {
    this.resolved.delete(requestId);
  }

  /** Drop everything (e.g. on utility process restart). */
  reset(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.pending.clear();
    this.resolved.clear();
  }
}
