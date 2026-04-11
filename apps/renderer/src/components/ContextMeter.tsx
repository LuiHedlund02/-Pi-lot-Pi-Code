import { useMemo } from "react";
import { useTimelineStore } from "../stores/timeline-store";

export function ContextMeter() {
  const stats = useTimelineStore((s) => s.stats);

  const { used, total, percent } = useMemo(() => {
    const ctx = stats?.contextUsage;
    if (!ctx) {
      return { used: 0, total: 0, percent: 0 };
    }

    return {
      used: ctx.used ?? 0,
      total: ctx.total ?? 0,
      percent: ctx.total ? Math.round(((ctx.used ?? 0) / ctx.total) * 100) : 0,
    };
  }, [stats]);

  if (!total) {
    return null;
  }

  const formatTokens = (value: number) => {
    if (value >= 1_000_000) {
      return `${(value / 1_000_000).toFixed(1)}M`;
    }

    if (value >= 1_000) {
      return `${(value / 1_000).toFixed(1)}k`;
    }

    return String(value);
  };

  const color = percent > 80 ? "text-red-400" : percent > 60 ? "text-yellow-400" : "text-emerald-400";
  const strokeColor = percent > 80 ? "stroke-red-400" : percent > 60 ? "stroke-yellow-400" : "stroke-emerald-400";

  const size = 32;
  const strokeWidth = 3;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const normalizedPercent = Math.max(0, Math.min(percent, 100));
  const offset = circumference - (normalizedPercent / 100) * circumference;

  return (
    <div className="group relative flex items-center gap-2">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-muted/30"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={strokeColor}
        />
      </svg>
      <div className="text-[11px] leading-tight">
        <div className={`font-medium ${color}`}>{percent}%</div>
        <div className="text-muted-foreground/60">{formatTokens(used)}</div>
      </div>

      <div className="absolute bottom-full left-0 z-50 mb-2 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs shadow-lg group-hover:block">
        <div className="font-medium text-foreground">Context Window</div>
        <div className="text-muted-foreground">{formatTokens(used)} / {formatTokens(total)} tokens</div>
        <div className="text-muted-foreground">{percent}% used</div>
      </div>
    </div>
  );
}
