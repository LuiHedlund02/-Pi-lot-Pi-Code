import type { TimelineNode, ToolDetails } from "@picode/shared";
import { Loader2 } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ToolCard } from "./ToolCard";
import {
  extractDiffStats,
  extractExitCode,
  extractResultText,
  splitLines,
} from "./cards/card-utils";
import { getToolRow } from "./turn-utils";

type ToolTimelineNode = Extract<TimelineNode, { type: "tool_call" | "tool_result" }>;

interface CompactToolListProps {
  toolNodes: ToolTimelineNode[];
  /**
   * Set of `toolCallId`s that are currently expanded. Controlled by the
   * parent (`TurnSectionRenderer`) so that other affordances
   * (e.g. `ChangedFilesCard` clicking a file to “View diff”) can also open
   * the same row.
   */
  expandedRows: Set<string>;
  /** Toggle expansion for a single row. */
  onToggleRow: (toolCallId: string) => void;
  /** How many rows to show before the "SHOW N MORE" link. */
  visibleLimit?: number;
}

const DEFAULT_VISIBLE = 6;

/**
 * Stable DOM id for a tool-row button. Exported so other components
 * (`ChangedFilesCard`, scroll-into-view helpers) can locate a row by its
 * `toolCallId` without knowing about the parent list. `toolCallId` is
 * already unique per session, so this is collision-free in practice.
 */
export function toolRowDomId(toolCallId: string): string {
  return `tool-row-${toolCallId}`;
}

function toolPanelDomId(toolCallId: string): string {
  return `tool-panel-${toolCallId}`;
}

// ── Per-tool right-aligned scanning badge ──
//
// The user is a developer skimming a turn looking for the call that broke.
// Each row should answer "did it work?" without expansion. Badges are derived
// purely from the existing `result`/`details` shape — no schema work, no
// content sniffing. If we can't derive anything meaningful, return `null` and
// the row stays a clean one-liner.

type BadgeTone = "success" | "error" | "muted" | "warn";

interface RowBadge {
  text: string;
  tone: BadgeTone;
}

const BADGE_TONE_CLASS: Record<BadgeTone, string> = {
  success: "text-emerald-500/80",
  error: "text-red-400",
  muted: "text-muted-foreground/60",
  warn: "text-amber-400",
};

function deriveBadge(tool: ToolTimelineNode): RowBadge | null {
  if (tool.type !== "tool_result") return null;
  const name = tool.toolName.toLowerCase();
  const details = tool.details as ToolDetails | undefined;

  // Universal: truncated output gets a yellow flag, regardless of tool type.
  if (details?.truncation) {
    return { text: "truncated", tone: "warn" };
  }

  if (name === "bash") {
    const exit = extractExitCode(tool.result);
    if (typeof exit === "number") {
      return { text: `exit ${exit}`, tone: exit === 0 ? "success" : "error" };
    }
    return null;
  }

  if (name === "edit") {
    const { added, removed } = extractDiffStats(details?.diff);
    if (added > 0 || removed > 0) {
      return { text: `+${added} −${removed}`, tone: "muted" };
    }
    return null;
  }

  if (name === "write") {
    // Write tools don't usually carry a diff; show nothing rather than lie.
    return null;
  }

  if (name === "read") {
    const text = extractResultText(tool.result);
    if (text) {
      const lines = splitLines(text).length;
      return { text: `${lines} ${lines === 1 ? "line" : "lines"}`, tone: "muted" };
    }
    return null;
  }

  if (name === "grep" || name === "find") {
    const text = extractResultText(tool.result);
    if (text) {
      const lines = splitLines(text).filter((l) => l.trim().length > 0).length;
      return { text: `${lines} ${lines === 1 ? "result" : "results"}`, tone: "muted" };
    }
    return null;
  }

  return null;
}

// ── Coarse live-region status string ──
//
// One short string per render that summarizes the strip's state. We put this
// inside a single visually-hidden `role="status" aria-live="polite"` element.
// React only updates the DOM text node when the string actually changes, so
// the screen reader naturally announces transitions (running → complete →
// failed) without spamming bytes of streamed stdout.

function buildLiveStatus(toolNodes: ToolTimelineNode[]): string {
  const total = toolNodes.length;
  if (total === 0) return "";
  let running = 0;
  let errored = 0;
  for (const t of toolNodes) {
    if (t.type === "tool_call") running += 1;
    else if (t.isError) errored += 1;
  }
  const noun = total === 1 ? "tool call" : "tool calls";
  if (running > 0) return `${total} ${noun}, ${running} running`;
  if (errored > 0) return `${total} ${noun} complete, ${errored} failed`;
  return `${total} ${noun} complete`;
}

/**
 * Compact, flat tool-call list rendered under an assistant message.
 *
 * Layout:
 *   TOOL CALLS (7)                              SHOW 1 MORE
 *   >_  Ran command - "..."                     exit 0
 *   ✎   Edit foo.tsx                            +12 −3
 *   📄  Read bar.md                             284 lines
 *
 * The row is the only disclosure (per the panel design): clicking it inlines
 * a non-collapsible, height-capped `ToolCard` so a single click takes the
 * user from "I see what ran" to "I see what it did" without a second toggle.
 */
export function CompactToolList({
  toolNodes,
  expandedRows,
  onToggleRow,
  visibleLimit = DEFAULT_VISIBLE,
}: CompactToolListProps) {
  const [showAll, setShowAll] = useState(false);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const total = toolNodes.length;
  const overflow = Math.max(0, total - visibleLimit);
  const visibleNodes = useMemo(
    () => (showAll ? toolNodes : toolNodes.slice(0, visibleLimit)),
    [showAll, toolNodes, visibleLimit],
  );

  const liveStatus = useMemo(() => buildLiveStatus(toolNodes), [toolNodes]);

  if (toolNodes.length === 0) return null;

  const focusRow = (index: number) => {
    const clamped = Math.max(0, Math.min(index, visibleNodes.length - 1));
    rowRefs.current[clamped]?.focus();
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number, toolCallId: string) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusRow(0);
        break;
      case "End":
        event.preventDefault();
        focusRow(visibleNodes.length - 1);
        break;
      case "Escape":
        // Controlled toggle: if the row is currently expanded, asking the
        // parent to toggle will close it. Focus stays on the row.
        if (expandedRows.has(toolCallId)) {
          event.preventDefault();
          onToggleRow(toolCallId);
        }
        break;
      default:
        break;
    }
  };

  const headingId = "tool-calls-heading";

  return (
    <div
      role="group"
      aria-label={`Tool calls (${total})`}
      className="mt-3 mb-2"
    >
      <header className="flex items-center justify-between px-1 pb-1">
        <span
          id={headingId}
          className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80"
        >
          Tool Calls ({total})
        </span>
        {overflow > 0 ? (
          <button
            type="button"
            onClick={() => setShowAll((c) => !c)}
            className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80 transition-colors hover:text-foreground"
          >
            {showAll ? "Show less" : `Show ${overflow} more`}
          </button>
        ) : null}
      </header>

      {/* Single coarse live region for the whole strip. Announces state
          transitions only (running → complete → failed); never per-byte
          stdout. The body panels below set `aria-live="off"`. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

      <ul className="space-y-0.5">
        {visibleNodes.map((tool, index) => {
          const isExpanded = expandedRows.has(tool.toolCallId);
          const isComplete = tool.type === "tool_result";
          const isError = tool.type === "tool_result" ? tool.isError : false;
          const row = getToolRow(tool.toolName, tool.args);
          const Icon = row.icon;
          const badge = deriveBadge(tool);
          const rowId = toolRowDomId(tool.toolCallId);
          const panelId = toolPanelDomId(tool.toolCallId);

          return (
            <li key={tool.toolCallId}>
              <button
                ref={(el) => {
                  rowRefs.current[index] = el;
                }}
                id={rowId}
                type="button"
                onClick={() => onToggleRow(tool.toolCallId)}
                onKeyDown={(e) => handleRowKeyDown(e, index, tool.toolCallId)}
                title={row.fullLabel}
                aria-expanded={isExpanded}
                aria-controls={panelId}
                className={`group flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none ${
                  isError ? "text-red-400" : "text-muted-foreground"
                }`}
              >
                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                  {!isComplete ? (
                    <Loader2 className="size-3 animate-spin text-primary" />
                  ) : isError ? (
                    <Icon className="size-3.5 text-red-400" />
                  ) : (
                    <Icon className="size-3.5 text-muted-foreground/70 group-hover:text-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] leading-5">{row.label}</span>
                {badge ? (
                  <span
                    className={`ml-auto shrink-0 font-mono text-[10px] tabular-nums ${BADGE_TONE_CLASS[badge.tone]}`}
                    aria-hidden="true"
                  >
                    {badge.text}
                  </span>
                ) : null}
              </button>

              {isExpanded ? (
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={rowId}
                  aria-live="off"
                  className="mt-1 mb-2 ml-6"
                >
                  {tool.type === "tool_call" ? (
                    <ToolCard
                      args={tool.args}
                      partialResult={tool.partialResult}
                      toolCallId={tool.toolCallId}
                      toolName={tool.toolName}
                    />
                  ) : (
                    <ToolCard
                      args={tool.args}
                      details={tool.details}
                      isError={tool.isError}
                      result={tool.result}
                      toolCallId={tool.toolCallId}
                      toolName={tool.toolName}
                    />
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
