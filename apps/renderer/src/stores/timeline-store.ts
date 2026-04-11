import { create } from "zustand";
import type { ModelRef, SessionEvent, SessionSnapshot, SessionStats, TimelineMessage, TimelineNode } from "@picode/shared";

type TimelineStatus = "idle" | "running" | "error";

interface TimelineStore {
  nodes: TimelineNode[];
  streamingMessageId: string | null;
  streamingText: string;
  streamingThinking: string;
  status: TimelineStatus;
  stats: SessionStats | null;
  model: ModelRef | null;
  thinkingLevel: string | null;
  error: string | null;
  loadSnapshot: (snapshot: SessionSnapshot) => void;
  clear: () => void;
  appendUserMessage: (text: string, images?: string[]) => void;
  setModel: (model: ModelRef | null) => void;
  setThinkingLevel: (level: string | null) => void;
  handleEvent: (event: SessionEvent) => void;
}

const IDLE_DEBOUNCE_MS = 800;

type StoreSetter = (
  partial:
    | TimelineStore
    | Partial<TimelineStore>
    | ((state: TimelineStore) => TimelineStore | Partial<TimelineStore>),
  replace?: false,
) => void;
type PendingMessageDelta = {
  messageId: string;
  textDelta: string;
  thinkingDelta: string;
};

let idleDebounceTimer: ReturnType<typeof setTimeout> | undefined;
let idleDebounceToken = 0;
let pendingMessageDelta: PendingMessageDelta | null = null;
let pendingMessageDeltaFlushHandle: number | ReturnType<typeof setTimeout> | undefined;
let pendingMessageDeltaUsesAnimationFrame = false;

const cancelPendingIdle = () => {
  if (idleDebounceTimer) {
    clearTimeout(idleDebounceTimer);
    idleDebounceTimer = undefined;
  }
  idleDebounceToken += 1;
};

const cancelPendingMessageDeltaFlush = () => {
  if (pendingMessageDeltaFlushHandle == null) {
    return;
  }

  if (pendingMessageDeltaUsesAnimationFrame && typeof window !== "undefined") {
    window.cancelAnimationFrame(pendingMessageDeltaFlushHandle as number);
  } else {
    clearTimeout(pendingMessageDeltaFlushHandle as ReturnType<typeof setTimeout>);
  }

  pendingMessageDeltaFlushHandle = undefined;
  pendingMessageDeltaUsesAnimationFrame = false;
};

const resetPendingMessageDelta = () => {
  cancelPendingMessageDeltaFlush();
  pendingMessageDelta = null;
};

const flushPendingMessageDelta = (set: StoreSetter) => {
  cancelPendingMessageDeltaFlush();

  if (!pendingMessageDelta) {
    return;
  }

  const delta = pendingMessageDelta;
  pendingMessageDelta = null;

  set((state) => ({
    streamingMessageId: state.streamingMessageId ?? delta.messageId,
    streamingText: state.streamingText + delta.textDelta,
    streamingThinking: state.streamingThinking + delta.thinkingDelta,
    status: "running",
  }));
};

const schedulePendingMessageDeltaFlush = (set: StoreSetter) => {
  if (pendingMessageDeltaFlushHandle != null) {
    return;
  }

  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    pendingMessageDeltaUsesAnimationFrame = true;
    pendingMessageDeltaFlushHandle = window.requestAnimationFrame(() => {
      flushPendingMessageDelta(set);
    });
    return;
  }

  pendingMessageDeltaUsesAnimationFrame = false;
  pendingMessageDeltaFlushHandle = setTimeout(() => {
    flushPendingMessageDelta(set);
  }, 16);
};

const queueMessageDelta = (
  set: StoreSetter,
  event: Extract<SessionEvent, { type: "message_delta" }>,
) => {
  cancelPendingIdle();

  if (!pendingMessageDelta || pendingMessageDelta.messageId !== event.messageId) {
    flushPendingMessageDelta(set);
    pendingMessageDelta = {
      messageId: event.messageId,
      textDelta: event.textDelta,
      thinkingDelta: event.thinkingDelta ?? "",
    };
  } else {
    pendingMessageDelta = {
      messageId: pendingMessageDelta.messageId,
      textDelta: pendingMessageDelta.textDelta + event.textDelta,
      thinkingDelta: pendingMessageDelta.thinkingDelta + (event.thinkingDelta ?? ""),
    };
  }

  schedulePendingMessageDeltaFlush(set);
};

const finalizePendingToolCalls = (nodes: TimelineNode[], result: "Completed" | "Aborted", isError: boolean): TimelineNode[] =>
  nodes.map((node) =>
    node.type === "tool_call"
      ? {
          type: "tool_result" as const,
          id: node.id,
          toolCallId: node.toolCallId,
          toolName: node.toolName,
          args: node.args,
          result,
          isError,
        }
      : node,
  );

const generateTimelineId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const toTimelineNode = (message: TimelineMessage): TimelineNode => {
  switch (message.role) {
    case "user":
      return {
        type: "user",
        id: message.id,
        text: message.text,
        images: message.images,
        timestamp: message.timestamp,
      };
    case "system":
      return {
        type: "system",
        id: message.id,
        text: message.text,
        timestamp: message.timestamp,
      };
    case "assistant":
    default:
      return {
        type: "assistant",
        id: message.id,
        text: message.text,
        thinking: message.thinking,
        timestamp: message.timestamp,
      };
  }
};

const replaceAssistantNode = (nodes: TimelineNode[], nodeId: string, nextNode: TimelineNode): TimelineNode[] => {
  const index = nodes.findIndex((node) => node.type === "assistant" && node.id === nodeId);
  if (index === -1) {
    return [...nodes, nextNode];
  }

  return nodes.map((node, currentIndex) => (currentIndex === index ? nextNode : node));
};

const findToolArgs = (nodes: TimelineNode[], toolCallId: string): unknown => {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if ((node.type === "tool_call" || node.type === "tool_result") && node.toolCallId === toolCallId) {
      return node.args;
    }
  }

  return undefined;
};

const updateToolPartialResult = (nodes: TimelineNode[], toolCallId: string, partialResult: unknown): TimelineNode[] => {
  // Find the LAST matching tool node (most recent)
  let targetIndex = -1;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if ((node.type === "tool_call" || node.type === "tool_result") && node.toolCallId === toolCallId) {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex === -1) return nodes;

  return nodes.map((node, i) => {
    if (i !== targetIndex) return node;
    if (node.type === "tool_call") {
      return { ...node, partialResult };
    }
    return node;
  });
};

const replaceToolNode = (nodes: TimelineNode[], toolCallId: string, nextNode: TimelineNode): TimelineNode[] => {
  let targetIndex = -1;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if ((node.type === "tool_call" || node.type === "tool_result") && node.toolCallId === toolCallId) {
      targetIndex = i;
      break;
    }
  }

  if (targetIndex === -1) {
    return [...nodes, nextNode];
  }

  return nodes.map((node, currentIndex) => (currentIndex === targetIndex ? nextNode : node));
};

export const useTimelineStore = create<TimelineStore>((set) => ({
  nodes: [],
  streamingMessageId: null,
  streamingText: "",
  streamingThinking: "",
  status: "idle",
  stats: null,
  model: null,
  thinkingLevel: null,
  error: null,
  loadSnapshot: (snapshot) => {
    cancelPendingIdle();
    resetPendingMessageDelta();
    set({
      nodes: snapshot.timeline,
      streamingMessageId: null,
      streamingText: "",
      streamingThinking: "",
      status: "idle",
      stats: snapshot.stats,
      model: snapshot.model,
      thinkingLevel: snapshot.thinkingLevel,
      error: null,
    });
  },
  clear: () => {
    cancelPendingIdle();
    resetPendingMessageDelta();
    set({
      nodes: [],
      streamingMessageId: null,
      streamingText: "",
      streamingThinking: "",
      status: "idle",
      stats: null,
      model: null,
      thinkingLevel: null,
      error: null,
    });
  },
  appendUserMessage: (text, images) => {
    const trimmed = text.trim();
    if (!trimmed && (!images || images.length === 0)) {
      return;
    }

    set((state) => ({
      nodes: [
        ...state.nodes,
        {
          type: "user",
          id: `local-user-${Date.now()}`,
          text: trimmed,
          images: images && images.length > 0 ? images : undefined,
          timestamp: new Date().toISOString(),
        },
      ],
    }));
  },
  setModel: (model) => {
    set({ model });
  },
  setThinkingLevel: (thinkingLevel) => {
    set({ thinkingLevel });
  },
  handleEvent: (event) => {
    switch (event.type) {
      case "status": {
        if (event.status === "idle") {
          flushPendingMessageDelta(set);
          cancelPendingIdle();
          const token = idleDebounceToken;
          idleDebounceTimer = setTimeout(() => {
            if (token !== idleDebounceToken) {
              return;
            }

            idleDebounceTimer = undefined;
            set((state) => ({
              status: "idle",
              error: null,
              nodes: finalizePendingToolCalls(state.nodes, "Completed", false),
              streamingMessageId: null,
              streamingText: "",
              streamingThinking: "",
            }));
          }, IDLE_DEBOUNCE_MS);
          return;
        }

        resetPendingMessageDelta();
        cancelPendingIdle();

        if (event.status === "running") {
          set({ status: "running", error: null });
          return;
        }

        set((state) => ({
          status: event.status,
          error: event.error ?? null,
          nodes: finalizePendingToolCalls(state.nodes, "Aborted", true),
          streamingMessageId: null,
          streamingText: "",
          streamingThinking: "",
        }));
        return;
      }
      case "turn_start": {
        // Any new turn means the agent is active — cancel any pending idle
        // and force status back to running so Stop button stays visible.
        cancelPendingIdle();
        set((state) => ({
          nodes: [...state.nodes, { type: "turn_start", id: generateTimelineId("turn-start") }],
          status: "running",
          error: null,
        }));
        return;
      }
      case "turn_end": {
        set((state) => ({
          nodes: [...state.nodes, { type: "turn_end", id: generateTimelineId("turn-end") }],
        }));
        return;
      }
      case "message_start": {
        // A new assistant message is starting — agent is definitely active.
        // Cancel any pending idle debounce and force status to running so the
        // composer Stop button stays available even if a stale idle event
        // arrived just before this.
        resetPendingMessageDelta();
        cancelPendingIdle();
        set((state) => ({
          nodes: state.nodes.some((node) => node.type === "assistant" && node.id === event.messageId)
            ? state.nodes
            : [...state.nodes, { type: "assistant", id: event.messageId, text: "" }],
          streamingMessageId: event.messageId,
          streamingText: "",
          streamingThinking: "",
          status: "running",
          error: null,
        }));
        return;
      }
      case "message_delta": {
        // Deltas imply active streaming — keep status running and ignore any
        // pending idle so Stop stays visible throughout the stream.
        queueMessageDelta(set, event);
        return;
      }
      case "message_end": {
        resetPendingMessageDelta();
        const finalNode = toTimelineNode(event.message);
        set((state) => ({
          nodes: replaceAssistantNode(state.nodes, event.messageId, finalNode),
          streamingMessageId: null,
          streamingText: "",
          streamingThinking: "",
          error: null,
        }));
        return;
      }
      case "tool_start": {
        // A new tool call means the agent is mid-turn. Force running status
        // and cancel any pending idle so Stop stays visible.
        cancelPendingIdle();
        set((state) => ({
          nodes: [
            ...state.nodes,
            {
              type: "tool_call",
              id: `tool-call-${event.toolCallId}`,
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              args: event.args,
              partialResult: undefined,
            },
          ],
          status: "running",
        }));
        return;
      }
      case "tool_update": {
        // Tool progress events imply active work — keep status running.
        cancelPendingIdle();
        set((state) => ({
          nodes: updateToolPartialResult(state.nodes, event.toolCallId, event.partialResult),
          status: "running",
        }));
        return;
      }
      case "tool_end": {
        set((state) => {
          const nextNode: TimelineNode = {
            type: "tool_result",
            id: `tool-result-${event.toolCallId}`,
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: findToolArgs(state.nodes, event.toolCallId),
            result: event.result,
            isError: event.isError,
            details: event.details,
          };

          return {
            nodes: replaceToolNode(state.nodes, event.toolCallId, nextNode),
          };
        });
        return;
      }
      case "cost_update": {
        set({ stats: event.stats });
        return;
      }
      case "queue_update": {
        return;
      }
      case "compaction_start": {
        resetPendingMessageDelta();
        cancelPendingIdle();
        set({ status: "running" });
        return;
      }
      case "compaction_end": {
        resetPendingMessageDelta();
        cancelPendingIdle();
        set((state) => ({ status: state.status === "error" ? state.status : "idle" }));
        return;
      }
      case "error": {
        resetPendingMessageDelta();
        cancelPendingIdle();
        set((state) => ({
          status: "error",
          error: event.error,
          nodes: finalizePendingToolCalls(state.nodes, "Aborted", true),
          streamingMessageId: null,
          streamingText: "",
          streamingThinking: "",
        }));
        return;
      }
      default: {
        return;
      }
    }
  },
}));
