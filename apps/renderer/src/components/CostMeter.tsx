import { useTimelineStore } from "../stores/timeline-store";
import { formatCost } from "../lib/format";

export function CostMeter() {
  const cost = useTimelineStore((state) => state.stats?.cost ?? 0);

  return (
    <div className="space-y-1 rounded-lg border border-border bg-card/70 p-3">
      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Session Cost</div>
      <div className="text-sm text-muted-foreground">{formatCost(cost)}</div>
    </div>
  );
}
