import { useEffect, useState } from "react";
import { formatDuration } from "./turn-utils";

interface WorkingIndicatorProps {
  /** Wall-clock ms timestamp marking when the turn started working. */
  startedAt: number;
}

/**
 * Live "··· Working for Xm Ys" indicator that ticks once per second.
 * Mirrors the in-flight footer in the screenshot.
 */
export function WorkingIndicator({ startedAt }: WorkingIndicatorProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const elapsed = Math.max(0, now - startedAt);

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
    >
      <span aria-hidden="true" className="inline-flex gap-0.5">
        <span className="inline-block size-1 animate-pulse rounded-full bg-muted-foreground/60 [animation-delay:0ms]" />
        <span className="inline-block size-1 animate-pulse rounded-full bg-muted-foreground/60 [animation-delay:150ms]" />
        <span className="inline-block size-1 animate-pulse rounded-full bg-muted-foreground/60 [animation-delay:300ms]" />
      </span>
      <span>Working for {formatDuration(elapsed)}</span>
    </div>
  );
}
