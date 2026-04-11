import type { ToolDetails } from "@picode/shared";
import { Loader2, Terminal } from "lucide-react";
import { TerminalOutput } from "../../../components/TerminalOutput";
import { LargeContentPreview } from "./LargeContentPreview";
import { countLines, extractBashText, extractExitCode, isRecord, ToolCardFrame, useDeferredToolPayload } from "./card-utils";

interface BashCardProps {
  toolCallId: string;
  args: any;
  partialResult?: unknown;
  result?: unknown;
  isError: boolean;
  details?: ToolDetails;
}

export function BashCard({ toolCallId, args, partialResult, result, isError, details }: BashCardProps) {
  const {
    details: effectiveDetails,
    result: hydratedResult,
    hydrateError,
    hydratePayload,
    hydratingPayload,
    isDeferred,
  } = useDeferredToolPayload({
    toolCallId,
    result,
    details,
    enabled: result !== undefined && details?.deferred === true,
  });
  const command = isRecord(args) && typeof args.command === "string" ? args.command : "";
  const isPending = result === undefined;
  const liveOutput = partialResult ?? hydratedResult;
  const output = liveOutput == null ? "Running command..." : extractBashText(liveOutput);
  const exitCode = extractExitCode(hydratedResult ?? result);
  const isTruncated = Boolean(effectiveDetails?.truncation);
  const hasFailure = isError || (typeof exitCode === "number" && exitCode !== 0);
  const lineCount = countLines(output);

  return (
    <ToolCardFrame
      accentClassName={hasFailure ? "border-l-red-500" : "border-l-amber-500"}
      badges={
        <>
          {isPending ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Running
            </span>
          ) : null}
          {typeof exitCode === "number" ? (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] ${
                exitCode === 0 ? "bg-green-500/15 text-green-400" : "bg-red-500/15 text-red-400"
              }`}
            >
              exit {exitCode}
            </span>
          ) : null}
          {isError ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] text-red-400">Error</span> : null}
        </>
      }
      collapsible={false}
      icon={<Terminal className="size-4" />}
      isError={hasFailure}
      title={<span className="truncate font-mono text-xs text-foreground">$ {command || "bash"}</span>}
    >
      <div className="space-y-2">
        {hydratingPayload ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading full historical terminal output…
          </div>
        ) : null}

        {hydrateError ? (
          <div className="text-xs text-muted-foreground">
            {hydrateError}
          </div>
        ) : null}

        {isTruncated ? (
          <div className="rounded-md border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-300">
            Output truncated
          </div>
        ) : null}

        <LargeContentPreview
          collapseLabel="Hide terminal output"
          expandLabel="Render full terminal output"
          previewCharCount={5000}
          previewLineCount={14}
          renderPreview={(previewText) => (
            <div className="rounded-md border border-border bg-zinc-950/70 p-3">
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-zinc-100">
                {previewText || "(no output)"}
              </pre>
            </div>
          )}
          summary={
            <div className="text-xs text-muted-foreground">
              {lineCount} {lineCount === 1 ? "line" : "lines"} · {output.length.toLocaleString()} chars
            </div>
          }
          text={output}
          onExpand={isDeferred ? hydratePayload : undefined}
          forceExpandable={isDeferred}
        >
          <div className="max-h-96 overflow-y-auto">
            {hydratingPayload && isDeferred ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Loading full historical terminal output…
              </div>
            ) : (
              <TerminalOutput text={output} />
            )}
          </div>
        </LargeContentPreview>
      </div>
    </ToolCardFrame>
  );
}
