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
  const threadCompletion = useTimelineStore((state) => state.threadCompletion);

  const messageCount = nodes.filter((node) => node.type === "user" || node.type === "assistant" || node.type === "system").length;
  const modelLabel = model ? `${model.provider}/${model.modelId}` : "Model placeholder";
  const completionLabel = threadCompletion
    ? threadCompletion.state === "error"
      ? "Thread failed"
      : threadCompletion.state === "review_needed"
        ? "Review needed"
        : threadCompletion.state === "needs_input"
          ? "Needs input"
          : threadCompletion.state === "finished"
            ? "Thread finished"
            : "Thread complete"
    : null;

  const completionColor = threadCompletion?.state === "error"
    ? "text-red-400"
    : threadCompletion?.state === "review_needed"
      ? "text-amber-400"
      : threadCompletion?.state === "needs_input"
        ? "text-sky-400"
        : "text-emerald-400";

  return (
    <footer className="flex h-8 items-center justify-between border-t border-border px-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <Circle className={`size-2.5 fill-current ${utilityColor[utilityStatus]}`} />
        <span>{utilityLabel[utilityStatus]}</span>
      </div>
      <div className="truncate">{modelLabel}</div>
      <div className="flex items-center gap-2">
        {completionLabel ? (
          <span className={completionColor}>{completionLabel}</span>
        ) : null}
        <span>{messageCount} messages</span>
      </div>
    </footer>
  );
}
