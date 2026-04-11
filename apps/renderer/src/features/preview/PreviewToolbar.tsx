import { Loader2, MousePointer2, RotateCw, Search, X } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { usePreviewStore } from "../../stores/preview-store";

interface PreviewToolbarProps {
  onRefresh: () => void;
  onDetect: () => void;
  detecting: boolean;
}

const iconButtonClass =
  "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground";

export function PreviewToolbar({ onRefresh, onDetect, detecting }: PreviewToolbarProps) {
  const url = usePreviewStore((state) => state.url);
  const inspectMode = usePreviewStore((state) => state.inspectMode);
  const setUrl = usePreviewStore((state) => state.setUrl);
  const toggleInspectMode = usePreviewStore((state) => state.toggleInspectMode);
  const closePreview = usePreviewStore((state) => state.closePreview);

  const [draftUrl, setDraftUrl] = useState(url);

  useEffect(() => {
    setDraftUrl(url);
  }, [url]);

  const navigate = () => {
    const nextUrl = draftUrl.trim();
    setDraftUrl(nextUrl || url);
    if (nextUrl) {
      setUrl(nextUrl);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    navigate();
  };

  return (
    <div className="flex h-10 items-center gap-1 border-b border-border bg-card px-2">
      <input
        aria-label="Preview URL"
        className="h-7 min-w-0 flex-1 rounded-md bg-muted px-2 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground"
        onChange={(event) => {
          setDraftUrl(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        placeholder="http://localhost:5173"
        spellCheck={false}
        type="text"
        value={draftUrl}
      />

      <button
        aria-label="Detect dev server"
        className={iconButtonClass}
        disabled={detecting}
        onClick={onDetect}
        title="Auto-detect a running dev server"
        type="button"
      >
        {detecting ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
      </button>

      <button
        aria-label="Refresh preview"
        className={iconButtonClass}
        onClick={onRefresh}
        title="Refresh"
        type="button"
      >
        <RotateCw className="size-4" />
      </button>

      <button
        aria-label={inspectMode ? "Disable inspect mode" : "Enable inspect mode"}
        className={`${iconButtonClass} ${inspectMode ? "bg-primary/20 text-primary hover:bg-primary/20 hover:text-primary" : ""}`}
        onClick={toggleInspectMode}
        type="button"
      >
        <MousePointer2 className="size-4" />
      </button>

      <button
        aria-label="Close preview"
        className={iconButtonClass}
        onClick={closePreview}
        type="button"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
