import { useMemo, useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { api } from "../../api";
import { useSessionStore } from "../../stores/session-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useTimelineStore } from "../../stores/timeline-store";

const THINKING_OPTIONS = ["default", "low", "medium", "high", "max"] as const;

const THINKING_LABELS: Record<(typeof THINKING_OPTIONS)[number], string> = {
  default: "Thinking: default",
  low: "Thinking: low",
  medium: "Thinking: medium",
  high: "Thinking: high",
  max: "Thinking: max",
};

function isThinkingOption(value: string): value is (typeof THINKING_OPTIONS)[number] {
  return THINKING_OPTIONS.includes(value as (typeof THINKING_OPTIONS)[number]);
}

export function ThinkingPicker() {
  const [updating, setUpdating] = useState(false);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);

  // STABLE selectors — primitive values only
  const defaultThinkingLevel = useSettingsStore((s) => s.settings.defaultThinkingLevel);
  const thinkingLevelFromTimeline = useTimelineStore((s) => s.thinkingLevel);

  // Derived in component
  const thinkingLevel = thinkingLevelFromTimeline ?? defaultThinkingLevel ?? "default";
  const safeThinkingLevel = useMemo(() => (isThinkingOption(thinkingLevel) ? thinkingLevel : "default"), [thinkingLevel]);

  return (
    <label className="relative inline-flex h-9 min-w-[168px] items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-foreground">
      <Sparkles className="size-3.5 text-muted-foreground" />
      <span className="truncate pr-6 text-sm text-muted-foreground sm:text-foreground">{THINKING_LABELS[safeThinkingLevel]}</span>
      <ChevronDown className="pointer-events-none absolute right-2 size-4 text-muted-foreground" />
      <select
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        disabled={!activeSessionPath || updating}
        onChange={(e) => {
          const next = e.target.value;
          if (!activeSessionPath || !isThinkingOption(next)) return;
          setUpdating(true);
          void api
            .setThinkingLevel(activeSessionPath, next)
            .then(() => useTimelineStore.getState().setThinkingLevel(next))
            .finally(() => setUpdating(false));
        }}
        value={safeThinkingLevel}
      >
        {THINKING_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {option === "default" ? "Default" : option.charAt(0).toUpperCase() + option.slice(1)}
          </option>
        ))}
      </select>
    </label>
  );
}
