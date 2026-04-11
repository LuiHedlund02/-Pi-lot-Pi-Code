import { Brain, ChevronRight } from "lucide-react";
import { useState } from "react";
import { StreamingCursor } from "./StreamingCursor";

interface ThinkingBlockProps {
  text: string;
  isStreaming?: boolean;
}

export function ThinkingBlock({ text, isStreaming = false }: ThinkingBlockProps) {
  const [expanded, setExpanded] = useState(false);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const preview = text.length > 150 ? `${text.slice(0, 150)}...` : text;

  return (
    <div className="mb-3 rounded-lg border border-border/50 bg-muted/20">
      <button
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs"
        onClick={() => setExpanded((current) => !current)}
        type="button"
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`}
        />
        <Brain className="size-3.5 shrink-0 text-purple-400" />
        <span className="font-medium text-muted-foreground">Thinking</span>
        <span className="ml-auto text-[10px] text-muted-foreground/60">{wordCount} words</span>
      </button>
      {expanded ? (
        <div className="max-h-64 overflow-y-auto border-t border-border/30 px-3 py-2 text-xs leading-5 text-muted-foreground italic">
          <p className="whitespace-pre-wrap">
            {text}
            {isStreaming ? <StreamingCursor className="text-muted-foreground" /> : null}
          </p>
        </div>
      ) : (
        <div className="border-t border-border/30 px-3 py-1.5 text-xs leading-5 text-muted-foreground/70 italic">
          {preview}
          {isStreaming ? <StreamingCursor className="text-muted-foreground" /> : null}
        </div>
      )}
    </div>
  );
}
