import type { ToolDetails } from "@picode/shared";
import { AlertTriangle, Bot, Check, ChevronRight, Copy, Loader2, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ChatMarkdown } from "../../../components/ChatMarkdown";
import { StreamingCursor } from "../StreamingCursor";
import { LargeContentPreview } from "./LargeContentPreview";
import {
  extractActivitySummary,
  extractStreamingToolText,
  extractSubagentSummary,
  isRecord,
  ToolCardFrame,
  useDeferredToolPayload,
} from "./card-utils";

// ── Types ──

interface SubagentCardProps {
  toolCallId: string;
  args: unknown;
  partialResult?: unknown;
  result?: unknown;
  details?: ToolDetails;
  isError: boolean;
}

interface TaskInfo {
  agent: string;
  task: string;
}

interface SubagentResultItem {
  key: string;
  title: string;
  agent: string;
  status: "pending" | "running" | "success" | "error";
  activitySummary: string;
  lastText: string | undefined;
  errorMessage?: string;
  step?: number;
  contextTokens?: number;
}

interface ParsedSubagentDetails {
  mode: string;
  results: SubagentResultItem[];
  doneCount: number;
  totalCount: number;
}

// ── Helpers ──

function extractTasks(args: unknown): TaskInfo[] {
  const record = isRecord(args) ? (args as Record<string, unknown>) : undefined;
  if (!record) return [];

  if (typeof record.agent === "string" || typeof record.task === "string") {
    return [
      {
        agent: typeof record.agent === "string" ? record.agent : "subagent",
        task: typeof record.task === "string" ? record.task : "Delegated task",
      },
    ];
  }

  if (Array.isArray(record.tasks)) {
    return record.tasks.map((t: unknown) => {
      const tr = isRecord(t) ? (t as Record<string, unknown>) : {};
      return {
        agent: typeof tr.agent === "string" ? tr.agent : "subagent",
        task: typeof tr.task === "string" ? tr.task : "Delegated task",
      };
    });
  }

  if (Array.isArray(record.chain)) {
    return record.chain.map((t: unknown, i: number) => {
      const tr = isRecord(t) ? (t as Record<string, unknown>) : {};
      return {
        agent: typeof tr.agent === "string" ? tr.agent : `step ${i + 1}`,
        task: typeof tr.task === "string" ? tr.task : "Delegated task",
      };
    });
  }

  return [];
}

function extractTextFromMessage(message: unknown): string | undefined {
  if (!isRecord(message)) return undefined;
  const msg = message as Record<string, unknown>;
  const content = msg.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .flatMap((item) => {
        if (typeof item === "string") return [item];
        const ir = isRecord(item) ? (item as Record<string, unknown>) : undefined;
        if (ir?.type === "text" && typeof ir.text === "string") return [ir.text];
        return [];
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join("\n");
  }
  if (typeof msg.text === "string") return msg.text;
  return undefined;
}

function getLastMeaningfulText(messages: unknown): string | undefined {
  if (!Array.isArray(messages)) return undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = extractTextFromMessage(messages[i]);
    if (text && text.trim()) return text.trim();
  }
  return undefined;
}

function classifyResultStatus(result: Record<string, unknown>): "pending" | "running" | "success" | "error" {
  const exitCode = typeof result.exitCode === "number" ? result.exitCode : undefined;
  const errorMessage = typeof result.errorMessage === "string" ? result.errorMessage : undefined;
  const stopReason = typeof result.stopReason === "string" ? result.stopReason : undefined;

  if (typeof exitCode === "number") {
    if (exitCode === -1) {
      // -1 = still running, but check if messages exist
      const messages = Array.isArray(result.messages) ? result.messages : [];
      return messages.length > 0 ? "running" : "pending";
    }
    if (exitCode === 0) return "success";
    return "error";
  }

  if (errorMessage) return "error";
  if (stopReason === "error" || stopReason === "aborted") return "error";
  return "success";
}

function hasDeferredHistoricalMessages(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.messagesDeferred === true) return true;
  return Array.isArray(record.results)
    && record.results.some((item) => isRecord(item) && (item as Record<string, unknown>).messagesDeferred === true);
}

function extractSubagentDetails(value: unknown): ParsedSubagentDetails | null {
  const record = isRecord(value) ? (value as Record<string, unknown>) : null;
  if (!record) return null;

  // Look for details.results or value.results
  const detailsObj = isRecord(record.details) ? (record.details as Record<string, unknown>) : record;
  if (!detailsObj || !Array.isArray(detailsObj.results)) return null;

  const results: SubagentResultItem[] = detailsObj.results.map(
    (item: unknown, index: number): SubagentResultItem => {
      const r = isRecord(item) ? (item as Record<string, unknown>) : {};
      const agent = typeof r.agent === "string" ? r.agent : undefined;
      const step = typeof r.step === "number" ? r.step : undefined;
      const title = step != null ? `Step ${step}${agent ? ` · ${agent}` : ""}` : agent ?? `Subagent ${index + 1}`;
      const status = classifyResultStatus(r);
      const activitySummary = extractActivitySummary(r);
      const lastText = getLastMeaningfulText(r.messages);
      const errorMessage =
        typeof r.errorMessage === "string"
          ? r.errorMessage
          : typeof r.stderr === "string" && r.stderr.trim()
            ? r.stderr.trim()
            : undefined;

      const usage = isRecord(r.usage) ? (r.usage as Record<string, unknown>) : undefined;
      const contextTokens = typeof usage?.contextTokens === "number" ? usage.contextTokens : undefined;

      return {
        key: `${title}-${index}`,
        title,
        agent: agent ?? `subagent-${index}`,
        status,
        activitySummary,
        lastText,
        errorMessage,
        step,
        contextTokens,
      };
    },
  );

  const doneCount = results.filter((r) => r.status === "success" || r.status === "error").length;

  return {
    mode: typeof detailsObj.mode === "string" ? detailsObj.mode : "unknown",
    results,
    doneCount,
    totalCount: results.length,
  };
}

// ── Formatting ──

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

// ── Per-toolCallId start time tracking ──
//
// Module-scoped Map so the elapsed timer survives React remounts. Each
// SubagentCard records the first time it sees a given toolCallId; on remount
// it reads the existing entry instead of resetting to Date.now(). When the
// tool finishes, the entry is released so the Map doesn't grow unbounded.
const subagentStartTimes = new Map<string, number>();

function getOrSetSubagentStartTime(toolCallId: string): number {
  const existing = subagentStartTimes.get(toolCallId);
  if (existing !== undefined) return existing;
  const now = Date.now();
  subagentStartTimes.set(toolCallId, now);
  return now;
}

function releaseSubagentStartTime(toolCallId: string): void {
  subagentStartTimes.delete(toolCallId);
}

// ── Sub-components ──

function StatusChip({
  agent,
  status,
}: {
  agent: string;
  status: "pending" | "running" | "success" | "error";
}) {
  const color =
    status === "success"
      ? "bg-emerald-500/20 text-emerald-400"
      : status === "error"
        ? "bg-red-500/20 text-red-400"
        : status === "running"
          ? "bg-sky-500/20 text-sky-400"
          : "bg-muted text-muted-foreground";
  const Icon =
    status === "success"
      ? Check
      : status === "error"
        ? XCircle
        : status === "running"
          ? Loader2
          : ChevronRight;
  const iconClass = status === "running" ? "animate-spin" : "";

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${color}`}>
      <Icon className={`size-2.5 ${iconClass}`} />
      {agent}
    </span>
  );
}

function AgentStatusRow({ item, isRunning }: { item: SubagentResultItem; isRunning: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetail = Boolean(item.lastText && item.lastText.length > 80) || Boolean(item.errorMessage);

  const Icon =
    item.status === "success"
      ? Check
      : item.status === "error"
        ? XCircle
        : item.status === "running"
          ? Loader2
          : ChevronRight;
  const iconColor =
    item.status === "success"
      ? "text-emerald-400"
      : item.status === "error"
        ? "text-red-400"
        : item.status === "running"
          ? "text-sky-400 animate-spin"
          : "text-muted-foreground";
  const borderColor = item.status === "error" ? "border-red-500/30 bg-red-500/5" : "border-border/50 bg-muted/20";

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (item.lastText) {
      navigator.clipboard.writeText(item.lastText).catch(() => {});
    }
  };

  return (
    <div className={`rounded-md border ${borderColor}`}>
      <button
        className="flex w-full items-start gap-2 px-2.5 py-2 text-left"
        onClick={() => hasDetail && setExpanded((v) => !v)}
        type="button"
      >
        {hasDetail ? (
          <ChevronRight
            className={`mt-0.5 size-3 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`}
          />
        ) : (
          <span className="mt-0.5 size-3 shrink-0" />
        )}
        <Icon className={`mt-0.5 size-3.5 shrink-0 ${iconColor}`} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-foreground">{item.title}</span>
            {item.contextTokens && item.contextTokens > 0 ? (
              <span className={`text-[10px] ${item.contextTokens > 100000 ? "text-amber-400" : "text-muted-foreground/50"}`}>
                {item.contextTokens > 1000 ? `${Math.round(item.contextTokens / 1000)}k ctx` : `${item.contextTokens} ctx`}
              </span>
            ) : null}
            {item.status === "success" && item.lastText ? (
              <button
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={handleCopy}
                title="Copy output"
                type="button"
              >
                <Copy className="size-3" />
              </button>
            ) : null}
          </div>
          <div className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {item.activitySummary}
          </div>
        </div>
      </button>

      {expanded && item.lastText ? (
        <div className="border-t border-border/40 px-3 py-2">
          <div className="max-h-60 overflow-y-auto text-xs leading-5 text-foreground/80 whitespace-pre-wrap">
            {item.lastText.length > 500 ? `${item.lastText.slice(0, 500)}…` : item.lastText}
          </div>
          {item.errorMessage && item.errorMessage !== item.lastText ? (
            <div className="mt-2 rounded border border-red-500/30 bg-red-500/5 px-2 py-1.5 text-[11px] text-red-400">
              {item.errorMessage}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TaskItem({ info }: { info: TaskInfo }) {
  const [expanded, setExpanded] = useState(false);
  const preview = info.task.length > 120 ? `${info.task.slice(0, 120)}…` : info.task;
  const needsExpand = info.task.length > 120;

  return (
    <div className="rounded-md border border-border/50 bg-muted/20">
      <button
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs"
        onClick={() => needsExpand && setExpanded((v) => !v)}
        type="button"
      >
        {needsExpand ? (
          <ChevronRight
            className={`size-3 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`}
          />
        ) : (
          <span className="size-3 shrink-0" />
        )}
        <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
          {info.agent}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{expanded ? info.task : preview}</span>
      </button>
    </div>
  );
}

// ── Main ──

export function SubagentCard({ toolCallId, args, partialResult, result, details, isError }: SubagentCardProps) {
  const hasDeferredHistoricalDetails = result !== undefined && (details?.deferred === true || hasDeferredHistoricalMessages(details));
  const {
    details: effectiveDetails,
    result: hydratedResult,
    hydrateError,
    hydratePayload,
    hydratingPayload,
  } = useDeferredToolPayload({
    toolCallId,
    result,
    details,
    enabled: hasDeferredHistoricalDetails,
  });
  const liveDetails = useMemo(() => extractSubagentDetails(partialResult), [partialResult]);
  const finalDetails = useMemo(
    () => extractSubagentDetails(effectiveDetails) ?? extractSubagentDetails(hydratedResult),
    [effectiveDetails, hydratedResult],
  );
  const subagentDetails = finalDetails ?? liveDetails;

  // Elapsed time
  //
  // CAUTION: previously this used `useState(() => Date.now())` to capture a
  // mount-time start. That created a misleading bug: any time the React
  // component remounted (parent re-render with a new key, conditional flip,
  // virtualized scroll, hot reload), the timer reset to 0 — making a chain
  // that was already DEAD or hung look like it had "just started 3s ago".
  //
  // Fix: persist the start time per toolCallId in a module-scoped Map so it
  // survives remounts. When the tool finishes (result becomes defined) we
  // freeze the elapsed value at that final delta and stop ticking.
  const isRunning = result === undefined;
  const startTime = useMemo(() => getOrSetSubagentStartTime(toolCallId), [toolCallId]);
  const [elapsed, setElapsed] = useState(() => Date.now() - startTime);

  useEffect(() => {
    if (!isRunning) {
      // Tool finished — freeze the elapsed display at the final value and
      // release the start-time entry so the Map doesn't grow unbounded.
      setElapsed(Date.now() - startTime);
      releaseSubagentStartTime(toolCallId);
      return;
    }
    // Tick once immediately so a remount jumps straight to the real elapsed,
    // not 0, then once a second after that.
    setElapsed(Date.now() - startTime);
    const interval = setInterval(() => setElapsed(Date.now() - startTime), 1000);
    return () => clearInterval(interval);
  }, [isRunning, startTime, toolCallId]);

  // Text extraction
  const resultText = typeof hydratedResult === "string" ? hydratedResult : extractStreamingToolText(hydratedResult);
  const partialText = extractStreamingToolText(partialResult);
  const displayText = resultText ?? partialText ?? "";
  // Context limit detection — structured, not just string matching
  const lowerText = displayText.toLowerCase();
  const isContextLimitError =
    lowerText.includes("context_length_exceeded") ||
    lowerText.includes("prompt too long") ||
    lowerText.includes("maximum context length") ||
    lowerText.includes("exceeds the model") ||
    (subagentDetails?.results.some((r) =>
      r.errorMessage?.toLowerCase().includes("context_length") ||
      r.errorMessage?.toLowerCase().includes("prompt too long"),
    ) ?? false);

  const hasErrorContent =
    !isContextLimitError && (
      lowerText.includes("error") ||
      lowerText.includes("failed") ||
      lowerText.includes("timeout")
    );
  const isEmpty =
    !isRunning && !displayText.trim() && (!subagentDetails || subagentDetails.results.length === 0);
  const isFailed = isError || isEmpty || isContextLimitError || (!isRunning && hasErrorContent);
  const meta = extractSubagentSummary(args);
  const tasks = useMemo(() => extractTasks(args), [args]);

  // ── Status badge ──
  const statusBadge = isRunning ? (
    <span className="inline-flex items-center gap-1 text-xs text-sky-400">
      <Loader2 className="size-3.5 animate-spin" />
      {subagentDetails
        ? `${subagentDetails.doneCount}/${subagentDetails.totalCount} done`
        : `Running ${formatElapsed(elapsed)}`}
    </span>
  ) : isFailed ? (
    <span className="inline-flex items-center gap-1 text-xs text-amber-400">
      <AlertTriangle className="size-3.5" />{" "}
      {isError ? "Error" : isEmpty ? "No Output" : "Warning"}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
      <Check className="size-3.5" />{" "}
      {subagentDetails ? `${subagentDetails.doneCount}/${subagentDetails.totalCount} done` : "Complete"}
    </span>
  );

  return (
    <ToolCardFrame
      accentClassName={isFailed ? "border-l-amber-500" : "border-l-sky-500"}
      defaultOpen={isRunning}
      icon={<Bot className="size-4" />}
      title={
        <div className="min-w-0">
          <span className="truncate text-foreground">{meta.agentLabel}</span>
          {isRunning && elapsed > 0 ? (
            <span className="ml-2 text-[11px] text-muted-foreground">{formatElapsed(elapsed)}</span>
          ) : null}
        </div>
      }
      badges={statusBadge}
      isError={isFailed && isError}
      onOpenChange={(open) => {
        if (open) {
          hydratePayload();
        }
      }}
    >
      {/* Status chip grid — always visible, compact overview */}
      {subagentDetails && subagentDetails.results.length > 1 ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {subagentDetails.results.map((item) => (
            <StatusChip key={item.key} agent={item.agent} status={item.status} />
          ))}
        </div>
      ) : null}

      {/* Per-agent result rows with activity summaries */}
      {subagentDetails && subagentDetails.results.length > 0 ? (
        <div className="mb-3 space-y-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/60">
            {isRunning ? "Live Progress" : "Results"}
            {isRunning && subagentDetails.doneCount > 0
              ? ` · ${subagentDetails.doneCount}/${subagentDetails.totalCount} complete`
              : null}
          </div>
          {subagentDetails.results.map((item) => (
            <AgentStatusRow key={item.key} item={item} isRunning={isRunning} />
          ))}
        </div>
      ) : tasks.length > 0 ? (
        /* Fallback: show task list when no structured results yet */
        <div className="mb-3 space-y-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/60">
            {meta.mode === "parallel" ? "Parallel Tasks" : meta.mode === "chain" ? "Chain Steps" : "Task"}
          </div>
          {tasks.map((t, i) => (
            <TaskItem key={`${t.agent}-${i}`} info={t} />
          ))}
          {isRunning ? (
            <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Waiting for structured progress updates… ({formatElapsed(elapsed)})
            </div>
          ) : null}
        </div>
      ) : null}

      {hydratingPayload ? (
        <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading full historical subagent transcript…
        </div>
      ) : null}

      {hydrateError ? (
        <div className="mb-3 text-xs text-muted-foreground">
          Full historical transcript unavailable: {hydrateError}
        </div>
      ) : null}

      {/* Aggregate text output */}
      {isContextLimitError ? (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
            <AlertTriangle className="size-3.5 shrink-0" />
            Context Limit Reached
          </div>
          <div className="text-[11px] leading-4 text-muted-foreground space-y-1">
            <p>This agent's model ran out of context space before finishing.</p>
            <p className="font-medium text-foreground/70">Try:</p>
            <ul className="list-disc ml-4 space-y-0.5">
              <li>Narrower task scope (fewer files, one directory)</li>
              <li>A model with larger context window (e.g., Claude 200K)</li>
              <li>Splitting into smaller parallel subtasks</li>
              <li>For chains: ask each step to "summarize concisely"</li>
            </ul>
          </div>
        </div>
      ) : displayText ? (
        <div className="rounded-md border border-border bg-background/40 p-3">
          <LargeContentPreview
            collapseLabel="Hide full transcript"
            expandLabel="Render full transcript"
            previewCharCount={3200}
            previewLineCount={16}
            renderPreview={(previewText) => (
              <div className="rounded-md border border-border bg-muted/20 p-3">
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
                  {previewText}
                </pre>
              </div>
            )}
            summary={<div className="text-xs text-muted-foreground">{displayText.length.toLocaleString()} chars</div>}
            text={displayText}
            onExpand={hasDeferredHistoricalDetails ? hydratePayload : undefined}
            forceExpandable={hasDeferredHistoricalDetails}
          >
            <div className="max-h-96 overflow-y-auto">
              {hydratingPayload && hasDeferredHistoricalDetails ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  Loading full historical subagent transcript…
                </div>
              ) : (
                <ChatMarkdown className="space-y-2 text-sm leading-6 text-foreground" isStreaming={isRunning} text={displayText} />
              )}
              {!hydratingPayload && isRunning ? <StreamingCursor /> : null}
            </div>
          </LargeContentPreview>
        </div>
      ) : isRunning && !subagentDetails ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Working on {tasks.length} {tasks.length === 1 ? "task" : "tasks"}… ({formatElapsed(elapsed)})
        </div>
      ) : isEmpty ? (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
          <AlertTriangle className="size-3.5" />
          Subagent returned no detailed output. This may indicate a timeout or context limit issue.
        </div>
      ) : null}
    </ToolCardFrame>
  );
}
