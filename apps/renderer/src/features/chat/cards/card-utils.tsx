import {
  Bot,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileEdit,
  FilePlus,
  FileText,
  FolderOpen,
  Search,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import type { HistoricalToolPayload, ToolDetails } from "@picode/shared";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../../../api";
import { useSessionStore } from "../../../stores/session-store";

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  c: "c",
  cc: "cpp",
  cpp: "cpp",
  css: "css",
  go: "go",
  h: "c",
  html: "html",
  java: "java",
  js: "javascript",
  json: "json",
  jsx: "tsx",
  md: "markdown",
  mts: "typescript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  sql: "sql",
  svg: "xml",
  toml: "toml",
  ts: "typescript",
  tsx: "tsx",
  txt: "text",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringifyValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (value == null) {
    return "";
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function extractPath(args: unknown): string {
  if (!isRecord(args)) {
    return "Unknown path";
  }

  const path = args.path ?? args.file_path;
  return typeof path === "string" && path.length > 0 ? path : "Unknown path";
}

export function extractText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => extractText(item)).filter(Boolean).join("\n");
  }

  if (!isRecord(value)) {
    return stringifyValue(value);
  }

  if (Array.isArray(value.content)) {
    const textParts = value.content
      .flatMap((part) => {
        if (typeof part === "string") {
          return [part];
        }

        if (isRecord(part) && part.type === "text" && typeof part.text === "string") {
          return [part.text];
        }

        return [];
      })
      .filter(Boolean);

    if (textParts.length > 0) {
      return textParts.join("\n");
    }
  }

  const textKeys = ["text", "content", "output", "stdout", "stderr", "message", "result"] as const;
  const parts = textKeys
    .map((key) => value[key])
    .flatMap((part) => {
      if (typeof part === "string") {
        return [part];
      }

      if (Array.isArray(part)) {
        return part.filter((item): item is string => typeof item === "string");
      }

      return [];
    })
    .filter(Boolean);

  if (parts.length > 0) {
    return parts.join("\n");
  }

  return stringifyValue(value);
}

export function extractResultText(result: unknown): string | undefined {
  if (result == null) {
    return undefined;
  }

  if (typeof result === "string") {
    return result;
  }

  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;

    if (Array.isArray(record.content)) {
      const content = record.content
        .filter((part): part is { type?: unknown; text?: unknown } => typeof part === "object" && part !== null)
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .filter((text): text is string => typeof text === "string")
        .join("\n");

      if (content) {
        return content;
      }
    }

    if (typeof record.text === "string") {
      return record.text;
    }
  }

  return extractText(result);
}

export function extractStreamingToolText(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value;
  if (!isRecord(value)) return undefined;

  if (Array.isArray(value.content)) {
    const texts = value.content
      .filter((part): part is { type?: unknown; text?: unknown } => typeof part === "object" && part !== null)
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .filter((text): text is string => typeof text === "string");

    if (texts.length > 0) {
      return texts.join("\n");
    }
  }

  for (const key of ["text", "output", "stdout", "stderr", "message", "result"] as const) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }

  return undefined;
}

export function extractFileContent(args: unknown, result: unknown): string {
  if (isRecord(args) && typeof args.content === "string") {
    return args.content;
  }

  return extractText(result);
}

export function extractBashText(result: unknown): string {
  if (!isRecord(result)) {
    return extractText(result);
  }

  const parts: string[] = [];

  if (typeof result.stdout === "string" && result.stdout.length > 0) {
    parts.push(result.stdout);
  }

  if (typeof result.stderr === "string" && result.stderr.length > 0) {
    parts.push(result.stderr);
  }

  if (parts.length > 0) {
    return parts.join(parts.length > 1 ? "\n" : "");
  }

  return extractText(result);
}

export function extractExitCode(result: unknown): number | undefined {
  if (!isRecord(result)) {
    return undefined;
  }

  const exitCode = result.exitCode ?? result.code ?? result.status;
  return typeof exitCode === "number" ? exitCode : undefined;
}

export function splitLines(text: string): string[] {
  if (!text) {
    return [];
  }

  return text.split(/\r?\n/);
}

export function countLines(text: string): number {
  if (!text) {
    return 0;
  }

  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lines += 1;
    }
  }

  return lines;
}

export function isLargeText(
  text: string,
  limits: {
    maxLines?: number;
    maxChars?: number;
  } = {},
): boolean {
  const { maxLines = 18, maxChars = 4000 } = limits;
  if (text.length > maxChars) {
    return true;
  }

  return countLines(text) > maxLines;
}

export function buildTextPreview(
  text: string,
  limits: {
    maxLines?: number;
    maxChars?: number;
  } = {},
): string {
  const { maxLines = 18, maxChars = 4000 } = limits;
  if (!text) {
    return "";
  }

  let endIndex = text.length;
  let lineCount = 1;

  for (let index = 0; index < text.length; index += 1) {
    if (index >= maxChars) {
      endIndex = index;
      break;
    }

    if (text.charCodeAt(index) === 10) {
      if (lineCount >= maxLines) {
        endIndex = index;
        break;
      }
      lineCount += 1;
    }
  }

  const preview = text.slice(0, endIndex).trimEnd();
  return endIndex < text.length ? `${preview}\n…` : preview;
}

export function useDeferredToolPayload({
  toolCallId,
  args,
  result,
  details,
  enabled = false,
}: {
  toolCallId: string;
  args?: unknown;
  result?: unknown;
  details?: ToolDetails;
  enabled?: boolean;
}) {
  const activeSessionPath = useSessionStore((state) => state.activeSessionPath);
  const [hydratedPayload, setHydratedPayload] = useState<HistoricalToolPayload | null>(null);
  const [hydratingPayload, setHydratingPayload] = useState(false);
  const [hydrateError, setHydrateError] = useState<string | null>(null);

  useEffect(() => {
    setHydratedPayload(null);
    setHydratingPayload(false);
    setHydrateError(null);
  }, [activeSessionPath, toolCallId]);

  const hydratePayload = useCallback(() => {
    if (!enabled || !activeSessionPath || hydratedPayload || hydratingPayload) {
      return;
    }

    setHydratingPayload(true);
    setHydrateError(null);
    void api.getHistoricalToolPayload(activeSessionPath, toolCallId)
      .then((fullPayload) => {
        if (fullPayload) {
          setHydratedPayload(fullPayload);
          return;
        }

        setHydrateError("Full historical payload unavailable.");
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error("Failed to hydrate historical tool payload", error);
        setHydrateError(message);
      })
      .finally(() => {
        setHydratingPayload(false);
      });
  }, [activeSessionPath, enabled, hydratedPayload, hydratingPayload, toolCallId]);

  return {
    args: hydratedPayload?.args ?? args,
    result: hydratedPayload?.result ?? result,
    details: hydratedPayload?.details ?? details,
    hydrateError,
    hydratePayload,
    hydratingPayload,
    isDeferred: enabled,
  };
}

/**
 * Count `+` and `-` lines in a unified diff, excluding the `+++`/`---` file
 * headers. Used to derive a `+N −M` badge for edit/write rows in the compact
 * tool-call strip.
 */
export function extractDiffStats(diff: string | undefined): { added: number; removed: number } {
  if (!diff) return { added: 0, removed: 0 };
  let added = 0;
  let removed = 0;
  for (const line of splitLines(diff)) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added += 1;
    else if (line.startsWith("-")) removed += 1;
  }
  return { added, removed };
}

export interface SubagentSummary {
  mode: "single" | "parallel" | "chain" | "unknown";
  modeLabel: string;
  agentLabel: string;
  taskLabel: string;
}

export function extractSubagentSummary(args: unknown): SubagentSummary {
  const record = isRecord(args) ? args : undefined;

  if (typeof record?.agent === "string" || typeof record?.task === "string") {
    return {
      mode: "single",
      modeLabel: "Single subagent",
      agentLabel: typeof record?.agent === "string" ? record.agent : "Subagent",
      taskLabel: typeof record?.task === "string" ? record.task : "Delegated task",
    };
  }

  if (Array.isArray(record?.tasks)) {
    const count = record.tasks.length;
    return {
      mode: "parallel",
      modeLabel: `Parallel subagents (${count})`,
      agentLabel: `${count} parallel subagents`,
      taskLabel: `${count} delegated tasks`,
    };
  }

  if (Array.isArray(record?.chain)) {
    const count = record.chain.length;
    return {
      mode: "chain",
      modeLabel: `Subagent chain (${count} steps)`,
      agentLabel: `Chain of ${count} subagents`,
      taskLabel: `${count} sequential steps`,
    };
  }

  return {
    mode: "unknown",
    modeLabel: "Subagent",
    agentLabel: "Subagent",
    taskLabel: "Delegated task",
  };
}

export function summarizeToolCall(toolName: string, args: unknown): string {
  const normalizedToolName = toolName.toLowerCase();
  const record = isRecord(args) ? args : undefined;

  switch (normalizedToolName) {
    case "bash":
      return typeof record?.command === "string" ? `$ ${record.command}` : "bash";
    case "read":
      return typeof record?.path === "string"
        ? record.path
        : typeof record?.file_path === "string"
          ? record.file_path
          : "read";
    case "edit":
      return typeof record?.path === "string"
        ? record.path
        : typeof record?.file_path === "string"
          ? record.file_path
          : "edit";
    case "write":
      return typeof record?.path === "string"
        ? record.path
        : typeof record?.file_path === "string"
          ? record.file_path
          : "write";
    case "find":
      return `find ${typeof record?.pattern === "string" ? record.pattern : typeof record?.path === "string" ? record.path : ""}`.trim();
    case "grep":
      return `grep ${typeof record?.pattern === "string" ? record.pattern : ""} ${typeof record?.path === "string" ? record.path : ""}`.trim();
    case "ls":
      return `ls ${typeof record?.path === "string" ? record.path : "."}`;
    case "subagent": {
      const summary = extractSubagentSummary(args);
      return `${summary.agentLabel}: ${summary.taskLabel.substring(0, 60)}`;
    }
    default:
      return toolName;
  }
}

export function getToolIcon(toolName: string): LucideIcon {
  switch (toolName.toLowerCase()) {
    case "bash":
      return Terminal;
    case "read":
      return FileText;
    case "edit":
      return FileEdit;
    case "write":
      return FilePlus;
    case "find":
    case "grep":
      return Search;
    case "ls":
      return FolderOpen;
    case "subagent":
      return Bot;
    default:
      return Terminal;
  }
}

/**
 * Extract a one-line activity summary from a subagent result's messages array.
 * Returns a string like "Reading src/foo.ts", "Thinking...", or the task.
 */
export function extractActivitySummary(result: Record<string, unknown>): string {
  const messages = result.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    if (typeof result.task === "string") return `Queued: ${result.task.slice(0, 60)}`;
    return "Waiting...";
  }

  // Walk backwards looking for the last meaningful item
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = isRecord(messages[i]) ? messages[i] as Record<string, unknown> : null;
    if (!msg) continue;

    const content = msg.content;

    // Check for tool calls in the message (assistant calling tools)
    if (Array.isArray(content)) {
      // Look for toolCall parts
      for (let j = content.length - 1; j >= 0; j--) {
        const part = isRecord(content[j]) ? content[j] as Record<string, unknown> : null;
        if (!part) continue;

        if (part.type === "toolCall" && typeof part.name === "string") {
          const args = isRecord(part.arguments) ? part.arguments as Record<string, unknown> : {};
          const filePath = typeof args.path === "string" ? args.path : typeof args.command === "string" ? args.command.slice(0, 40) : "";
          return `${part.name}${filePath ? `: ${filePath}` : ""}`;
        }

        // Check for thinking
        if (part.type === "thinking") {
          return "Thinking...";
        }
      }

      // Extract text from content parts
      const textParts = content
        .filter((p): p is Record<string, unknown> => isRecord(p) && (p as Record<string, unknown>).type === "text")
        .map((p) => (p as Record<string, unknown>).text)
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0);

      if (textParts.length > 0) {
        const text = textParts.join(" ").trim();
        return text.length > 80 ? `${text.slice(0, 80)}…` : text;
      }
    }

    // Plain text content
    if (typeof content === "string" && content.trim()) {
      return content.trim().length > 80 ? `${content.trim().slice(0, 80)}…` : content.trim();
    }
  }

  return "Working...";
}

export function getLanguageFromPath(path: string): string | undefined {
  const extension = path.split(".").pop()?.toLowerCase();
  return extension ? LANGUAGE_BY_EXTENSION[extension] : undefined;
}

interface ToolCardFrameProps {
  icon: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  accentClassName: string;
  defaultOpen?: boolean;
  /**
   * When `false`, the frame has no chevron and no internal open/close state —
   * the body is always rendered. Use this when an outer container (e.g. the
   * compact tool-call strip in `CompactToolList`) already owns the disclosure,
   * so the user never has to click twice to see expanded content.
   *
   * SubagentCard intentionally leaves this `true` (the default) to preserve
   * its existing per-card collapse behavior.
   */
  collapsible?: boolean;
  children: ReactNode;
  bodyClassName?: string;
  filePath?: string;
  isError?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function ToolCardFrame({
  icon,
  title,
  badges,
  accentClassName,
  defaultOpen = true,
  collapsible = true,
  children,
  bodyClassName = "",
  filePath,
  isError = false,
  onOpenChange,
}: ToolCardFrameProps) {
  const [open, setOpen] = useState(defaultOpen);
  const badgeContent = useMemo(() => badges, [badges]);
  const isOpen = collapsible ? open : true;

  const headerInner = (
    <>
      {collapsible ? (
        isOpen ? (
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        )
      ) : null}
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <div className="min-w-0 flex-1 truncate">{title}</div>
      {badgeContent ? <div className="flex shrink-0 items-center gap-2">{badgeContent}</div> : null}
    </>
  );

  return (
    <div className={`mb-4 overflow-hidden rounded-lg border ${isError ? 'border-red-500/40' : 'border-border'} border-l-4 bg-card ${accentClassName}`}>
      <div className="flex items-center gap-2 bg-muted/50 px-3 py-2 text-sm font-medium">
        {collapsible ? (
          <button
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => {
              setOpen((current) => {
                const next = !current;
                onOpenChange?.(next);
                return next;
              });
            }}
            type="button"
            aria-expanded={isOpen}
          >
            {headerInner}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">{headerInner}</div>
        )}

        {filePath && filePath !== "Unknown path" ? (
          <button
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              window.piCode?.openExternal?.(`file://${filePath}`);
            }}
            type="button"
            title="Open in editor"
          >
            <ExternalLink className="size-3" />
          </button>
        ) : null}
      </div>

      {isOpen ? <div className={`px-3 py-2 text-sm ${bodyClassName}`}>{children}</div> : null}
    </div>
  );
}
