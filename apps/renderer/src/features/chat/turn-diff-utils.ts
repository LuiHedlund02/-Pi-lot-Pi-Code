import type { TimelineNode, TurnDiffFileChange } from "@picode/shared";
import { extractFileContent, extractPath, isRecord } from "./cards/card-utils";

type ToolTimelineNode = Extract<TimelineNode, { type: "tool_call" | "tool_result" }>;

/**
 * Count added / removed lines in a unified diff. Hunk headers (`@@`) and file
 * headers (`+++` / `---`) are ignored — only actual content line markers are
 * counted. Works for empty strings (returns zeros).
 */
export function parseUnifiedDiffStats(diff: string | undefined | null): {
  additions: number;
  deletions: number;
} {
  if (!diff) return { additions: 0, deletions: 0 };

  let additions = 0;
  let deletions = 0;

  for (const rawLine of diff.split(/\r?\n/)) {
    if (rawLine.length === 0) continue;
    // Skip file-header lines.
    if (rawLine.startsWith("+++") || rawLine.startsWith("---")) continue;
    // Skip hunk headers.
    if (rawLine.startsWith("@@")) continue;

    const ch = rawLine[0];
    if (ch === "+") additions += 1;
    else if (ch === "-") deletions += 1;
  }

  return { additions, deletions };
}

/** Count non-empty source lines of a freshly-written file. */
function countContentLines(content: string): number {
  if (!content) return 0;
  // Trim trailing newline so "foo\n" counts as 1 line, not 2.
  const trimmed = content.endsWith("\n") ? content.slice(0, -1) : content;
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\r?\n/).length;
}

/**
 * Extract the list of files that an assistant turn changed, derived from its
 * `edit` and `write` tool calls. Each entry is suitable for feeding straight
 * into `buildTurnDiffTree` from `@picode/shared`.
 *
 * Aggregation rules:
 * - Multiple edits to the same path in the same turn are merged (additions
 *   and deletions sum). The first tool-call id wins as the scroll target.
 * - For `edit` calls we parse `details.diff` (a unified diff) to count
 *   +/- lines.
 * - For `write` calls (new files) we count the content lines as additions
 *   and leave deletions at 0. If the backend emitted a `details.diff` for a
 *   write, that takes precedence.
 * - Tool calls without a meaningful path, or still streaming with no result
 *   yet, are skipped.
 */
export function computeTurnDiffFromToolNodes(
  toolNodes: ReadonlyArray<ToolTimelineNode>,
): TurnDiffFileChange[] {
  // path -> aggregate
  const byPath = new Map<
    string,
    { path: string; additions: number; deletions: number; toolCallId: string }
  >();

  for (const node of toolNodes) {
    const toolName = node.toolName?.toLowerCase?.() ?? "";
    if (toolName !== "edit" && toolName !== "write") continue;

    const path = extractPath(node.args);
    if (!path || path === "Unknown path") continue;

    // Only tool_result nodes carry a final diff. For in-flight tool_call
    // nodes we don't have stats yet; skipping them keeps the card stable
    // while the turn is streaming.
    if (node.type !== "tool_result") continue;
    if (node.isError) continue;

    let additions = 0;
    let deletions = 0;

    const diffText =
      isRecord(node.details) && typeof node.details.diff === "string" ? node.details.diff : "";

    if (diffText) {
      const parsed = parseUnifiedDiffStats(diffText);
      additions = parsed.additions;
      deletions = parsed.deletions;
    } else if (toolName === "write") {
      // No diff emitted for a new file: treat the full content as additions.
      const content = extractFileContent(node.args, node.result);
      additions = countContentLines(content);
      deletions = 0;
    } else {
      // Edit with no diff payload — nothing meaningful to report.
      continue;
    }

    if (additions === 0 && deletions === 0) continue;

    const existing = byPath.get(path);
    if (existing) {
      existing.additions += additions;
      existing.deletions += deletions;
    } else {
      byPath.set(path, {
        path,
        additions,
        deletions,
        toolCallId: node.toolCallId,
      });
    }
  }

  return Array.from(byPath.values());
}
