import { Zap } from "lucide-react";
import { useSessionStore } from "../../stores/session-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useToastStore } from "../../stores/toast-store";

export function OpenAIFastModeToggle() {
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);
  const model = useTimelineStore((s) => s.model);
  const enabled = useSettingsStore((s) => s.settings.openAIFastMode ?? false);

  const provider = model?.provider ?? null;
  const supportsFastMode = provider === "openai" || provider === "openai-codex";

  if (!supportsFastMode) {
    return null;
  }

  const disabled = !activeSessionPath;
  const label = provider === "openai-codex" ? "Codex" : "OpenAI";
  const title = !activeSessionPath
    ? `Open a session to change ${label} fast mode`
    : `Toggle ${label} fast mode. This updates your global Pi config and typically applies to newly opened ${label} sessions.`;

  return (
    <button
      aria-label={`Toggle ${label} fast mode`}
      aria-pressed={enabled}
      className={`flex h-9 items-center gap-2 rounded-md border px-3 text-sm transition-colors ${
        enabled
          ? "border-sky-500/50 bg-sky-500/10 text-sky-300"
          : "border-border bg-background text-muted-foreground"
      } ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-muted hover:text-foreground"}`}
      disabled={disabled}
      onClick={() => {
        if (disabled) {
          return;
        }

        const next = !enabled;
        void useSettingsStore.getState()
          .updateSettings({ openAIFastMode: next })
          .then(() => {
            useToastStore.getState().addToast(
              next
                ? `${label} fast mode enabled for new ${label} sessions`
                : `${label} fast mode disabled`,
              "info",
              2500,
            );
          });
      }}
      title={title}
      type="button"
    >
      <Zap className="size-3.5" />
      <span className="whitespace-nowrap">Fast</span>
      <span className="text-[11px] opacity-80">{enabled ? "On" : "Off"}</span>
    </button>
  );
}
