import { Send, Square } from "lucide-react";

interface SendButtonProps {
  running: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function SendButton({ running, disabled, onClick }: SendButtonProps) {
  return (
    <button
      className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium transition ${
        running
          ? "bg-destructive text-destructive-foreground hover:opacity-90"
          : "bg-primary text-primary-foreground hover:opacity-90"
      } disabled:cursor-not-allowed disabled:opacity-60`}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {running ? <Square className="size-4 fill-current" /> : <Send className="size-4" />}
      <span>{running ? "Stop" : "Send"}</span>
    </button>
  );
}
