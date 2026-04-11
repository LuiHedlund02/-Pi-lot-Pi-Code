import { useEffect } from "react";
import { api } from "../api";
import { useSessionActivityStore } from "../stores/session-activity-store";
import { useSessionStore } from "../stores/session-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUiStore } from "../stores/ui-store";
import { useWorkspaceStore } from "../stores/workspace-store";

export function useIpcEvents(): void {
  useEffect(() => {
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
        activityStore.handleStatusEvent(event.sessionPath, event.status, isActive);
      } else if (event.type === "error") {
        activityStore.handleErrorEvent(event.sessionPath, isActive);
      } else if (event.type === "compaction_start") {
        activityStore.handleStatusEvent(event.sessionPath, "running", isActive);
      } else if (event.type === "compaction_end") {
        activityStore.handleStatusEvent(event.sessionPath, "idle", isActive);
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
      offSessionEvent();
      offSessionListChanged();
      offWorkspaceListChanged();
      offUtilityStatus();
    };
  }, []);
}
