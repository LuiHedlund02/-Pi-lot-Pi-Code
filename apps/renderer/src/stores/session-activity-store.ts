import { create } from "zustand";

type SessionStatus = "idle" | "running" | "error";
export type ThreadCompletionState = "finished" | "review_needed" | "needs_input" | "error";

export interface ThreadCompletionEvent {
  sessionPath: string;
  state: ThreadCompletionState;
  occurredAt: string;
}

interface SessionActivity {
  status: SessionStatus;
  hasUnread: boolean;
  completionState: ThreadCompletionState | null;
  completedAt: string | null;
}

interface SessionActivityStore {
  /** Per-session activity state, keyed by session path */
  activities: Record<string, SessionActivity>;

  /**
   * Handle a status change for any session.
   * Sets hasUnread=true when a non-active session transitions running→idle.
   */
  handleStatusEvent: (
    sessionPath: string,
    status: SessionStatus,
    isActiveSession: boolean,
    options?: { suppressCompletion?: boolean; completionStateOverride?: ThreadCompletionState | null },
  ) => ThreadCompletionEvent | null;

  /**
   * Handle an error event for any session.
   * Sets status=error and hasUnread=true for non-active sessions.
   */
  handleErrorEvent: (sessionPath: string, isActiveSession: boolean) => ThreadCompletionEvent | null;

  /** Mark a session as waiting on extension UI input */
  setNeedsInput: (sessionPath: string, isActiveSession: boolean) => void;

  /** Clear needs_input when agent activity resumes */
  clearNeedsInput: (sessionPath: string) => void;

  /** Clear unread flag for a session (called when user opens it) */
  clearUnread: (sessionPath: string) => void;

  /** Remove activity entry for a deleted session */
  removeSession: (sessionPath: string) => void;

  /** Remove activity entries for removed workspace paths */
  removeSessionsByPrefix: (sessionPathPrefix: string) => void;

  /**
   * Remove activity entries for sessions that no longer exist within a workspace.
   */
  pruneWorkspace: (sessionPathPrefix: string, validSessionPaths: Set<string>) => void;

  /**
   * Remove activity entries for sessions that no longer exist.
   * Called after session list refresh.
   */
  pruneStale: (validSessionPaths: Set<string>) => void;
}

export const useSessionActivityStore = create<SessionActivityStore>((set) => ({
  activities: {},

  handleStatusEvent: (sessionPath, status, isActiveSession, options) => {
    let completion: ThreadCompletionEvent | null = null;

    set((state) => {
      const prev = state.activities[sessionPath];
      const wasRunning = prev?.status === "running";
      const suppressCompletion = options?.suppressCompletion === true;
      const completionStateOverride = options?.completionStateOverride ?? null;
      const occurredAt = new Date().toISOString();
      const isAwaitingInput = prev?.completionState === "needs_input";

      const finished = !suppressCompletion && wasRunning && status === "idle" && !isAwaitingInput;
      const failed = status === "error" && prev?.status !== "error";
      const completionState = failed
        ? "error"
        : finished
          ? completionStateOverride ?? "finished"
          : null;
      const becameUnread = !isActiveSession && (completionState !== null || failed);

      if (completionState) {
        completion = {
          sessionPath,
          state: completionState,
          occurredAt,
        };
      } else if (failed) {
        completion = {
          sessionPath,
          state: "error",
          occurredAt,
        };
      }

      const next: SessionActivity = {
        status,
        hasUnread: becameUnread ? true : (prev?.hasUnread ?? false),
        completionState:
          status === "running"
            ? null
            : isAwaitingInput && status === "idle"
              ? "needs_input"
              : completionState
                ? completionState
                : (prev?.completionState ?? null),
        completedAt:
          status === "running"
            ? null
            : isAwaitingInput && status === "idle"
              ? (prev?.completedAt ?? occurredAt)
              : completionState || failed
                ? occurredAt
                : (prev?.completedAt ?? null),
      };

      if (
        prev
        && prev.status === next.status
        && prev.hasUnread === next.hasUnread
        && prev.completionState === next.completionState
        && prev.completedAt === next.completedAt
      ) {
        completion = null;
        return state;
      }

      return {
        activities: { ...state.activities, [sessionPath]: next },
      };
    });

    return completion;
  },

  handleErrorEvent: (sessionPath, isActiveSession) => {
    const occurredAt = new Date().toISOString();
    let completion: ThreadCompletionEvent | null = null;

    set((state) => {
      const prev = state.activities[sessionPath];
      if (prev?.status !== "error") {
        completion = {
          sessionPath,
          state: "error",
          occurredAt,
        };
      }

      const next: SessionActivity = {
        status: "error",
        hasUnread: isActiveSession ? (prev?.hasUnread ?? false) : true,
        completionState: "error",
        completedAt: prev?.completedAt ?? occurredAt,
      };

      if (
        prev
        && prev.status === next.status
        && prev.hasUnread === next.hasUnread
        && prev.completionState === next.completionState
        && prev.completedAt === next.completedAt
      ) {
        completion = null;
        return state;
      }

      return {
        activities: {
          ...state.activities,
          [sessionPath]: next,
        },
      };
    });

    return completion;
  },

  setNeedsInput: (sessionPath, isActiveSession) => {
    const occurredAt = new Date().toISOString();

    set((state) => {
      const prev = state.activities[sessionPath];
      const next: SessionActivity = {
        status: prev?.status === "error" ? "error" : "idle",
        hasUnread: isActiveSession ? (prev?.hasUnread ?? false) : true,
        completionState: prev?.status === "error" ? "error" : "needs_input",
        completedAt: prev?.status === "error" ? (prev?.completedAt ?? occurredAt) : occurredAt,
      };

      if (
        prev
        && prev.status === next.status
        && prev.hasUnread === next.hasUnread
        && prev.completionState === next.completionState
        && prev.completedAt === next.completedAt
      ) {
        return state;
      }

      return {
        activities: {
          ...state.activities,
          [sessionPath]: next,
        },
      };
    });
  },

  clearNeedsInput: (sessionPath) => {
    set((state) => {
      const prev = state.activities[sessionPath];
      if (!prev || prev.completionState !== "needs_input") {
        return state;
      }

      return {
        activities: {
          ...state.activities,
          [sessionPath]: {
            ...prev,
            completionState: null,
            completedAt: null,
          },
        },
      };
    });
  },

  clearUnread: (sessionPath) => {
    set((state) => {
      const prev = state.activities[sessionPath];
      if (!prev?.hasUnread) return state;
      return {
        activities: {
          ...state.activities,
          [sessionPath]: { ...prev, hasUnread: false },
        },
      };
    });
  },

  removeSession: (sessionPath) => {
    set((state) => {
      if (!(sessionPath in state.activities)) return state;
      const { [sessionPath]: _, ...rest } = state.activities;
      return { activities: rest };
    });
  },

  removeSessionsByPrefix: (sessionPathPrefix) => {
    set((state) => {
      const next: Record<string, SessionActivity> = {};
      let changed = false;
      for (const [path, activity] of Object.entries(state.activities)) {
        if (path.startsWith(sessionPathPrefix)) {
          changed = true;
          continue;
        }
        next[path] = activity;
      }
      return changed ? { activities: next } : state;
    });
  },

  pruneWorkspace: (sessionPathPrefix, validSessionPaths) => {
    set((state) => {
      const next: Record<string, SessionActivity> = {};
      let changed = false;
      for (const [path, activity] of Object.entries(state.activities)) {
        if (path.startsWith(sessionPathPrefix) && !validSessionPaths.has(path)) {
          changed = true;
          continue;
        }
        next[path] = activity;
      }
      return changed ? { activities: next } : state;
    });
  },

  pruneStale: (validSessionPaths) => {
    set((state) => {
      const pruned: Record<string, SessionActivity> = {};
      let changed = false;
      for (const [path, activity] of Object.entries(state.activities)) {
        if (validSessionPaths.has(path)) {
          pruned[path] = activity;
        } else {
          changed = true;
        }
      }
      return changed ? { activities: pruned } : state;
    });
  },
}));

// ─── Selector helpers ───

export interface WorkspaceActivitySummary {
  runningCount: number;
  errorCount: number;
  unreadCount: number;
}

/**
 * Creates a selector that computes workspace-level activity summary.
 * Usage: useSessionActivityStore(selectWorkspaceActivityByPrefix([`${cwd}/.pi/sessions/`, `${cwd}\\.pi\\sessions\\`]))
 */
export function selectWorkspaceActivityByPrefix(
  sessionPathPrefixes: string[],
): (state: SessionActivityStore) => WorkspaceActivitySummary {
  return (state) => {
    let runningCount = 0;
    let errorCount = 0;
    let unreadCount = 0;

    for (const [path, activity] of Object.entries(state.activities)) {
      if (!sessionPathPrefixes.some((prefix) => path.startsWith(prefix))) {
        continue;
      }
      if (activity.status === "running") runningCount++;
      if (activity.status === "error" || activity.completionState === "error") errorCount++;
      // Don't double-count: errors already shown via errorCount
      if (activity.hasUnread && activity.completionState !== "error") unreadCount++;
    }

    return { runningCount, errorCount, unreadCount };
  };
}
