import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { buildTextPreview, isLargeText } from "./card-utils";

interface LargeContentPreviewProps {
  text: string;
  children: ReactNode;
  previewLineCount?: number;
  previewCharCount?: number;
  defaultExpanded?: boolean;
  expandLabel?: string;
  collapseLabel?: string;
  summary?: ReactNode;
  renderPreview?: (previewText: string, isTruncated: boolean) => ReactNode;
  onExpand?: () => void;
  forceExpandable?: boolean;
}

export function LargeContentPreview({
  text,
  children,
  previewLineCount = 18,
  previewCharCount = 4000,
  defaultExpanded = false,
  expandLabel = "Render full output",
  collapseLabel = "Hide full output",
  summary,
  renderPreview,
  onExpand,
  forceExpandable = false,
}: LargeContentPreviewProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const large = useMemo(
    () => isLargeText(text, { maxLines: previewLineCount, maxChars: previewCharCount }),
    [previewCharCount, previewLineCount, text],
  );
  const previewText = useMemo(
    () => buildTextPreview(text, { maxLines: previewLineCount, maxChars: previewCharCount }),
    [previewCharCount, previewLineCount, text],
  );

  const expandable = forceExpandable || large;

  if (!expandable) {
    return (
      <div className="space-y-3">
        {summary}
        {children}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {summary}

      {expanded ? children : renderPreview ? renderPreview(previewText, large) : (
        <div className="rounded-md border border-border bg-muted/30 p-3">
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted-foreground">
            {previewText || "(no output)"}
          </pre>
        </div>
      )}

      <button
        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
        onClick={() => setExpanded((current) => {
          const next = !current;
          if (next) {
            onExpand?.();
          }
          return next;
        })}
        type="button"
      >
        {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {expanded ? collapseLabel : expandLabel}
      </button>
    </div>
  );
}
