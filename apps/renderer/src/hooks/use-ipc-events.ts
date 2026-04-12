import { useEffect } from "react";
import { api } from "../api";
import { useSessionActivityStore, type ThreadCompletionState as SessionCompletionState } from "../stores/session-activity-store";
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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const extractToolPath = (args: unknown): string | null => {
  if (!isRecord(args)) {
    return null;
  }

  const path = args.path ?? args.file_path;
  return typeof path === "string" && path.length > 0 ? path : null;
};

const hasChangedLinesInDiff = (diff: string): boolean => diff.split(/\r?\n/).some((rawLine) => {
  if (rawLine.length === 0) return false;
  if (rawLine.startsWith("+++") || rawLine.startsWith("---") || rawLine.startsWith("@@")) return false;
  return rawLine[0] === "+" || rawLine[0] === "-";
});

const toolResultHasFileChangeSignal = (toolName: string, args: unknown, result: unknown, details: unknown): boolean => {
  const normalizedToolName = toolName.toLowerCase();
  if (normalizedToolName !== "edit" && normalizedToolName !== "write") {
    return false;
  }

  if (!extractToolPath(args)) {
    return false;
  }

  const diffText = isRecord(details) && typeof details.diff === "string" ? details.diff : "";
  if (diffText) {
    return hasChangedLinesInDiff(diffText);
  }

  return normalizedToolName === "write";
};

function notifyThreadCompletion(sessionPath: string, isActiveSession: boolean, state: SessionCompletionState) {
  if (state === "needs_input") {
    return;
  }

  if (!useSettingsStore.getState().shouldNotifyThreadCompletion(isActiveSession)) {
    return;
  }

  const { workspaceId, label } = resolveSessionContext(sessionPath);
  useToastStore.getState().addToast(
    state === "error" ? `${label} failed` : state === "review_needed" ? `${label} ready for review` : `${label} finished`,
    state === "error" ? "error" : state === "review_needed" ? "warning" : "info",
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
    const terminalOutcomeHints = new Map<string, Extract<SessionCompletionState, "finished" | "review_needed" | "error">>();
    const toolArgsBySession = new Map<string, Map<string, unknown>>();

    const clearPendingBackgroundIdle = (sessionPath: string) => {
      const timer = pendingBackgroundIdle.get(sessionPath);
      if (timer) {
        clearTimeout(timer);
        pendingBackgroundIdle.delete(sessionPath);
      }
    };

    const clearToolArgs = (sessionPath: string, toolCallId?: string) => {
      if (toolCallId) {
        const sessionToolArgs = toolArgsBySession.get(sessionPath);
        if (!sessionToolArgs) {
          return;
        }
        sessionToolArgs.delete(toolCallId);
        if (sessionToolArgs.size === 0) {
          toolArgsBySession.delete(sessionPath);
        }
        return;
      }

      toolArgsBySession.delete(sessionPath);
    };

    const getToolArgs = (sessionPath: string, toolCallId: string): unknown => toolArgsBySession.get(sessionPath)?.get(toolCallId);

    const setToolArgs = (sessionPath: string, toolCallId: string, args: unknown) => {
      const sessionToolArgs = toolArgsBySession.get(sessionPath) ?? new Map<string, unknown>();
      sessionToolArgs.set(toolCallId, args);
      toolArgsBySession.set(sessionPath, sessionToolArgs);
    };

    const clearNeedsInput = (sessionPath: string) => {
      useSessionActivityStore.getState().clearNeedsInput(sessionPath);
    };

    const resumeNeedsInput = (sessionPath: string, isActiveSession: boolean) => {
      const activity = useSessionActivityStore.getState().activities[sessionPath];
      if (activity?.completionState === "needs_input") {
        useSessionActivityStore.getState().handleStatusEvent(sessionPath, "running", isActiveSession, {
          suppressCompletion: true,
        });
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
            clearToolArgs(event.sessionPath);
            if (completion) {
              notifyThreadCompletion(event.sessionPath, shouldTreatAsActive, completion.state);
            }
          }, IDLE_DEBOUNCE_MS));
          return;
        }

        clearPendingBackgroundIdle(event.sessionPath);
        const previousActivity = activityStore.activities[event.sessionPath];
        const isResumeFromNeedsInput = event.status === "running" && previousActivity?.completionState === "needs_input";
        if (!isResumeFromNeedsInput) {
          terminalOutcomeHints.delete(event.sessionPath);
          clearToolArgs(event.sessionPath);
        }
        if (event.status === "running") {
          clearNeedsInput(event.sessionPath);
        }
        const completion = activityStore.handleStatusEvent(event.sessionPath, event.status, isActive);
        if (completion) {
          notifyThreadCompletion(event.sessionPath, isActive, completion.state);
        }
      } else if (event.type === "error") {
        clearPendingBackgroundIdle(event.sessionPath);
        terminalOutcomeHints.delete(event.sessionPath);
        clearToolArgs(event.sessionPath);
        const completion = activityStore.handleErrorEvent(event.sessionPath, isActive);
        if (completion) {
          notifyThreadCompletion(event.sessionPath, isActive, completion.state);
        }
      } else if (event.type === "compaction_start") {
        clearPendingBackgroundIdle(event.sessionPath);
        terminalOutcomeHints.delete(event.sessionPath);
        clearToolArgs(event.sessionPath);
        clearNeedsInput(event.sessionPath);
        activityStore.handleStatusEvent(event.sessionPath, "running", isActive, { suppressCompletion: true });
      } else if (event.type === "compaction_end") {
        clearPendingBackgroundIdle(event.sessionPath);
        activityStore.handleStatusEvent(event.sessionPath, "idle", isActive, { suppressCompletion: true });
      } else if (event.type === "turn_start") {
        resumeNeedsInput(event.sessionPath, isActive);
        clearNeedsInput(event.sessionPath);
      } else if (event.type === "message_start" || event.type === "message_delta" || event.type === "message_end") {
        resumeNeedsInput(event.sessionPath, isActive);
        clearNeedsInput(event.sessionPath);
        const currentHint = terminalOutcomeHints.get(event.sessionPath);
        if (event.type === "message_end" && currentHint !== "review_needed") {
          terminalOutcomeHints.set(event.sessionPath, "finished");
        }
      } else if (event.type === "tool_start") {
        resumeNeedsInput(event.sessionPath, isActive);
        clearNeedsInput(event.sessionPath);
        setToolArgs(event.sessionPath, event.toolCallId, event.args);
      } else if (event.type === "tool_update") {
        resumeNeedsInput(event.sessionPath, isActive);
        clearNeedsInput(event.sessionPath);
      } else if (event.type === "tool_end") {
        resumeNeedsInput(event.sessionPath, isActive);
        clearNeedsInput(event.sessionPath);
        const args = getToolArgs(event.sessionPath, event.toolCallId);
        clearToolArgs(event.sessionPath, event.toolCallId);

        if (event.isError) {
          terminalOutcomeHints.set(event.sessionPath, "error");
        } else if (toolResultHasFileChangeSignal(event.toolName, args, event.result, event.details)) {
          terminalOutcomeHints.set(event.sessionPath, "review_needed");
        } else if (terminalOutcomeHints.get(event.sessionPath) !== "review_needed") {
          terminalOutcomeHints.set(event.sessionPath, "finished");
        }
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
      toolArgsBySession.clear();
      offSessionEvent();
      offSessionListChanged();
      offWorkspaceListChanged();
      offUtilityStatus();
    };
  }, []);
}
