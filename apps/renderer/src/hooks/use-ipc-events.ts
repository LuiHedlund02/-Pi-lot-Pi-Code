import { useEffect } from "react";
import { api } from "../api";
import { useSessionActivityStore } from "../stores/session-activity-store";
import { useSessionStore } from "../stores/session-store";
import { useSettingsStore } from "../stores/settings-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useToastStore } from "../stores/toast-store";
import { useUiStore } from "../stores/ui-store";
import { useWorkspaceStore } from "../stores/workspace-store";

const IDLE_DEBOUNCE_MS = 800;

function resolveSessionContext(sessionPath: string): { workspaceId: string | null; label: string } {
  const { sessionsByWorkspace } = useSessionStore.getState();
  for (const [workspaceId, sessions] of Object.entries(sessionsByWorkspace)) {
    const session = sessions.find((entry) => entry.path === sessionPath);
    if (session) {
      return {
        workspaceId,
        label: session.name || session.firstMessage || "Thread",
      };
    }
  }

  const workspace = useWorkspaceStore.getState().workspaces.find((entry) => {
    const normalizedCwd = entry.cwd.replace(/[\\/]+$/, "");
    return sessionPath.startsWith(`${normalizedCwd}/.pi/sessions/`) || sessionPath.startsWith(`${normalizedCwd}\\.pi\\sessions\\`);
  });

  return {
    workspaceId: workspace?.id ?? null,
    label: sessionPath.split(/[\\/]/).pop() || "Thread",
  };
}

function notifyThreadCompletion(sessionPath: string, isActiveSession: boolean, state: "finished" | "error") {
  if (!useSettingsStore.getState().shouldNotifyThreadCompletion(isActiveSession)) {
    return;
  }

  const { workspaceId, label } = resolveSessionContext(sessionPath);
  useToastStore.getState().addToast(
    state === "finished" ? `${label} finished` : `${label} failed`,
    state === "finished" ? "info" : "error",
    6000,
    workspaceId
      ? {
          label: "Open",
          onClick: () => {
            void useSessionStore.getState().openSession(workspaceId, sessionPath);
          },
        }
      : undefined,
  );
}

export function useIpcEvents(): void {
  useEffect(() => {
    const pendingBackgroundIdle = new Map<string, ReturnType<typeof setTimeout>>();
    const terminalOutcomeHints = new Map<string, "finished" | "error">();

    const clearPendingBackgroundIdle = (sessionPath: string) => {
      const timer = pendingBackgroundIdle.get(sessionPath);
      if (timer) {
        clearTimeout(timer);
        pendingBackgroundIdle.delete(sessionPath);
      }
    };

    const offSessionEvent = api.onSessionEvent((event) => {
      const { activeSessionPath } = useSessionStore.getState();
      const isActive = event.sessionPath === activeSessionPath;

      // Active session: full timeline processing (unchanged)
      if (isActive) {
        useTimelineStore.getState().handleEvent(event);
      }

      // ALL sessions: lightweight activity tracking
      const activityStore = useSessionActivityStore.getState();
      if (event.type === "status") {
        if (event.status === "idle") {
          const wasActiveAtIdle = isActive;
          clearPendingBackgroundIdle(event.sessionPath);
          pendingBackgroundIdle.set(event.sessionPath, setTimeout(() => {
            pendingBackgroundIdle.delete(event.sessionPath);
            const isActiveNow = useSessionStore.getState().activeSessionPath === event.sessionPath;
            const shouldTreatAsActive = wasActiveAtIdle || isActiveNow;
            const completion = activityStore.handleStatusEvent(event.sessionPath, event.status, shouldTreatAsActive, {
              completionStateOverride: terminalOutcomeHints.get(event.sessionPath) ?? "finished",
            });
            terminalOutcomeHints.delete(event.sessionPath);
            if (completion) {
              notifyThreadCompletion(event.sessionPath, shouldTreatAsActive, completion.state);
            }
          }, IDLE_DEBOUNCE_MS));
          return;
        }

        clearPendingBackgroundIdle(event.sessionPath);
        terminalOutcomeHints.delete(event.sessionPath);
        const completion = activityStore.handleStatusEvent(event.sessionPath, event.status, isActive);
        if (completion) {
          notifyThreadCompletion(event.sessionPath, isActive, completion.state);
        }
      } else if (event.type === "error") {
        clearPendingBackgroundIdle(event.sessionPath);
        terminalOutcomeHints.delete(event.sessionPath);
        const completion = activityStore.handleErrorEvent(event.sessionPath, isActive);
        if (completion) {
          notifyThreadCompletion(event.sessionPath, isActive, completion.state);
        }
      } else if (event.type === "compaction_start") {
        clearPendingBackgroundIdle(event.sessionPath);
        terminalOutcomeHints.delete(event.sessionPath);
        activityStore.handleStatusEvent(event.sessionPath, "running", isActive, { suppressCompletion: true });
      } else if (event.type === "compaction_end") {
        clearPendingBackgroundIdle(event.sessionPath);
        activityStore.handleStatusEvent(event.sessionPath, "idle", isActive, { suppressCompletion: true });
      } else if (event.type === "turn_start") {
        terminalOutcomeHints.delete(event.sessionPath);
      } else if (event.type === "message_end") {
        terminalOutcomeHints.set(event.sessionPath, "finished");
      } else if (event.type === "tool_end") {
        terminalOutcomeHints.set(event.sessionPath, event.isError ? "error" : "finished");
      }
    });

    const offSessionListChanged = api.onSessionListChanged((workspaceId, sessions) => {
      useSessionStore.getState().replaceWorkspaceSessions(workspaceId, sessions);
    });

    const offWorkspaceListChanged = api.onWorkspaceListChanged((workspaces) => {
      const previousWorkspaces = useWorkspaceStore.getState().workspaces;
      const nextWorkspaceIds = workspaces.map((workspace) => workspace.id);
      const removedWorkspaces = previousWorkspaces.filter(
        (workspace) => !nextWorkspaceIds.includes(workspace.id),
      );

      if (removedWorkspaces.length > 0) {
        useSessionStore.getState().pruneWorkspaces(nextWorkspaceIds);
        const activityStore = useSessionActivityStore.getState();
        for (const workspace of removedWorkspaces) {
          const normalizedCwd = workspace.cwd.replace(/[\\/]+$/, "");
          activityStore.removeSessionsByPrefix(`${normalizedCwd}/.pi/sessions/`);
          activityStore.removeSessionsByPrefix(`${normalizedCwd}\\.pi\\sessions\\`);
        }
      }

      useWorkspaceStore.getState().replaceWorkspaces(workspaces);
    });

    const offUtilityStatus = api.onUtilityStatus((status) => {
      useUiStore.getState().setUtilityStatus(status);
    });

    return () => {
      for (const timer of pendingBackgroundIdle.values()) {
        clearTimeout(timer);
      }
      pendingBackgroundIdle.clear();
      terminalOutcomeHints.clear();
      offSessionEvent();
      offSessionListChanged();
      offWorkspaceListChanged();
      offUtilityStatus();
    };
  }, []);
}
