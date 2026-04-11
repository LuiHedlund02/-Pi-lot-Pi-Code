import { create } from "zustand";
import type { SessionMeta } from "@picode/shared";
import { api } from "../api";
import { useSessionActivityStore } from "./session-activity-store";
import { useSettingsStore } from "./settings-store";
import { useTimelineStore, type ThreadCompletion } from "./timeline-store";
import { useWorkspaceStore } from "./workspace-store";

interface SessionStore {
  sessionsByWorkspace: Record<string, SessionMeta[]>;
  activeSessionPath: string | null;
  activeWorkspaceId: string | null;
  loadingWorkspaces: Record<string, boolean>;
  loadedWorkspaces: Record<string, boolean>;
  loadWorkspaceSessions: (workspaceId: string) => Promise<void>;
  ensureWorkspaceSessionsLoaded: (workspaceId: string) => Promise<void>;
  loadAllWorkspaceSessions: (workspaceIds: string[]) => Promise<void>;
  createSession: (workspaceId: string) => Promise<SessionMeta | null>;
  openSession: (workspaceId: string, sessionPath: string) => Promise<void>;
  deleteSession: (workspaceId: string, sessionPath: string) => Promise<void>;
  pruneWorkspaces: (workspaceIds: string[]) => void;
  replaceWorkspaceSessions: (workspaceId: string, sessions: SessionMeta[]) => void;
  reset: () => void;
}

const clearActiveSession = () => {
  useTimelineStore.getState().clear();
  void api.updateSettings({ lastSessionPath: undefined }).catch((error) => {
    console.error("Failed to clear session selection", error);
  });
};

const filterRecordByWorkspaceIds = <T extends Record<string, unknown>>(record: T, workspaceIds: Set<string>): T =>
  Object.fromEntries(Object.entries(record).filter(([id]) => workspaceIds.has(id))) as T;

export const useSessionStore = create<SessionStore>((set, get) => ({
  sessionsByWorkspace: {},
  activeSessionPath: null,
  activeWorkspaceId: null,
  loadingWorkspaces: {},
  loadedWorkspaces: {},
  loadWorkspaceSessions: async (workspaceId) => {
    set((state) => ({
      loadingWorkspaces: {
        ...state.loadingWorkspaces,
        [workspaceId]: true,
      },
    }));

    try {
      const sessions = await api.listSessions(workspaceId);
      let clearedActiveSession = false;

      set((state) => {
        const activeSessionStillExists =
          state.activeWorkspaceId !== workspaceId ||
          !state.activeSessionPath ||
          sessions.some((session) => session.path === state.activeSessionPath);

        clearedActiveSession = state.activeWorkspaceId === workspaceId && !activeSessionStillExists;

        return {
          sessionsByWorkspace: {
            ...state.sessionsByWorkspace,
            [workspaceId]: sessions,
          },
          loadingWorkspaces: {
            ...state.loadingWorkspaces,
            [workspaceId]: false,
          },
          loadedWorkspaces: {
            ...state.loadedWorkspaces,
            [workspaceId]: true,
          },
          activeSessionPath: clearedActiveSession ? null : state.activeSessionPath,
          activeWorkspaceId: clearedActiveSession ? null : state.activeWorkspaceId,
        };
      });

      if (clearedActiveSession) {
        clearActiveSession();
      }
    } catch (error) {
      set((state) => ({
        loadingWorkspaces: {
          ...state.loadingWorkspaces,
          [workspaceId]: false,
        },
      }));
      throw error;
    }
  },
  ensureWorkspaceSessionsLoaded: async (workspaceId) => {
    if (!workspaceId) {
      return;
    }

    const state = get();
    if (state.loadedWorkspaces[workspaceId] || state.loadingWorkspaces[workspaceId]) {
      return;
    }

    await state.loadWorkspaceSessions(workspaceId);
  },
  loadAllWorkspaceSessions: async (workspaceIds) => {
    const workspaceIdSet = new Set(workspaceIds);
    let clearedActiveSession = false;

    set((state) => {
      clearedActiveSession = !!state.activeWorkspaceId && !workspaceIdSet.has(state.activeWorkspaceId);

      return {
        sessionsByWorkspace: filterRecordByWorkspaceIds(state.sessionsByWorkspace, workspaceIdSet),
        loadingWorkspaces: filterRecordByWorkspaceIds(state.loadingWorkspaces, workspaceIdSet),
        loadedWorkspaces: filterRecordByWorkspaceIds(state.loadedWorkspaces, workspaceIdSet),
        activeSessionPath: clearedActiveSession ? null : state.activeSessionPath,
        activeWorkspaceId: clearedActiveSession ? null : state.activeWorkspaceId,
      };
    });

    if (clearedActiveSession) {
      clearActiveSession();
    }

    if (workspaceIds.length === 0) {
      return;
    }

    await Promise.all(workspaceIds.map((workspaceId) => get().loadWorkspaceSessions(workspaceId)));
  },
  createSession: async (workspaceId) => {
    if (!workspaceId) {
      return null;
    }

    const session = await api.createSession({ workspaceId });

    set({ activeSessionPath: session.path, activeWorkspaceId: workspaceId });
    useTimelineStore.getState().clear();
    useWorkspaceStore.getState().ensureExpanded(workspaceId);
    useWorkspaceStore.getState().setActiveWorkspace(workspaceId);

    void get().loadWorkspaceSessions(workspaceId);
    void get().openSession(workspaceId, session.path).catch((err) => {
      console.error("Failed to open new session:", err);
    });

    return session;
  },
  openSession: async (workspaceId, sessionPath) => {
    useWorkspaceStore.getState().ensureExpanded(workspaceId);
    useWorkspaceStore.getState().setActiveWorkspace(workspaceId);

    const snapshot = await api.openSession(sessionPath);
    const activity = useSessionActivityStore.getState().activities[sessionPath];
    const fallbackThreadCompletion: ThreadCompletion | null = activity?.completionState
      ? {
          state: activity.completionState,
          finishedAt: activity.completedAt,
          detail: null,
        }
      : null;
    useTimelineStore.getState().loadSnapshot(snapshot, fallbackThreadCompletion);

    // Clear unread flag when user opens a session
    useSessionActivityStore.getState().clearUnread(sessionPath);

    set({
      activeSessionPath: sessionPath,
      activeWorkspaceId: workspaceId,
    });

    await api.updateSettings({ lastSessionPath: sessionPath });
    void useSettingsStore.getState().loadModels();
  },
  deleteSession: async (workspaceId, sessionPath) => {
    await api.deleteSession({ workspaceId, sessionPath });
    useSessionActivityStore.getState().removeSession(sessionPath);
    await get().loadWorkspaceSessions(workspaceId);
  },
  pruneWorkspaces: (workspaceIds) => {
    const workspaceIdSet = new Set(workspaceIds);
    let clearedActiveSession = false;

    set((state) => {
      clearedActiveSession = !!state.activeWorkspaceId && !workspaceIdSet.has(state.activeWorkspaceId);

      return {
        sessionsByWorkspace: filterRecordByWorkspaceIds(state.sessionsByWorkspace, workspaceIdSet),
        loadingWorkspaces: filterRecordByWorkspaceIds(state.loadingWorkspaces, workspaceIdSet),
        loadedWorkspaces: filterRecordByWorkspaceIds(state.loadedWorkspaces, workspaceIdSet),
        activeSessionPath: clearedActiveSession ? null : state.activeSessionPath,
        activeWorkspaceId: clearedActiveSession ? null : state.activeWorkspaceId,
      };
    });

    if (clearedActiveSession) {
      clearActiveSession();
    }
  },
  replaceWorkspaceSessions: (workspaceId, sessions) => {
    if (!useWorkspaceStore.getState().workspaces.some((workspace) => workspace.id === workspaceId)) {
      return;
    }

    let clearedActiveSession = false;

    set((state) => {
      const activeSessionStillExists =
        state.activeWorkspaceId !== workspaceId ||
        !state.activeSessionPath ||
        sessions.some((session) => session.path === state.activeSessionPath);

      clearedActiveSession = state.activeWorkspaceId === workspaceId && !activeSessionStillExists;

      return {
        sessionsByWorkspace: {
          ...state.sessionsByWorkspace,
          [workspaceId]: sessions,
        },
        loadingWorkspaces: {
          ...state.loadingWorkspaces,
          [workspaceId]: false,
        },
        loadedWorkspaces: {
          ...state.loadedWorkspaces,
          [workspaceId]: true,
        },
        activeSessionPath: clearedActiveSession ? null : state.activeSessionPath,
        activeWorkspaceId: clearedActiveSession ? null : state.activeWorkspaceId,
      };
    });

    const workspace = useWorkspaceStore.getState().workspaces.find((entry) => entry.id === workspaceId);
    if (workspace) {
      const normalizedCwd = workspace.cwd.replace(/[\\/]+$/, "");
      const validPaths = new Set(sessions.map((session) => session.path));
      useSessionActivityStore.getState().pruneWorkspace(`${normalizedCwd}/.pi/sessions/`, validPaths);
      useSessionActivityStore.getState().pruneWorkspace(`${normalizedCwd}\\.pi\\sessions\\`, validPaths);
    }

    if (clearedActiveSession) {
      clearActiveSession();
    }
  },
  reset: () => {
    useTimelineStore.getState().clear();
    useSessionActivityStore.getState().pruneStale(new Set());
    set({
      sessionsByWorkspace: {},
      activeSessionPath: null,
      activeWorkspaceId: null,
      loadingWorkspaces: {},
      loadedWorkspaces: {},
    });
    void api.updateSettings({ lastSessionPath: undefined }).catch((error) => {
      console.error("Failed to reset session selection", error);
    });
  },
}));
