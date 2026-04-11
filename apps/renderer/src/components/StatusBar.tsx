import { Circle } from "lucide-react";
import { useTimelineStore } from "../stores/timeline-store";
import { useUiStore } from "../stores/ui-store";

const utilityLabel: Record<"ready" | "crashed" | "restarting", string> = {
  ready: "Connected",
  crashed: "Disconnected",
  restarting: "Reconnecting",
};

const utilityColor: Record<"ready" | "crashed" | "restarting", string> = {
  ready: "text-emerald-400",
  crashed: "text-red-400",
  restarting: "text-amber-400",
};

export function StatusBar() {
  const utilityStatus = useUiStore((state) => state.utilityStatus);
  const nodes = useTimelineStore((state) => state.nodes);
  const model = useTimelineStore((state) => state.model);

  const messageCount = nodes.filter((node) => node.type === "user" || node.type === "assistant" || node.type === "system").length;
  const modelLabel = model ? `${model.provider}/${model.modelId}` : "Model placeholder";

  return (
    <footer className="flex h-8 items-center justify-between border-t border-border px-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <Circle className={`size-2.5 fill-current ${utilityColor[utilityStatus]}`} />
        <span>{utilityLabel[utilityStatus]}</span>
      </div>
      <div className="truncate">{modelLabel}</div>
      <div>{messageCount} messages</div>
    </footer>
  );
}
