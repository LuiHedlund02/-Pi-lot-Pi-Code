import { Bell, Gauge, MonitorPlay, Palette, Sparkles } from "lucide-react";
import { useSettingsStore } from "../../stores/settings-store";

const THINKING_LEVELS = ["low", "medium", "high", "max"] as const;

export function GeneralSection() {
  const settings = useSettingsStore((s) => s.settings);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold tracking-tight">General</h3>
        <p className="mt-1 text-sm text-muted-foreground">Configure the defaults Pi Code should use for new sessions.</p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="size-4 text-muted-foreground" />
            <span>Default thinking level</span>
          </div>
          <select
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            onChange={(event) => {
              void useSettingsStore.getState().updateSettings({ defaultThinkingLevel: event.target.value });
            }}
            value={settings.defaultThinkingLevel ?? "medium"}
          >
            {THINKING_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level.charAt(0).toUpperCase() + level.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-border bg-background/60 p-4">
          <label className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium">Auto-compaction</div>
              <p className="mt-1 text-sm text-muted-foreground">Automatically compact long sessions when the context window fills up.</p>
            </div>
            <input
              checked={settings.autoCompaction ?? false}
              className="h-4 w-4 rounded border-border bg-background"
              onChange={(event) => {
                void useSettingsStore.getState().updateSettings({ autoCompaction: event.target.checked });
              }}
              type="checkbox"
            />
          </label>
        </div>

        <div className="rounded-xl border border-border bg-background/60 p-4">
          <label className="flex items-center justify-between gap-4">
            <div className="pr-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Gauge className="size-4 text-muted-foreground" />
                <span>OpenAI / Codex fast mode</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Sends OpenAI and Codex models with a faster service tier when available. This updates Pi’s
                <code className="mx-1 rounded bg-muted px-1 py-0.5 text-xs">models.json</code>
                config and typically applies to newly opened sessions.
              </p>
            </div>
            <input
              checked={settings.openAIFastMode ?? false}
              className="h-4 w-4 rounded border-border bg-background"
              onChange={(event) => {
                void useSettingsStore.getState().updateSettings({ openAIFastMode: event.target.checked });
              }}
              type="checkbox"
            />
          </label>
        </div>

        <div className="rounded-xl border border-border bg-background/60 p-4">
          <label className="flex items-center justify-between gap-4">
            <div className="pr-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <MonitorPlay className="size-4 text-muted-foreground" />
                <span>Preview auto-detect</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Restore the preview URL and open state between launches, then auto-detect a dev server when no preview URL is
                saved yet or when you switch to a different project.
              </p>
            </div>
            <input
              checked={settings.previewAutoDetect ?? true}
              className="h-4 w-4 rounded border-border bg-background"
              onChange={(event) => {
                void useSettingsStore.getState().updateSettings({ previewAutoDetect: event.target.checked });
              }}
              type="checkbox"
            />
          </label>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Bell className="size-4 text-muted-foreground" />
            <span>Completion notifications</span>
          </div>

          <label className="flex items-start justify-between gap-4 rounded-lg border border-border/60 bg-background/50 px-3 py-3">
            <div className="pr-4">
              <div className="text-sm font-medium">In-app thread completion toasts</div>
              <p className="mt-1 text-sm text-muted-foreground">Show a toast when a thread finishes in the background.</p>
            </div>
            <input
              checked={settings.inAppCompletionNotifications ?? true}
              className="mt-1 h-4 w-4 rounded border-border bg-background"
              onChange={(event) => {
                const checked = event.target.checked;
                void useSettingsStore.getState().updateSettings({
                  inAppCompletionNotifications: checked,
                  notifyOnActiveThreadCompletion: checked ? settings.notifyOnActiveThreadCompletion : false,
                });
              }}
              type="checkbox"
            />
          </label>

          <label className="flex items-start justify-between gap-4 rounded-lg border border-border/60 bg-background/50 px-3 py-3">
            <div className="pr-4">
              <div className="text-sm font-medium">Also notify for the active thread</div>
              <p className="mt-1 text-sm text-muted-foreground">Keep completion toasts on even while you are already viewing that conversation.</p>
            </div>
            <input
              checked={(settings.inAppCompletionNotifications ?? true) && (settings.notifyOnActiveThreadCompletion ?? false)}
              className="mt-1 h-4 w-4 rounded border-border bg-background"
              disabled={!(settings.inAppCompletionNotifications ?? true)}
              onChange={(event) => {
                void useSettingsStore.getState().updateSettings({ notifyOnActiveThreadCompletion: event.target.checked });
              }}
              type="checkbox"
            />
          </label>
        </div>

        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Palette className="size-4 text-muted-foreground" />
            <span>Theme</span>
          </div>
          <input
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground"
            disabled
            readOnly
            value="Dark (more themes coming later)"
          />
        </div>
      </div>
    </div>
  );
}
