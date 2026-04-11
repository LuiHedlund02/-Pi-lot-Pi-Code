import { create } from "zustand";

type SessionStatus = "idle" | "running" | "error";

interface SessionActivity {
  status: SessionStatus;
  hasUnread: boolean;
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
  ) => void;

  /**
   * Handle an error event for any session.
   * Sets status=error and hasUnread=true for non-active sessions.
   */
  handleErrorEvent: (sessionPath: string, isActiveSession: boolean) => void;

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

  handleStatusEvent: (sessionPath, status, isActiveSession) => {
    set((state) => {
      const prev = state.activities[sessionPath];
      const wasRunning = prev?.status === "running";

      // Mark unread when a background session finishes work (running→idle)
      const becameUnread = !isActiveSession && wasRunning && status === "idle";

      const next: SessionActivity = {
        status,
        hasUnread: becameUnread ? true : (prev?.hasUnread ?? false),
      };

      // Skip update if nothing changed
      if (prev && prev.status === next.status && prev.hasUnread === next.hasUnread) {
        return state;
      }

      return {
        activities: { ...state.activities, [sessionPath]: next },
      };
    });
  },

  handleErrorEvent: (sessionPath, isActiveSession) => {
    set((state) => ({
      activities: {
        ...state.activities,
        [sessionPath]: {
          status: "error" as const,
          hasUnread: isActiveSession
            ? (state.activities[sessionPath]?.hasUnread ?? false)
            : true,
        },
      },
    }));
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
      if (activity.status === "error") errorCount++;
      // Don't double-count: errors already shown via errorCount
      if (activity.hasUnread && activity.status !== "error") unreadCount++;
    }

    return { runningCount, errorCount, unreadCount };
  };
}
