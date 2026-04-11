import type { ReactNode } from "react";

interface ComposerActionChipProps {
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
}

export function ComposerActionChip({
  children,
  active = false,
  disabled = false,
  onClick,
  title,
}: ComposerActionChipProps) {
  return (
    <button
      aria-pressed={active || undefined}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
        active
          ? "border-primary/40 bg-primary/10 text-foreground"
          : "border-border bg-background/70 text-muted-foreground hover:bg-muted hover:text-foreground"
      } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
      disabled={disabled}
      onClick={onClick}
      title={title}
      type="button"
    >
      {children}
    </button>
  );
}
