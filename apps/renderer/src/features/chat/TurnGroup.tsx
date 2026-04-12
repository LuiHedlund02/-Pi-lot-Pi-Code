import type { TimelineNode } from "@picode/shared";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { AssistantMessage } from "./AssistantMessage";
import { ChangedFilesCard } from "./ChangedFilesCard";
import { CompactToolList, toolRowDomId } from "./CompactToolList";
import { ThinkingBlock } from "./ThinkingBlock";
import { WorkingIndicator } from "./WorkingIndicator";
import { computeTurnDiffFromToolNodes } from "./turn-diff-utils";
import type { ThreadCompletion } from "../../stores/timeline-store";
import { durationBetween, formatClockTime, formatDuration } from "./turn-utils";

// ── Types ──

interface ResponseGroupProps {
  nodes: TimelineNode[];
  isActive: boolean;
  isStreaming: boolean;
  streamingText: string;
  streamingThinking: string;
  streamingMessageId: string | null;
  /** Timestamp of the user message that triggered this response group, if any. */
  userTimestamp?: string;
  threadCompletion?: ThreadCompletion | null;
}

type ToolTimelineNode = Extract<TimelineNode, { type: "tool_call" | "tool_result" }>;
type RenderableTimelineNode = Extract<TimelineNode, { type: "assistant" | "thinking" | "system" }>;

interface TurnSection {
  key: string;
  contentNodes: RenderableTimelineNode[];
  toolNodes: ToolTimelineNode[];
}

// ── Helpers ──

function isToolNode(node: TimelineNode): node is ToolTimelineNode {
  return node.type === "tool_call" || node.type === "tool_result";
}

function isRenderableNode(node: TimelineNode): node is RenderableTimelineNode {
  return node.type === "assistant" || node.type === "thinking" || node.type === "system";
}

/** Split a flat node array into per-turn sections using turn_start/turn_end markers. */
function splitIntoTurns(nodes: TimelineNode[]): TurnSection[] {
  const sections: TurnSection[] = [];
  let current: { content: RenderableTimelineNode[]; tools: ToolTimelineNode[] } = { content: [], tools: [] };
  let turnIndex = 0;

  const flush = () => {
    if (current.content.length > 0 || current.tools.length > 0) {
      // Deduplicate tool nodes by toolCallId (keep latest)
      const deduped: ToolTimelineNode[] = [];
      const seen = new Map<string, number>();
      for (const t of current.tools) {
        const idx = seen.get(t.toolCallId);
        if (idx != null) {
          deduped[idx] = t;
        } else {
          seen.set(t.toolCallId, deduped.length);
          deduped.push(t);
        }
      }

      sections.push({
        key: `turn-${turnIndex}`,
        contentNodes: current.content,
        toolNodes: deduped,
      });
      turnIndex += 1;
    }
    current = { content: [], tools: [] };
  };

  for (const node of nodes) {
    if (node.type === "turn_start") {
      flush();
      continue;
    }
    if (node.type === "turn_end") {
      flush();
      continue;
    }
    if (isToolNode(node)) {
      current.tools.push(node);
    } else if (isRenderableNode(node)) {
      current.content.push(node);
    }
  }

  flush();
  return sections;
}

/** Find the latest assistant timestamp in a turn (used as the turn's "completed at"). */
function getTurnEndTimestamp(turn: TurnSection): string | undefined {
  for (let i = turn.contentNodes.length - 1; i >= 0; i -= 1) {
    const node = turn.contentNodes[i];
    if (node?.type === "assistant" && node.timestamp) return node.timestamp;
  }
  return undefined;
}

// ── Sub-components ──

function ContentNode({
  node,
  streamingMessageId,
  streamingText,
  streamingThinking,
  suppressStreamingText,
}: {
  node: RenderableTimelineNode;
  streamingMessageId: string | null;
  streamingText: string;
  streamingThinking: string;
  suppressStreamingText: boolean;
}) {
  switch (node.type) {
    case "assistant":
      return (
        <AssistantMessage
          id={node.id}
          isStreaming={node.id === streamingMessageId}
          streamingText={streamingText}
          streamingThinking={streamingThinking}
          suppressStreamingText={suppressStreamingText}
          text={node.text}
          thinking={node.thinking}
        />
      );
    case "thinking":
      return <ThinkingBlock text={node.text} />;
    case "system":
      return (
        <div className="mb-4 rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {node.text}
        </div>
      );
    default:
      return null;
  }
}

/**
 * Compact, muted footer with `H.MM.SS • duration` (matches the screenshot).
 * Hidden entirely when no timestamp is available.
 */
function TurnFooter({
  endTimestamp,
  durationMs,
}: {
  endTimestamp: string | undefined;
  durationMs: number | null;
}) {
  const time = formatClockTime(endTimestamp);
  if (!time) return null;
  const duration = durationMs != null ? formatDuration(durationMs) : "";
  return (
    <div className="mt-3 mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.05em] text-muted-foreground/50 select-none">
      <span>{time}</span>
      {duration ? (
        <>
          <span className="inline-block size-[2.5px] rounded-full bg-muted-foreground/35" />
          <span>{duration}</span>
        </>
      ) : null}
    </div>
  );
}

function ThreadStatusBlock({ completion }: { completion: ThreadCompletion }) {
  const tone = completion.state === "error"
    ? {
        icon: AlertTriangle,
        title: "Thread failed",
        panelClass: "border-red-500/30 bg-red-500/10 text-red-200",
        secondaryClass: "text-red-200/80",
        fallbackText: "The agent stopped with an error.",
      }
    : completion.state === "review_needed"
      ? {
          icon: CheckCircle2,
          title: "Review needed",
          panelClass: "border-amber-500/30 bg-amber-500/10 text-amber-100",
          secondaryClass: "text-amber-100/80",
          fallbackText: "Files changed successfully. Review them before moving on.",
        }
      : completion.state === "needs_input"
        ? {
            icon: AlertTriangle,
            title: "Needs input",
            panelClass: "border-sky-500/30 bg-sky-500/10 text-sky-100",
            secondaryClass: "text-sky-100/80",
            fallbackText: "An extension is waiting for your input.",
          }
        : {
            icon: CheckCircle2,
            title: completion.state === "finished" ? "Thread finished" : "Thread complete",
            panelClass: "border-emerald-500/25 bg-emerald-500/10 text-emerald-200",
            secondaryClass: "text-emerald-200/80",
            fallbackText: "The agent finished this thread.",
          };
  const Icon = tone.icon;
  const secondary = [completion.detail, formatClockTime(completion.finishedAt)].filter(Boolean).join(" • ");

  return (
    <div className={`mt-4 flex items-start gap-3 rounded-xl border px-3 py-3 text-sm ${tone.panelClass}`}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{tone.title}</div>
        <div className={`mt-1 text-xs ${tone.secondaryClass}`}>
          {secondary || tone.fallbackText}
        </div>
      </div>
    </div>
  );
}

// ── Main component ──

export function ResponseGroup({
  nodes,
  isActive,
  isStreaming,
  streamingText,
  streamingThinking,
  streamingMessageId,
  userTimestamp,
  threadCompletion,
}: ResponseGroupProps) {
  const turns = useMemo(() => splitIntoTurns(nodes), [nodes]);

  const hasStreamingThinking = streamingThinking.trim().length > 0;
  const hasStreamingText = streamingText.trim().length > 0;
  const lastTurnIndex = turns.length - 1;

  // Wall-clock start time captured the first time this response is rendered as
  // active. Used by `WorkingIndicator` so the live timer survives renders and
  // does not jump if the user message has no timestamp.
  const liveStartRef = useRef<number | null>(null);
  useEffect(() => {
    if (isActive && liveStartRef.current == null) {
      const userMs = userTimestamp ? new Date(userTimestamp).getTime() : NaN;
      liveStartRef.current = Number.isFinite(userMs) ? userMs : Date.now();
    }
    if (!isActive) {
      liveStartRef.current = null;
    }
  }, [isActive, userTimestamp]);

  return (
    <div role="region" aria-label="Agent response" className="mb-5">
      {turns.map((turn, turnIdx) => {
        const isLastTurn = turnIdx === lastTurnIndex;
        const hasContent = turn.contentNodes.length > 0;
        const hasTools = turn.toolNodes.length > 0;

        // Skip empty turns
        if (!hasContent && !hasTools) return null;

        return (
          <TurnSectionRenderer
            key={turn.key}
            turn={turn}
            turnIdx={turnIdx}
            turns={turns}
            isActive={isActive}
            isLastTurn={isLastTurn}
            streamingMessageId={streamingMessageId}
            streamingText={streamingText}
            streamingThinking={streamingThinking}
            userTimestamp={userTimestamp}
            liveStartRef={liveStartRef}
          />
        );
      })}

      {/* Pre-turn streaming state: assistant has started but no turn_start yet. */}
      {isActive && turns.length === 0 ? (
        <div>
          {hasStreamingThinking && !hasStreamingText ? (
            <div className="flex items-start gap-2 text-sm">
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
              <div className="min-w-0 flex-1">
                <div className="mb-1 text-xs font-medium text-primary">Reasoning</div>
                <div className="line-clamp-3 text-muted-foreground italic">{streamingThinking.slice(-300)}</div>
              </div>
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline size-4 animate-spin" />
              Thinking…
            </div>
          )}
          {liveStartRef.current != null ? (
            <WorkingIndicator startedAt={liveStartRef.current} />
          ) : null}
        </div>
      ) : null}

      {/* Empty trailing turn while streaming continues */}
      {isActive && isStreaming && turns.length > 0 && (() => {
        const lastTurn = turns[lastTurnIndex];
        const lastTurnEmpty = lastTurn && lastTurn.contentNodes.length === 0 && lastTurn.toolNodes.length === 0;
        if (!lastTurnEmpty) return null;
        return (
          <div>
            {hasStreamingThinking && !hasStreamingText ? (
              <div className="flex items-start gap-2 text-sm">
                <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 text-xs font-medium text-primary">Reasoning</div>
                  <div className="line-clamp-3 text-muted-foreground italic">{streamingThinking.slice(-300)}</div>
                </div>
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">
                <Loader2 className="mr-2 inline size-4 animate-spin" />
                Thinking…
              </div>
            )}
          </div>
        );
      })()}

      {threadCompletion ? <ThreadStatusBlock completion={threadCompletion} /> : null}
    </div>
  );
}

// ── Per-turn renderer ──
//
// Pulled out into its own component so each turn can own its own
// `expandedToolRows` state (used by both `ChangedFilesCard` and
// `CompactToolList`) without lifting it to the whole response group.

interface TurnSectionRendererProps {
  turn: TurnSection;
  turnIdx: number;
  turns: TurnSection[];
  isActive: boolean;
  isLastTurn: boolean;
  streamingMessageId: string | null;
  streamingText: string;
  streamingThinking: string;
  userTimestamp?: string;
  liveStartRef: MutableRefObject<number | null>;
}

function TurnSectionRenderer({
  turn,
  turnIdx,
  turns,
  isActive,
  isLastTurn,
  streamingMessageId,
  streamingText,
  streamingThinking,
  userTimestamp,
  liveStartRef,
}: TurnSectionRendererProps) {
  const hasTools = turn.toolNodes.length > 0;

  // Derive the changed-files list once per turn toolNodes change.
  const changedFiles = useMemo(
    () => computeTurnDiffFromToolNodes(turn.toolNodes),
    [turn.toolNodes],
  );

  // Per-turn expanded-tool-row state — shared between the ChangedFilesCard
  // (which opens a row via file-click / "View diff") and the CompactToolList
  // (which toggles rows via user clicks).
  const [expandedToolRows, setExpandedToolRows] = useState<Set<string>>(() => new Set());

  const toggleToolRow = useCallback((toolCallId: string) => {
    setExpandedToolRows((prev) => {
      const next = new Set(prev);
      if (next.has(toolCallId)) next.delete(toolCallId);
      else next.add(toolCallId);
      return next;
    });
  }, []);

  const openFile = useCallback(
    (_filePath: string, toolCallId: string | undefined) => {
      if (!toolCallId) return;
      setExpandedToolRows((prev) => {
        if (prev.has(toolCallId)) return prev;
        const next = new Set(prev);
        next.add(toolCallId);
        return next;
      });
      // Wait a frame so the newly-expanded card has laid out before scrolling.
      requestAnimationFrame(() => {
        const el = document.getElementById(toolRowDomId(toolCallId));
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    },
    [],
  );

  // Per-turn timing: end = last assistant timestamp; start = previous
  // turn's end (or the user message that opened the response).
  const endTs = getTurnEndTimestamp(turn);
  const prevTurnEnd = turnIdx > 0 ? getTurnEndTimestamp(turns[turnIdx - 1]!) : undefined;
  const startTs = prevTurnEnd ?? userTimestamp;
  const durationMs = durationBetween(startTs, endTs);

  // The active live indicator only shows on the last turn while running.
  const showLiveIndicator = isActive && isLastTurn;

  // Add a subtle separator between multi-turn sections (not on first turn).
  const showTurnSeparator = turnIdx > 0 && turn.contentNodes.length > 0;

  return (
    <div>
      {showTurnSeparator ? (
        <div className="my-4 border-t border-border/15" />
      ) : null}
      {/* Content nodes (thinking, assistant text, system) */}
      {turn.contentNodes.map((node) => (
        <ContentNode
          key={node.id}
          node={node}
          streamingMessageId={streamingMessageId}
          streamingText={streamingText}
          streamingThinking={streamingThinking}
          suppressStreamingText={hasTools}
        />
      ))}

      {/* Changed Files summary card (above the tool list, matching the t3 spec) */}
      {changedFiles.length > 0 ? (
        <ChangedFilesCard files={changedFiles} onOpenFile={openFile} />
      ) : null}

      {/* Per-turn timestamp footer (only shown when finished) */}
      {!showLiveIndicator ? (
        <TurnFooter endTimestamp={endTs} durationMs={durationMs} />
      ) : null}

      {/* Compact tool call list */}
      {hasTools ? (
        <CompactToolList
          toolNodes={turn.toolNodes}
          expandedRows={expandedToolRows}
          onToggleRow={toggleToolRow}
        />
      ) : null}

      {/* Live "Working for Xm Ys" line on the active turn */}
      {showLiveIndicator && liveStartRef.current != null ? (
        <WorkingIndicator startedAt={liveStartRef.current} />
      ) : null}
    </div>
  );
}

