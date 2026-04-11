import type { ToolDetails } from "@picode/shared";
import { FileText, Loader2, Search } from "lucide-react";
import { LargeContentPreview } from "./LargeContentPreview";
import { extractResultText, summarizeToolCall, splitLines, ToolCardFrame, useDeferredToolPayload } from "./card-utils";

interface FindGrepCardProps {
  toolCallId: string;
  toolName: string;
  args: any;
  result?: unknown;
  details?: ToolDetails;
}

function getCommand(toolName: string, args: unknown): string {
  const summary = summarizeToolCall(toolName, args);
  return summary || "Search";
}

export function FindGrepCard({ toolCallId, toolName, args, result, details }: FindGrepCardProps) {
  const {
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
  const command = getCommand(toolName, args);
  const text = extractResultText(effectiveResult) ?? "";
  const lines = splitLines(text).filter((line) => line.trim().length > 0);

  return (
    <ToolCardFrame
      accentClassName="border-l-zinc-600"
      badges={
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {lines.length} {lines.length === 1 ? "result" : "results"}
        </span>
      }
      collapsible={false}
      icon={<Search className="size-4" />}
      title={<span className="truncate font-mono text-xs text-foreground">{command}</span>}
    >
      {hydratingPayload ? (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading full historical results…
        </div>
      ) : null}

      {hydrateError ? (
        <div className="mb-2 text-xs text-muted-foreground">
          {hydrateError}
        </div>
      ) : null}

      {lines.length > 0 ? (
        <LargeContentPreview
          collapseLabel="Hide all results"
          expandLabel="Render all results"
          previewCharCount={5000}
          previewLineCount={24}
          renderPreview={(previewText) => (
            <div className="rounded-md border border-border bg-muted/30 p-3">
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
                {previewText}
              </pre>
            </div>
          )}
          summary={<div className="text-xs text-muted-foreground">{text.length.toLocaleString()} chars</div>}
          text={text}
          onExpand={isDeferred ? hydratePayload : undefined}
          forceExpandable={isDeferred}
        >
          <div className="max-h-96 overflow-y-auto space-y-1">
            {hydratingPayload && isDeferred ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Loading full historical results…
              </div>
            ) : lines.map((line, index) => (
              <div key={`${toolCallId}-${index}-${line.slice(0, 12)}`} className="flex items-start gap-2 rounded-md px-1 py-1 text-sm">
                <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="break-all font-mono text-xs text-foreground">{line}</span>
              </div>
            ))}
          </div>
        </LargeContentPreview>
      ) : (
        <div className="text-xs text-muted-foreground">No matching files.</div>
      )}
    </ToolCardFrame>
  );
}
