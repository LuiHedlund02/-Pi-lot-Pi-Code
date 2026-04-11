import type { SessionEvent } from "@picode/shared";

/**
 * Per-session ring buffer of session events keyed by monotonic seq, bounded
 * by total bytes (not event count). The Systems review identified count-based
 * buffers as fundamentally wrong for an agent: a single bash tool call can
 * emit thousands of `message_delta` events in a few seconds, blowing through
 * any reasonable count limit while still being trivial in bytes.
 *
 * Coalescing rules (also from the Systems review):
 *   - `message_delta`: flush at most every 150ms; merge intervening deltas
 *     for the same messageId.
 *   - `tool_update`: latest-only per toolCallId; earlier versions are evicted.
 *   - `cost_update`: at most 1 Hz.
 *   - All other events: pass-through, no coalescing.
 *
 * On reconnect, a client supplies its `lastSeq`. If the buffer still contains
 * `lastSeq + 1`, the server replays from there. If `lastSeq` is older than
 * the buffer floor, the server emits `resync_required` and the client must
 * fetch a fresh snapshot via the HTTP API.
 *
 * This buffer holds events ALREADY published; it does not back-pressure the
 * producer. If the agent emits faster than the buffer can hold, oldest entries
 * are dropped — an offline client that misses too much will resync from
 * snapshot, which is the correct fallback.
 */

export interface ReplayEntry {
  seq: number;
  /** Approximate JSON-serialized byte cost. Used for ring size accounting. */
  byteCost: number;
  event: SessionEvent;
  /** When this entry was last touched. Used for coalescing decisions. */
  ts: number;
}

export interface ReplayBufferOptions {
  /** Soft byte cap per session. Oldest events are evicted when exceeded. */
  maxBytesPerSession: number;
  /** Hard byte cap across all sessions. Drops oldest sessions first. */
  maxBytesTotal: number;
  /** Minimum interval between coalesced message_delta flushes for one messageId. */
  messageDeltaFlushIntervalMs: number;
  /** Minimum interval between cost_update events. */
  costUpdateIntervalMs: number;
}

export const DEFAULT_REPLAY_OPTIONS: ReplayBufferOptions = {
  maxBytesPerSession: 2 * 1024 * 1024, // 2 MB per active session
  maxBytesTotal: 8 * 1024 * 1024, // 8 MB total ceiling
  messageDeltaFlushIntervalMs: 150,
  costUpdateIntervalMs: 1_000,
};

interface SessionState {
  entries: ReplayEntry[];
  nextSeq: number;
  totalBytes: number;
  lastTouchedTs: number;
  // Coalescing scratch
  pendingMessageDeltas: Map<
    string, // messageId
    {
      mergedTextDelta: string;
      mergedThinkingDelta: string | undefined;
      lastFlushedAt: number;
      lastSeq: number;
      lastEvent: Extract<SessionEvent, { type: "message_delta" }> | null;
    }
  >;
  pendingToolUpdates: Map<string /* toolCallId */, number /* seq of latest */>;
  lastCostUpdateAt: number;
}

function approximateByteCost(event: SessionEvent): number {
  // JSON.stringify is the truthful answer but expensive on hot paths. Approximate.
  try {
    return JSON.stringify(event).length;
  } catch {
    return 1024;
  }
}

export class ReplayBuffer {
  private readonly sessions = new Map<string, SessionState>();
  private totalBytes = 0;

  constructor(private readonly options: ReplayBufferOptions = DEFAULT_REPLAY_OPTIONS) {}

  /**
   * Append an event to the buffer. Returns the assigned seq, or `null` if
   * the event was coalesced into a previous entry rather than added.
   *
   * Coalescing: when a `message_delta` arrives within the flush interval of
   * the previous one for the same messageId, its text/thinking deltas are
   * merged into the previous entry IN PLACE and no new seq is assigned.
   * The seq of the merged entry stays the same so any client already past
   * that seq doesn't need a redundant replay.
   */
  append(sessionPath: string, event: SessionEvent): { seq: number | null; replaced: boolean } {
    const now = Date.now();
    const state = this.getOrCreateState(sessionPath);
    state.lastTouchedTs = now;

    // ── Coalesce message_delta ────────────────────────────────────────────
    if (event.type === "message_delta") {
      const messageId = event.messageId;
      const pending = state.pendingMessageDeltas.get(messageId);
      if (pending && now - pending.lastFlushedAt < this.options.messageDeltaFlushIntervalMs) {
        // Merge into existing entry in place.
        pending.mergedTextDelta += event.textDelta;
        if (event.thinkingDelta) {
          pending.mergedThinkingDelta = (pending.mergedThinkingDelta ?? "") + event.thinkingDelta;
        }
        const entry = state.entries.find((e) => e.seq === pending.lastSeq);
        if (entry && entry.event.type === "message_delta") {
          const oldCost = entry.byteCost;
          const merged: SessionEvent = {
            ...entry.event,
            textDelta: pending.mergedTextDelta,
            thinkingDelta: pending.mergedThinkingDelta,
          };
          entry.event = merged;
          entry.byteCost = approximateByteCost(merged);
          entry.ts = now;
          this.totalBytes += entry.byteCost - oldCost;
          state.totalBytes += entry.byteCost - oldCost;
        }
        return { seq: pending.lastSeq, replaced: true };
      }
      // First delta for this messageId, or flush window expired — append new.
      const seq = this.appendNewEntry(sessionPath, state, event, now);
      state.pendingMessageDeltas.set(messageId, {
        mergedTextDelta: event.textDelta,
        mergedThinkingDelta: event.thinkingDelta,
        lastFlushedAt: now,
        lastSeq: seq,
        lastEvent: event,
      });
      return { seq, replaced: false };
    }

    // ── Coalesce tool_update: latest-only per toolCallId ──────────────────
    if (event.type === "tool_update") {
      const toolCallId = event.toolCallId;
      const previousSeq = state.pendingToolUpdates.get(toolCallId);
      if (previousSeq != null) {
        // Replace previous in place: same seq, new payload.
        const entry = state.entries.find((e) => e.seq === previousSeq);
        if (entry) {
          const oldCost = entry.byteCost;
          entry.event = event;
          entry.byteCost = approximateByteCost(event);
          entry.ts = now;
          this.totalBytes += entry.byteCost - oldCost;
          state.totalBytes += entry.byteCost - oldCost;
          return { seq: previousSeq, replaced: true };
        }
      }
      const seq = this.appendNewEntry(sessionPath, state, event, now);
      state.pendingToolUpdates.set(toolCallId, seq);
      return { seq, replaced: false };
    }

    // ── Coalesce cost_update: at most 1 Hz ────────────────────────────────
    if (event.type === "cost_update") {
      if (now - state.lastCostUpdateAt < this.options.costUpdateIntervalMs) {
        // Drop on the floor; we'll send the next one when the window opens.
        return { seq: null, replaced: false };
      }
      state.lastCostUpdateAt = now;
      const seq = this.appendNewEntry(sessionPath, state, event, now);
      return { seq, replaced: false };
    }

    // tool_end means the in-flight tool_update is done; clear scratch.
    if (event.type === "tool_end") {
      state.pendingToolUpdates.delete(event.toolCallId);
    }
    // message_end means the in-flight message_delta merge is done; clear scratch.
    if (event.type === "message_end") {
      state.pendingMessageDeltas.delete(event.messageId);
    }

    const seq = this.appendNewEntry(sessionPath, state, event, now);
    return { seq, replaced: false };
  }

  /**
   * Replay events with seq > `afterSeq`. Returns either a list of events to
   * send, or a `resync_required` indicator if `afterSeq` is older than the
   * buffer floor.
   */
  replay(
    sessionPath: string,
    afterSeq: number,
  ): { kind: "events"; events: ReplayEntry[] } | { kind: "resync_required" } {
    const state = this.sessions.get(sessionPath);
    if (!state) {
      // No buffer for this session — from the client's perspective there's
      // nothing newer than what they had. Return an empty replay rather than
      // forcing a resync, since the client can subscribe and start fresh.
      return { kind: "events", events: [] };
    }

    if (state.entries.length === 0) {
      return { kind: "events", events: [] };
    }

    const floorSeq = state.entries[0]!.seq;
    if (afterSeq + 1 < floorSeq) {
      return { kind: "resync_required" };
    }

    const events = state.entries.filter((e) => e.seq > afterSeq);
    return { kind: "events", events };
  }

  /** Drop all buffered state for a session. Called on session close. */
  drop(sessionPath: string): void {
    const state = this.sessions.get(sessionPath);
    if (!state) return;
    this.totalBytes -= state.totalBytes;
    this.sessions.delete(sessionPath);
  }

  /** Returns current buffer stats for diagnostics / tests. */
  stats(): { sessions: number; totalBytes: number; perSession: Map<string, number> } {
    const perSession = new Map<string, number>();
    for (const [path, state] of this.sessions) {
      perSession.set(path, state.totalBytes);
    }
    return { sessions: this.sessions.size, totalBytes: this.totalBytes, perSession };
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private getOrCreateState(sessionPath: string): SessionState {
    let state = this.sessions.get(sessionPath);
    if (!state) {
      state = {
        entries: [],
        nextSeq: 1,
        totalBytes: 0,
        lastTouchedTs: Date.now(),
        pendingMessageDeltas: new Map(),
        pendingToolUpdates: new Map(),
        lastCostUpdateAt: 0,
      };
      this.sessions.set(sessionPath, state);
    }
    return state;
  }

  private appendNewEntry(
    sessionPath: string,
    state: SessionState,
    event: SessionEvent,
    ts: number,
  ): number {
    const byteCost = approximateByteCost(event);
    const seq = state.nextSeq++;
    state.entries.push({ seq, byteCost, event, ts });
    state.totalBytes += byteCost;
    this.totalBytes += byteCost;

    // Per-session eviction.
    while (state.totalBytes > this.options.maxBytesPerSession && state.entries.length > 1) {
      const dropped = state.entries.shift()!;
      state.totalBytes -= dropped.byteCost;
      this.totalBytes -= dropped.byteCost;
    }

    // Total eviction: drop oldest sessions whole until we fit.
    if (this.totalBytes > this.options.maxBytesTotal) {
      const sortedByOldest = [...this.sessions.entries()].sort(
        (a, b) => a[1].lastTouchedTs - b[1].lastTouchedTs,
      );
      for (const [oldPath] of sortedByOldest) {
        if (oldPath === sessionPath) continue;
        if (this.totalBytes <= this.options.maxBytesTotal) break;
        this.drop(oldPath);
      }
    }

    return seq;
  }
}
