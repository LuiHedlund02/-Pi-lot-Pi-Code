import { create } from "zustand";
import type { WorkspaceMeta } from "@picode/shared";
import { api } from "../api";
import { useSessionActivityStore } from "./session-activity-store";
import { useSessionStore } from "./session-store";
import { useTimelineStore } from "./timeline-store";

type ExpandedWorkspaceMap = Record<string, boolean>;

interface WorkspaceStore {
  workspaces: WorkspaceMeta[];
  activeWorkspaceId: string | null;
  expandedIds: ExpandedWorkspaceMap;
  loading: boolean;
  loadWorkspaces: () => Promise<void>;
  replaceWorkspaces: (workspaces: WorkspaceMeta[]) => void;
  addWorkspace: () => Promise<WorkspaceMeta | null>;
  removeWorkspace: (id: string) => Promise<void>;
  setWorkspaceTags: (id: string, tags: string[]) => Promise<WorkspaceMeta>;
  setActiveWorkspace: (id: string) => void;
  toggleExpanded: (id: string) => void;
  ensureExpanded: (id: string) => void;
}

const persistLastWorkspace = (id: string | null) => {
  void api.updateSettings({ lastWorkspaceId: id ?? undefined }).catch((error) => {
    console.error("Failed to persist workspace selection", error);
  });
};

const pruneExpandedIds = (expandedIds: ExpandedWorkspaceMap, workspaces: WorkspaceMeta[]): ExpandedWorkspaceMap => {
  const validIds = new Set(workspaces.map((workspace) => workspace.id));

  return Object.fromEntries(
    Object.entries(expandedIds).filter(([id, expanded]) => validIds.has(id) && expanded),
  );
};

const applyWorkspaceSnapshot = (
  workspaces: WorkspaceMeta[],
  previousActiveWorkspaceId: string | null,
  expandedIds: ExpandedWorkspaceMap,
) => {
  const nextActiveWorkspaceId = workspaces.some((workspace) => workspace.id === previousActiveWorkspaceId)
    ? previousActiveWorkspaceId
    : workspaces[0]?.id ?? null;

  return {
    workspaces,
    activeWorkspaceId: nextActiveWorkspaceId,
    expandedIds: pruneExpandedIds(expandedIds, workspaces),
  };
};

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  expandedIds: {},
  loading: false,
  loadWorkspaces: async () => {
    set({ loading: true });

    try {
      const workspaces = await api.listWorkspaces();
      const previousActiveWorkspaceId = get().activeWorkspaceId;
      const nextState = applyWorkspaceSnapshot(workspaces, previousActiveWorkspaceId, get().expandedIds);

      set({
        ...nextState,
        loading: false,
      });

      if (previousActiveWorkspaceId !== null && nextState.activeWorkspaceId !== previousActiveWorkspaceId) {
        persistLastWorkspace(nextState.activeWorkspaceId);
      }
    } catch (error) {
      set({ loading: false });
      throw error;
    }
  },
  replaceWorkspaces: (workspaces) => {
    const previousActiveWorkspaceId = get().activeWorkspaceId;
    const nextState = applyWorkspaceSnapshot(workspaces, previousActiveWorkspaceId, get().expandedIds);
    set(nextState);

    if (previousActiveWorkspaceId !== null && nextState.activeWorkspaceId !== previousActiveWorkspaceId) {
      persistLastWorkspace(nextState.activeWorkspaceId);
    }
  },
  addWorkspace: async () => {
    const cwd = await api.pickFolder();
    if (!cwd) {
      return null;
    }

    const workspace = await api.addWorkspace(cwd);
    await get().loadWorkspaces();
    get().ensureExpanded(workspace.id);
    get().setActiveWorkspace(workspace.id);
    await useSessionStore.getState().loadWorkspaceSessions(workspace.id);
    return workspace;
  },
  removeWorkspace: async (id) => {
    const removedWasActiveWorkspace = get().activeWorkspaceId === id;
    const removedActiveSession = useSessionStore.getState().activeWorkspaceId === id;

    await api.removeWorkspace(id);

    useSessionStore.setState((state) => {
      const { [id]: _removedSessions, ...sessionsByWorkspace } = state.sessionsByWorkspace;
      const { [id]: _removedLoading, ...loadingWorkspaces } = state.loadingWorkspaces;
      const { [id]: _removedLoaded, ...loadedWorkspaces } = state.loadedWorkspaces;

      return removedActiveSession
        ? {
            ...state,
            sessionsByWorkspace,
            loadingWorkspaces,
            loadedWorkspaces,
            activeSessionPath: null,
            activeWorkspaceId: null,
          }
        : {
            ...state,
            sessionsByWorkspace,
            loadingWorkspaces,
            loadedWorkspaces,
          };
    });

    if (removedActiveSession) {
      useTimelineStore.getState().clear();
      void api.updateSettings({ lastSessionPath: undefined }).catch((error) => {
        console.error("Failed to clear deleted session selection", error);
      });
    }

    const removedWorkspace = get().workspaces.find((workspace) => workspace.id === id);
    if (removedWorkspace) {
      const normalizedCwd = removedWorkspace.cwd.replace(/[\\/]+$/, "");
      useSessionActivityStore.getState().removeSessionsByPrefix(`${normalizedCwd}/.pi/sessions/`);
      useSessionActivityStore.getState().removeSessionsByPrefix(`${normalizedCwd}\\.pi\\sessions\\`);
    }

    await get().loadWorkspaces();

    if (removedWasActiveWorkspace && get().activeWorkspaceId) {
      get().ensureExpanded(get().activeWorkspaceId as string);
    }
  },
  setWorkspaceTags: async (id, tags) => {
    const updatedWorkspace = await api.setWorkspaceTags(id, tags);

    set((state) => {
      const index = state.workspaces.findIndex((workspace) => workspace.id === id);
      if (index === -1) {
        return {
          workspaces: [...state.workspaces, updatedWorkspace],
        };
      }

      const workspaces = [...state.workspaces];
      workspaces[index] = updatedWorkspace;
      return { workspaces };
    });

    return updatedWorkspace;
  },
  setActiveWorkspace: (id) => {
    set({ activeWorkspaceId: id });
    persistLastWorkspace(id);
  },
  toggleExpanded: (id) => {
    set((state) => ({
      expandedIds: {
        ...state.expandedIds,
        [id]: !state.expandedIds[id],
      },
    }));
  },
  ensureExpanded: (id) => {
    set((state) => (
      state.expandedIds[id]
        ? state
        : {
            expandedIds: {
              ...state.expandedIds,
              [id]: true,
            },
          }
    ));
  },
}));
