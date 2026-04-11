import type { Annotation } from "@picode/shared";
import { X } from "lucide-react";

type AnnotationChipProps = {
  annotation: Annotation;
  index: number;
  onRemove: (id: string) => void;
  onClick?: () => void;
};

export function AnnotationChip({ annotation, index, onRemove, onClick }: AnnotationChipProps) {
  const label = annotation.comment.trim() || annotation.element.selector || annotation.element.breadcrumb || `<${annotation.element.tagName}>`;

  return (
    <div
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1 text-xs ${annotation.isStale ? "border-amber-500/50 bg-amber-500/10 text-amber-200" : "border-border bg-muted/50 text-foreground"}`}
      role="listitem"
    >
      <button
        className="inline-flex min-w-0 items-center gap-1 text-left"
        onClick={onClick}
        type="button"
      >
        <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
          {index + 1}
        </span>
        <span className="truncate">
          {label}
        </span>
      </button>
      <button
        aria-label={`Remove annotation ${index + 1}`}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/80 hover:text-foreground"
        onClick={(event) => {
          event.stopPropagation();
          onRemove(annotation.id);
        }}
        type="button"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}
