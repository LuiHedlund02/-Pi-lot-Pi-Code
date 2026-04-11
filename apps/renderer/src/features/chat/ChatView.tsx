import { Loader2 } from "lucide-react";
import { useUiStore } from "../../stores/ui-store";
import { Composer } from "../composer/Composer";
import { MessageTimeline } from "./MessageTimeline";

export function ChatView() {
  const utilityStatus = useUiStore((state) => state.utilityStatus);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {utilityStatus !== "ready" ? (
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 border-b border-yellow-500/30 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-400">
          <Loader2 className="size-4 animate-spin" />
          {utilityStatus === "crashed" ? "Agent process crashed — reconnecting..." : "Connecting to agent..."}
        </div>
      ) : null}
      <MessageTimeline />
      <Composer />
    </div>
  );
}
