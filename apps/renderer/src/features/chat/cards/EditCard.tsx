import type { ToolDetails } from "@picode/shared";
import { FileEdit, Loader2 } from "lucide-react";
import { memo, useMemo } from "react";
import { LargeContentPreview } from "./LargeContentPreview";
import { countLines, extractPath, extractResultText, splitLines, ToolCardFrame, useDeferredToolPayload } from "./card-utils";

interface EditCardProps {
  toolCallId: string;
  args: any;
  result?: unknown;
  isError: boolean;
  details?: ToolDetails;
}

interface DiffRow {
  text: string;
  className: string;
  oldNumber?: number;
  newNumber?: number;
}

const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function buildDiffRows(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const line of splitLines(diff)) {
    const hunkMatch = line.match(HUNK_HEADER_PATTERN);
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1]);
      newLine = Number(hunkMatch[2]);
      rows.push({ text: line, className: "text-blue-400" });
      continue;
    }

    if (line.startsWith("+++")) {
      rows.push({ text: line, className: "bg-green-500/15 text-green-400" });
      continue;
    }

    if (line.startsWith("---")) {
      rows.push({ text: line, className: "bg-red-500/15 text-red-400" });
      continue;
    }

    if (line.startsWith("+") && !line.startsWith("+++")) {
      rows.push({ text: line, className: "bg-green-500/15 text-green-400", newNumber: newLine });
      newLine += 1;
      continue;
    }

    if (line.startsWith("-") && !line.startsWith("---")) {
      rows.push({ text: line, className: "bg-red-500/15 text-red-400", oldNumber: oldLine });
      oldLine += 1;
      continue;
    }

    rows.push({ text: line, className: "text-foreground", oldNumber: oldLine, newNumber: newLine });
    oldLine += 1;
    newLine += 1;
  }

  return rows;
}

const DiffRows = memo(function DiffRows({ diffText, toolCallId }: { diffText: string; toolCallId: string }) {
  const rows = useMemo(() => buildDiffRows(diffText), [diffText]);

  return (
    <div className="max-h-96 overflow-auto rounded-lg border border-border bg-zinc-950/50">
      <pre className="min-w-max font-mono text-sm leading-6">
        {rows.map((row, index) => (
          <div key={`${toolCallId}-${index}-${row.text.slice(0, 12)}`} className={`flex ${row.className}`}>
            <span className="w-10 shrink-0 select-none px-2 text-right text-xs text-zinc-500">{row.oldNumber ?? ""}</span>
            <span className="w-10 shrink-0 select-none px-2 text-right text-xs text-zinc-500">{row.newNumber ?? ""}</span>
            <span className="flex-1 whitespace-pre px-2 py-0.5">{row.text || " "}</span>
          </div>
        ))}
      </pre>
    </div>
  );
});

export function EditCard({ toolCallId, args, result, isError, details }: EditCardProps) {
  const {
    details: effectiveDetails,
    result: effectiveResult,
    hydrateError,
    hydratePayload,
    hydratingPayload,
    isDeferred,
  } = useDeferredToolPayload({
    toolCallId,
    result,
    details,
    enabled: details?.deferred === true,
  });
  const path = extractPath(args);
  const diffText = typeof effectiveDetails?.diff === "string" ? effectiveDetails.diff : "";
  const summaryText = extractResultText(effectiveResult)?.trim() || "No edit result available.";
  const diffLineCount = countLines(diffText);

  return (
    <ToolCardFrame
      accentClassName="border-l-green-500"
      badges={
        isError ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] text-red-400">Error</span> : null
      }
      collapsible={false}
      bodyClassName="max-h-96 overflow-y-auto"
      filePath={path}
      icon={<FileEdit className="size-4" />}
      title={<span className="truncate font-mono text-xs text-foreground">{path}</span>}
    >
      <div className="space-y-3">
        <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{summaryText}</div>

        {hydratingPayload ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading full historical diff…
          </div>
        ) : null}

        {hydrateError ? (
          <div className="text-xs text-muted-foreground">
            {hydrateError}
          </div>
        ) : null}

        {diffText ? (
          <LargeContentPreview
            collapseLabel="Hide full diff"
            expandLabel="Render full diff"
            previewCharCount={5000}
            previewLineCount={28}
            renderPreview={(previewText) => (
              <div className="rounded-md border border-border bg-zinc-950/70 p-3">
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-zinc-100">
                  {previewText}
                </pre>
              </div>
            )}
            summary={<div className="text-xs text-muted-foreground">{diffLineCount} diff lines</div>}
            text={diffText}
            onExpand={isDeferred ? hydratePayload : undefined}
            forceExpandable={isDeferred}
          >
            {hydratingPayload && isDeferred ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Loading full historical diff…
              </div>
            ) : (
              <DiffRows diffText={diffText} toolCallId={toolCallId} />
            )}
          </LargeContentPreview>
        ) : null}
      </div>
    </ToolCardFrame>
  );
}
