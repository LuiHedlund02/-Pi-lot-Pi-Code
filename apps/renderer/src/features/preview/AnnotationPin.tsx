import type { Annotation } from "@picode/shared";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

interface AnnotationPinProps {
  annotation: Annotation;
  index: number;
  onUpdateComment: (id: string, comment: string) => void;
  onRemove: (id: string) => void;
}

export function AnnotationPin({ annotation, index, onUpdateComment, onRemove }: AnnotationPinProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftComment, setDraftComment] = useState(annotation.comment);

  useEffect(() => {
    if (!isEditing) {
      setDraftComment(annotation.comment);
    }
  }, [annotation.comment, isEditing]);

  useEffect(() => {
    if (!isEditing) {
      return;
    }

    textareaRef.current?.focus();
    textareaRef.current?.setSelectionRange(annotation.comment.length, annotation.comment.length);
  }, [annotation.comment.length, isEditing]);

  const saveAndClose = () => {
    onUpdateComment(annotation.id, draftComment);
    setIsEditing(false);
  };

  const closeWithoutSaving = () => {
    setDraftComment(annotation.comment);
    setIsEditing(false);
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeWithoutSaving();
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      saveAndClose();
    }
  };

  return (
    <div className="relative pointer-events-auto">
      <button
        aria-label={`Annotation ${index + 1}: ${annotation.comment || "Click to add comment"}`}
        className={`inline-flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow-lg transition hover:scale-105 ${annotation.isStale ? "border-2 border-red-500" : "border border-border/40"}`}
        onClick={() => {
          setIsEditing(true);
        }}
        type="button"
      >
        {index + 1}
      </button>

      {isEditing ? (
        <div className="absolute left-1/2 top-full z-20 mt-2 w-64 -translate-x-1/2 rounded-md border border-border bg-popover p-2 shadow-lg">
          <button
            aria-label={`Delete annotation ${index + 1}`}
            className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            onClick={() => {
              onRemove(annotation.id);
              setIsEditing(false);
            }}
            type="button"
          >
            <X className="size-3.5" />
          </button>

          <textarea
            ref={textareaRef}
            className="min-h-20 w-full resize-none rounded-md border border-border bg-background px-2 py-1.5 pr-7 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
            onChange={(event) => {
              setDraftComment(event.target.value);
            }}
            onKeyDown={handleTextareaKeyDown}
            placeholder="Add a comment..."
            rows={4}
            value={draftComment}
          />

          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>{annotation.isStale ? "Element changed" : "Enter to save"}</span>
            <span>Shift+Enter for newline</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
