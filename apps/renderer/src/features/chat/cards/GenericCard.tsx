import type { ToolDetails } from "@picode/shared";
import { FileText, Loader2 } from "lucide-react";
import { memo, useMemo } from "react";
import { LargeContentPreview } from "./LargeContentPreview";
import { countLines, stringifyValue, ToolCardFrame, useDeferredToolPayload } from "./card-utils";

interface GenericCardProps {
  toolCallId: string;
  toolName: string;
  args: any;
  result: unknown;
  isError: boolean;
  details?: ToolDetails;
}

const GenericPayloadBody = memo(function GenericPayloadBody({
  args,
  result,
}: {
  args: unknown;
  result: unknown;
}) {
  const payload = useMemo(
    () => `args\n${stringifyValue(args)}\n\nresult\n${stringifyValue(result) || "(pending)"}`,
    [args, result],
  );

  return (
    <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs leading-5 text-muted-foreground">
      {payload}
    </pre>
  );
});

export function GenericCard({ toolCallId, toolName, args, result, isError, details }: GenericCardProps) {
  const {
    args: effectiveArgs,
    result: effectiveResult,
    hydrateError,
    hydratePayload,
    hydratingPayload,
    isDeferred,
  } = useDeferredToolPayload({
    toolCallId,
    args,
    result,
    details,
    enabled: details?.deferred === true,
  });
  const argsText = stringifyValue(effectiveArgs);
  const resultText = stringifyValue(effectiveResult) || "(pending)";
  const fullPayload = `args\n${argsText}\n\nresult\n${resultText}`;
  const totalChars = fullPayload.length;
  const totalLines = countLines(fullPayload);

  return (
    <ToolCardFrame
      accentClassName={isError ? "border-l-red-500" : "border-l-gray-500"}
      badges={
        isError ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] text-red-400">Error</span> : null
      }
      collapsible={false}
      icon={<FileText className="size-4" />}
      isError={isError}
      title={<span className="truncate text-foreground">{toolName}</span>}
    >
      {hydratingPayload ? (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading full historical payload…
        </div>
      ) : null}

      {hydrateError ? (
        <div className="mb-2 text-xs text-muted-foreground">
          {hydrateError}
        </div>
      ) : null}

      <LargeContentPreview
        collapseLabel="Hide raw payload"
        expandLabel="Render raw payload"
        previewCharCount={2600}
        previewLineCount={18}
        renderPreview={(preview) => (
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
              {preview}
            </pre>
          </div>
        )}
        summary={<div className="text-xs text-muted-foreground">{totalLines} lines · {totalChars.toLocaleString()} chars</div>}
        text={fullPayload}
        onExpand={isDeferred ? hydratePayload : undefined}
        forceExpandable={isDeferred}
      >
        {hydratingPayload && isDeferred ? (
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading full historical payload…
          </div>
        ) : (
          <GenericPayloadBody args={effectiveArgs} result={effectiveResult} />
        )}
      </LargeContentPreview>
    </ToolCardFrame>
  );
}
