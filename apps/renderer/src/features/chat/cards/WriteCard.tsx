import type { ToolDetails } from "@picode/shared";
import { FilePlus, Loader2 } from "lucide-react";
import { CodeBlock } from "../../../components/CodeBlock";
import { LargeContentPreview } from "./LargeContentPreview";
import { countLines, extractFileContent, extractPath, getLanguageFromPath, ToolCardFrame, useDeferredToolPayload } from "./card-utils";

interface WriteCardProps {
  toolCallId: string;
  args: any;
  result?: unknown;
  isError: boolean;
  details?: ToolDetails;
}

export function WriteCard({ toolCallId, args, result, isError, details }: WriteCardProps) {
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
  const path = extractPath(effectiveArgs);
  const content = extractFileContent(effectiveArgs, effectiveResult) || "No file content available.";
  const lineCount = countLines(content);
  const language = getLanguageFromPath(path);

  return (
    <ToolCardFrame
      accentClassName="border-l-green-500"
      badges={
        <>
          <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] text-green-400">New File</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {lineCount} {lineCount === 1 ? "line" : "lines"}
          </span>
          {isError ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] text-red-400">Error</span> : null}
        </>
      }
      collapsible={false}
      filePath={path}
      icon={<FilePlus className="size-4" />}
      title={<span className="truncate font-mono text-xs text-foreground">{path}</span>}
    >
      {hydratingPayload ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading full historical file contents…
        </div>
      ) : null}

      {hydrateError ? (
        <div className="text-xs text-muted-foreground">
          {hydrateError}
        </div>
      ) : null}

      <LargeContentPreview
        collapseLabel="Hide full file"
        expandLabel="Render full file"
        previewCharCount={5000}
        previewLineCount={20}
        renderPreview={(previewText) => (
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
              {previewText || "(no file content)"}
            </pre>
          </div>
        )}
        summary={<div className="text-xs text-muted-foreground">{content.length.toLocaleString()} chars</div>}
        text={content}
        onExpand={isDeferred ? hydratePayload : undefined}
        forceExpandable={isDeferred}
      >
        <div className="max-h-96 overflow-y-auto">
          {hydratingPayload && isDeferred ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              Loading full historical file contents…
            </div>
          ) : (
            <CodeBlock code={content} language={language} showLineNumbers />
          )}
        </div>
      </LargeContentPreview>
    </ToolCardFrame>
  );
}
