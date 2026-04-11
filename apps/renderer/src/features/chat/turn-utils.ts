import { Bot, FileEdit, FilePlus, FileText, FolderOpen, Search, Terminal, type LucideIcon } from "lucide-react";
import { extractSubagentSummary, isRecord } from "./cards/card-utils";

/**
 * Format an ISO timestamp as `H.MM.SS` (24h, dot-separated).
 * Falls back to empty string if the timestamp is missing/invalid.
 */
export function formatClockTime(iso: string | undefined | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, "0");
  const s = String(date.getSeconds()).padStart(2, "0");
  return `${h}.${m}.${s}`;
}

/**
 * Format a millisecond duration as a compact string:
 *   <60s     → "13s"
 *   <60m     → "2m 36s"   (drops seconds when >= 10m)
 *   >=60m    → "1h 4m"
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    if (minutes >= 10) return `${minutes}m`;
    return `${minutes}m ${seconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours}h ${remMinutes}m`;
}

/** Compute the difference in ms between two ISO timestamps; returns null if either is missing. */
export function durationBetween(startIso: string | undefined, endIso: string | undefined): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const diff = end - start;
  return diff >= 0 ? diff : null;
}

export interface ToolRow {
  icon: LucideIcon;
  label: string;
  /** Used for tooltip + accessibility — shows the full thing when label is truncated. */
  fullLabel: string;
}

/**
 * Build a one-line, terminal-style summary for a tool call to render in the
 * compact `TOOL CALLS (n)` list. Mirrors the screenshot's row format:
 *   - bash → `Ran command - "<command>"`
 *   - edit/write → `File change` (path shown in tooltip)
 *   - read → `Read <path>`
 *   - find/grep/ls → search-style label
 *   - subagent → agent name + task snippet
 */
export function getToolRow(toolName: string, args: unknown): ToolRow {
  const normalized = toolName.toLowerCase();
  const record = isRecord(args) ? args : undefined;

  switch (normalized) {
    case "bash": {
      const command = typeof record?.command === "string" ? record.command : "";
      const label = command ? `Ran command - "${command}"` : "Ran command";
      return { icon: Terminal, label, fullLabel: label };
    }

    case "edit": {
      const path = pathFromArgs(record);
      return {
        icon: FileEdit,
        label: "File change",
        fullLabel: path ? `File change: ${path}` : "File change",
      };
    }

    case "write": {
      const path = pathFromArgs(record);
      return {
        icon: FilePlus,
        label: "File change",
        fullLabel: path ? `New file: ${path}` : "New file",
      };
    }

    case "read": {
      const path = pathFromArgs(record);
      const label = path ? `Read ${path}` : "Read file";
      return { icon: FileText, label, fullLabel: label };
    }

    case "find": {
      const pattern = typeof record?.pattern === "string" ? record.pattern : "";
      const label = pattern ? `Searched files for "${pattern}"` : "Searched files";
      return { icon: Search, label, fullLabel: label };
    }

    case "grep": {
      const pattern = typeof record?.pattern === "string" ? record.pattern : "";
      const path = typeof record?.path === "string" ? record.path : "";
      const label = pattern ? `Searched for "${pattern}"${path ? ` in ${path}` : ""}` : "Searched";
      return { icon: Search, label, fullLabel: label };
    }

    case "ls": {
      const path = typeof record?.path === "string" ? record.path : ".";
      const label = `Listed ${path}`;
      return { icon: FolderOpen, label, fullLabel: label };
    }

    case "subagent": {
      const summary = extractSubagentSummary(args);
      const taskSnippet = summary.taskLabel.length > 80
        ? `${summary.taskLabel.slice(0, 80)}…`
        : summary.taskLabel;
      const label = `${summary.agentLabel} — ${taskSnippet}`;
      return { icon: Bot, label, fullLabel: `${summary.modeLabel}: ${summary.taskLabel}` };
    }

    default: {
      return { icon: Terminal, label: toolName, fullLabel: toolName };
    }
  }
}

function pathFromArgs(record: Record<string, unknown> | undefined): string {
  if (!record) return "";
  if (typeof record.path === "string") return record.path;
  if (typeof record.file_path === "string") return record.file_path;
  return "";
}
