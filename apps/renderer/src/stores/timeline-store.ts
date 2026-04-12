import { create } from "zustand";
import type { ModelRef, SessionEvent, SessionSnapshot, SessionStats, TimelineMessage, TimelineNode } from "@picode/shared";

type TimelineStatus = "idle" | "running" | "error";
export type ThreadCompletionState = "completed" | "finished" | "review_needed" | "needs_input" | "error";

export interface ThreadCompletion {
  state: ThreadCompletionState;
  finishedAt: string | null;
  detail?: string | null;
}

interface TimelineStore {
  nodes: TimelineNode[];
  streamingMessageId: string | null;
  streamingText: string;
  streamingThinking: string;
  status: TimelineStatus;
  threadCompletion: ThreadCompletion | null;
  pendingThreadCompletionAt: string | null;
  stats: SessionStats | null;
  model: ModelRef | null;
  thinkingLevel: string | null;
  error: string | null;
  loadSnapshot: (snapshot: SessionSnapshot, fallbackThreadCompletion?: ThreadCompletion | null) => void;
  clear: () => void;
  setNeedsInput: () => void;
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
    threadCompletion: clearNeedsInputCompletion(state.threadCompletion),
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

const getLatestNodeTimestamp = (nodes: TimelineNode[]): string | null => {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (
      (node?.type === "assistant" || node?.type === "thinking" || node?.type === "system" || node?.type === "user")
      && typeof node.timestamp === "string"
    ) {
      return node.timestamp;
    }
  }

  return null;
};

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

const toolResultHasFileChangeSignal = (node: TimelineNode): boolean => {
  if (node.type !== "tool_result" || node.isError) {
    return false;
  }

  const toolName = node.toolName?.toLowerCase?.() ?? "";
  if (toolName !== "edit" && toolName !== "write") {
    return false;
  }

  if (!extractToolPath(node.args)) {
    return false;
  }

  const diffText = isRecord(node.details) && typeof node.details.diff === "string" ? node.details.diff : "";
  if (diffText) {
    return hasChangedLinesInDiff(diffText);
  }

  return toolName === "write";
};

const inferSuccessfulThreadCompletionState = (nodes: TimelineNode[]): Extract<ThreadCompletionState, "finished" | "review_needed"> =>
  nodes.some(toolResultHasFileChangeSignal) ? "review_needed" : "finished";

const clearNeedsInputCompletion = (threadCompletion: ThreadCompletion | null): ThreadCompletion | null => (
  threadCompletion?.state === "needs_input" ? null : threadCompletion
);

const inferThreadCompletionFromNodes = (nodes: TimelineNode[]): ThreadCompletion | null => {
  let lastUserIndex = -1;

  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i]?.type === "user") {
      lastUserIndex = i;
    }
  }

  if (lastUserIndex === -1 || lastUserIndex >= nodes.length - 1) {
    return null;
  }

  const terminalNodes = nodes.slice(lastUserIndex + 1);
  const completedToolCallIds = new Set(
    terminalNodes
      .filter((node): node is Extract<TimelineNode, { type: "tool_result" }> => node.type === "tool_result")
      .map((node) => node.toolCallId),
  );

  const hasPendingToolCalls = terminalNodes.some(
    (node) => node.type === "tool_call" && !completedToolCallIds.has(node.toolCallId),
  );
  if (hasPendingToolCalls) {
    return null;
  }

  const lastTerminalNode = [...terminalNodes].reverse().find((node) =>
    node.type === "assistant" || node.type === "system" || node.type === "tool_result",
  );
  if (!lastTerminalNode) {
    return null;
  }

  return {
    state: lastTerminalNode.type === "tool_result" && lastTerminalNode.isError
      ? "error"
      : inferSuccessfulThreadCompletionState(terminalNodes),
    finishedAt: getLatestNodeTimestamp(nodes),
    detail: null,
  };
};

export const useTimelineStore = create<TimelineStore>((set) => ({
  nodes: [],
  streamingMessageId: null,
  streamingText: "",
  streamingThinking: "",
  status: "idle",
  threadCompletion: null,
  pendingThreadCompletionAt: null,
  stats: null,
  model: null,
  thinkingLevel: null,
  error: null,
  loadSnapshot: (snapshot, fallbackThreadCompletion) => {
    cancelPendingIdle();
    resetPendingMessageDelta();
    const inferredThreadCompletion = inferThreadCompletionFromNodes(snapshot.timeline);
    set({
      nodes: snapshot.timeline,
      streamingMessageId: null,
      streamingText: "",
      streamingThinking: "",
      status: "idle",
      threadCompletion: fallbackThreadCompletion?.state === "needs_input"
        ? fallbackThreadCompletion
        : inferredThreadCompletion ?? fallbackThreadCompletion ?? null,
      pendingThreadCompletionAt: null,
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
      threadCompletion: null,
      pendingThreadCompletionAt: null,
      stats: null,
      model: null,
      thinkingLevel: null,
      error: null,
    });
  },
  setNeedsInput: () => {
    cancelPendingIdle();
    resetPendingMessageDelta();
    set((state) => (state.status === "error"
      ? state
      : {
          status: "idle",
          threadCompletion: {
            state: "needs_input",
            finishedAt: new Date().toISOString(),
            detail: null,
          },
          pendingThreadCompletionAt: null,
          error: null,
        }));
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
      threadCompletion: null,
      pendingThreadCompletionAt: null,
      error: null,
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
            set((state) => {
              const awaitingInput = state.threadCompletion?.state === "needs_input";
              const nextNodes = awaitingInput ? state.nodes : finalizePendingToolCalls(state.nodes, "Completed", false);
              const inferredThreadCompletion = awaitingInput ? null : inferThreadCompletionFromNodes(nextNodes);

              return {
                status: "idle",
                threadCompletion: awaitingInput
                  ? state.threadCompletion
                  : inferredThreadCompletion
                    ?? (state.pendingThreadCompletionAt
                      ? {
                          state: inferSuccessfulThreadCompletionState(nextNodes),
                          finishedAt: state.pendingThreadCompletionAt,
                          detail: null,
                        }
                      : state.threadCompletion),
                pendingThreadCompletionAt: null,
                error: null,
                nodes: nextNodes,
                streamingMessageId: null,
                streamingText: "",
                streamingThinking: "",
              };
            });
          }, IDLE_DEBOUNCE_MS);
          return;
        }

        resetPendingMessageDelta();
        cancelPendingIdle();

        if (event.status === "running") {
          set({
            status: "running",
            threadCompletion: null,
            pendingThreadCompletionAt: null,
            error: null,
          });
          return;
        }

        set((state) => ({
          status: event.status,
          threadCompletion: {
            state: "error",
            finishedAt: new Date().toISOString(),
            detail: event.error ?? null,
          },
          pendingThreadCompletionAt: null,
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
          threadCompletion: null,
          pendingThreadCompletionAt: null,
          error: null,
        }));
        return;
      }
      case "turn_end": {
        set((state) => ({
          nodes: [...state.nodes, { type: "turn_end", id: generateTimelineId("turn-end") }],
          pendingThreadCompletionAt: new Date().toISOString(),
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
          threadCompletion: null,
          pendingThreadCompletionAt: null,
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
          threadCompletion: clearNeedsInputCompletion(state.threadCompletion),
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
          threadCompletion: null,
          pendingThreadCompletionAt: null,
          error: null,
        }));
        return;
      }
      case "tool_update": {
        // Tool progress events imply active work — keep status running.
        cancelPendingIdle();
        set((state) => ({
          nodes: updateToolPartialResult(state.nodes, event.toolCallId, event.partialResult),
          status: "running",
          threadCompletion: clearNeedsInputCompletion(state.threadCompletion),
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
            threadCompletion: clearNeedsInputCompletion(state.threadCompletion),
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
        set({
          status: "running",
          threadCompletion: null,
          pendingThreadCompletionAt: null,
          error: null,
        });
        return;
      }
      case "compaction_end": {
        resetPendingMessageDelta();
        cancelPendingIdle();
        set((state) => ({
          status: state.status === "error" ? state.status : "idle",
          threadCompletion: clearNeedsInputCompletion(state.threadCompletion),
        }));
        return;
      }
      case "error": {
        resetPendingMessageDelta();
        cancelPendingIdle();
        set((state) => ({
          status: "error",
          threadCompletion: {
            state: "error",
            finishedAt: new Date().toISOString(),
            detail: event.error,
          },
          pendingThreadCompletionAt: null,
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
