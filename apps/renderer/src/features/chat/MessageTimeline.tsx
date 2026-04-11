import type { TimelineNode } from "@picode/shared";
import { useVirtualizer, measureElement as measureVirtualElement } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { useAutoScroll } from "../../hooks/use-auto-scroll";
import { useSessionStore } from "../../stores/session-store";
import { useTimelineStore, type ThreadCompletion } from "../../stores/timeline-store";
import { deriveTimelineGroups, estimateTimelineGroupHeight, type TimelineGroup } from "./MessageTimeline.logic";
import { AssistantMessage } from "./AssistantMessage";
import { ThinkingBlock } from "./ThinkingBlock";
import { ToolCard } from "./ToolCard";
import { ResponseGroup } from "./TurnGroup";
import { UserMessage } from "./UserMessage";

const ALWAYS_UNVIRTUALIZED_TAIL_GROUPS = 8;

function renderStandaloneNode(
  node: TimelineNode,
  streamingMessageId: string | null,
  streamingText: string,
  streamingThinking: string,
) {
  switch (node.type) {
    case "assistant":
      return (
        <AssistantMessage
          key={node.id}
          id={node.id}
          isStreaming={node.id === streamingMessageId}
          streamingText={streamingText}
          streamingThinking={streamingThinking}
          text={node.text}
          thinking={node.thinking}
        />
      );
    case "tool_call":
      return (
        <ToolCard
          key={node.id}
          args={node.args}
          partialResult={node.partialResult}
          toolCallId={node.toolCallId}
          toolName={node.toolName}
        />
      );
    case "tool_result":
      return (
        <ToolCard
          key={node.id}
          args={node.args}
          details={node.details}
          isError={node.isError}
          result={node.result}
          toolCallId={node.toolCallId}
          toolName={node.toolName}
        />
      );
    case "thinking":
      return <ThinkingBlock key={node.id} text={node.text} />;
    case "system":
      return (
        <div key={node.id} className="mb-4 rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {node.text}
        </div>
      );
    default:
      return null;
  }
}

function renderTimelineGroup(
  group: TimelineGroup,
  index: number,
  lastResponseIndex: number,
  status: "idle" | "running" | "error",
  streamingMessageId: string | null,
  streamingText: string,
  streamingThinking: string,
  threadCompletion: ThreadCompletion | null,
) {
  if (group.type === "user") {
    return <UserMessage key={group.key} images={group.node.images} text={group.node.text} />;
  }

  if (group.type === "response") {
    return (
      <ResponseGroup
        key={group.key}
        isActive={status === "running" && index === lastResponseIndex}
        isStreaming={index === lastResponseIndex && Boolean(streamingMessageId)}
        nodes={group.nodes}
        streamingMessageId={streamingMessageId}
        streamingText={streamingText}
        streamingThinking={streamingThinking}
        threadCompletion={index === lastResponseIndex ? threadCompletion : null}
        userTimestamp={group.userTimestamp}
      />
    );
  }

  return null;
}

export function MessageTimeline() {
  const nodes = useTimelineStore((state) => state.nodes);
  const status = useTimelineStore((state) => state.status);
  const streamingMessageId = useTimelineStore((state) => state.streamingMessageId);
  const streamingText = useTimelineStore((state) => state.streamingText);
  const streamingThinking = useTimelineStore((state) => state.streamingThinking);
  const threadCompletion = useTimelineStore((state) => state.threadCompletion);
  const activeSessionPath = useSessionStore((state) => state.activeSessionPath);
  const timelineRootRef = useRef<HTMLDivElement | null>(null);
  const [timelineWidthPx, setTimelineWidthPx] = useState<number | null>(null);

  const groups = useMemo(() => deriveTimelineGroups(nodes), [nodes]);
  const lastResponseIndex = useMemo(() => {
    let index = -1;
    for (let i = 0; i < groups.length; i += 1) {
      if (groups[i]?.type === "response") {
        index = i;
      }
    }
    return index;
  }, [groups]);

  const firstUnvirtualizedGroupIndex = useMemo(() => {
    const firstTailGroupIndex = Math.max(groups.length - ALWAYS_UNVIRTUALIZED_TAIL_GROUPS, 0);
    if (status !== "running" || lastResponseIndex < 0) {
      return firstTailGroupIndex;
    }

    const includeUserTrigger = groups[lastResponseIndex - 1]?.type === "user" ? lastResponseIndex - 1 : lastResponseIndex;
    return Math.min(firstTailGroupIndex, Math.max(includeUserTrigger, 0));
  }, [groups, lastResponseIndex, status]);

  const autoScrollDeps = useMemo(
    () => [nodes.length, status, streamingMessageId ?? "", streamingText, streamingThinking],
    [nodes.length, status, streamingMessageId, streamingText, streamingThinking],
  );

  const { scrollRef, bottomRef, isAtBottom, scrollToBottom } = useAutoScroll(
    autoScrollDeps,
    activeSessionPath,
  );

  useLayoutEffect(() => {
    const timelineRoot = timelineRootRef.current;
    if (!timelineRoot) return;

    const updateWidth = (nextWidth: number) => {
      setTimelineWidthPx((previousWidth) => {
        if (previousWidth !== null && Math.abs(previousWidth - nextWidth) < 0.5) {
          return previousWidth;
        }
        return nextWidth;
      });
    };

    updateWidth(timelineRoot.getBoundingClientRect().width);

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      updateWidth(timelineRoot.getBoundingClientRect().width);
    });
    observer.observe(timelineRoot);
    return () => {
      observer.disconnect();
    };
  }, [groups.length, status]);

  const virtualMeasurementScopeKey =
    timelineWidthPx === null ? "width:unknown" : `width:${Math.round(timelineWidthPx)}`;
  const groupVirtualizer = useVirtualizer({
    count: firstUnvirtualizedGroupIndex,
    getScrollElement: () => scrollRef.current,
    getItemKey: (index) => {
      const groupKey = groups[index]?.key ?? String(index);
      return `${virtualMeasurementScopeKey}:${groupKey}`;
    },
    estimateSize: (index) => estimateTimelineGroupHeight(groups[index]!, timelineWidthPx),
    measureElement: measureVirtualElement,
    overscan: 6,
    useAnimationFrameWithResizeObserver: true,
  });

  useEffect(() => {
    if (timelineWidthPx !== null) {
      groupVirtualizer.measure();
    }
  }, [groupVirtualizer, timelineWidthPx, groups.length]);

  useEffect(() => {
    if (!activeSessionPath) return;
    const frame1 = window.requestAnimationFrame(() => {
      const frame2 = window.requestAnimationFrame(() => {
        scrollToBottom("auto");
      });
      (frame1 as unknown as { next?: number }).next = frame2;
    });
    return () => {
      window.cancelAnimationFrame(frame1);
      const next = (frame1 as unknown as { next?: number }).next;
      if (typeof next === "number") {
        window.cancelAnimationFrame(next);
      }
    };
  }, [activeSessionPath, scrollToBottom]);

  const virtualItems = groupVirtualizer.getVirtualItems();
  const tailGroups = groups.slice(firstUnvirtualizedGroupIndex);

  return (
    <div ref={scrollRef} className="relative flex-1 overflow-y-auto" style={{ scrollPaddingBottom: "1rem" }}>
      <div ref={timelineRootRef} className="mx-auto max-w-3xl px-4 pt-6 pb-6">
        {firstUnvirtualizedGroupIndex > 0 ? (
          <div style={{ height: groupVirtualizer.getTotalSize(), position: "relative" }}>
            {virtualItems.map((item) => {
              const group = groups[item.index];
              if (!group) {
                return null;
              }

              return (
                <div
                  key={item.key}
                  ref={groupVirtualizer.measureElement}
                  data-index={item.index}
                  style={{
                    left: 0,
                    position: "absolute",
                    top: 0,
                    transform: `translateY(${item.start}px)`,
                    width: "100%",
                  }}
                >
                  {renderTimelineGroup(
                    group,
                    item.index,
                    lastResponseIndex,
                    status,
                    streamingMessageId,
                    streamingText,
                    streamingThinking,
                    threadCompletion,
                  )}
                </div>
              );
            })}
          </div>
        ) : null}

        {tailGroups.map((group, index) =>
          renderTimelineGroup(
            group,
            firstUnvirtualizedGroupIndex + index,
            lastResponseIndex,
            status,
            streamingMessageId,
            streamingText,
            streamingThinking,
            threadCompletion,
          ),
        )}

        {lastResponseIndex < 0 && threadCompletion ? (
          <ResponseGroup
            key="thread-completion-fallback"
            isActive={false}
            isStreaming={false}
            nodes={[]}
            streamingMessageId={null}
            streamingText=""
            streamingThinking=""
            threadCompletion={threadCompletion}
          />
        ) : null}

        <div ref={bottomRef} className="h-px w-full" />
      </div>

      {!isAtBottom ? (
        <button
          aria-label="Scroll to bottom"
          className="absolute bottom-4 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-lg transition-all hover:bg-muted hover:text-foreground"
          onClick={() => {
            scrollToBottom();
          }}
          type="button"
        >
          <ArrowDown className="size-3.5" />
          <span>Jump to bottom</span>
        </button>
      ) : null}
    </div>
  );
}
