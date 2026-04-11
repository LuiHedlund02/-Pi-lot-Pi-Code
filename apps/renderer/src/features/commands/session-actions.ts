import { Eraser, Minimize2, type LucideIcon } from "lucide-react";
import { api } from "../../api";
import { useSessionStore } from "../../stores/session-store";
import { useToastStore } from "../../stores/toast-store";

/**
 * A session action is a slash command that runs immediately on selection
 * (instead of being inserted as text into the composer). It is a renderer-only
 * concept and surfaces in the slash dropdown alongside Workflow commands but
 * in its own visually-separated section.
 *
 * To add a new action: append a new SessionAction object to SESSION_ACTIONS.
 * The dispatch function MUST be self-contained — it reads what it needs from
 * stores via getState() and calls api/store methods directly. It must not
 * throw; surface errors to the toast store instead.
 */
export interface SessionAction {
  /** Bare name (no leading slash). Displayed as "/{name}" in the UI. */
  name: string;
  /** Plain-language one-line description shown next to the name. */
  description: string;
  /** Discriminator for type narrowing in CommandList. */
  kind: "session-action";
  /** Lucide icon for the section badge. */
  Icon: LucideIcon;
  /** Called on Enter/click. Self-contained — gets context from stores. */
  dispatch: () => void | Promise<void>;
}

export const SESSION_ACTIONS: SessionAction[] = [
  {
    name: "compact",
    description: "Compact the conversation to free up context window space",
    kind: "session-action",
    Icon: Minimize2,
    dispatch: async () => {
      const sessionPath = useSessionStore.getState().activeSessionPath;
      if (!sessionPath) {
        useToastStore.getState().addToast("No active session to compact", "error", 3000);
        return;
      }

      try {
        await api.compact(sessionPath);
        // Pi will emit compaction_start/compaction_end events; the timeline
        // already renders these so no toast is needed for success.
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        useToastStore.getState().addToast(`Compact failed: ${msg}`, "error", 4000);
      }
    },
  },
  {
    name: "clear",
    description: "Start a fresh session in this workspace",
    kind: "session-action",
    Icon: Eraser,
    dispatch: async () => {
      const workspaceId = useSessionStore.getState().activeWorkspaceId;
      if (!workspaceId) {
        useToastStore.getState().addToast("No active workspace", "error", 3000);
        return;
      }

      try {
        await useSessionStore.getState().createSession(workspaceId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        useToastStore.getState().addToast(`Could not start new session: ${msg}`, "error", 4000);
      }
    },
  },
];
