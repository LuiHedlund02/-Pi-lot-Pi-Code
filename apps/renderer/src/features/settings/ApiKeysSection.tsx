import { useMemo, useState } from "react";
import { Key } from "lucide-react";
import { KNOWN_PROVIDERS } from "../../lib/providers";
import { useSettingsStore } from "../../stores/settings-store";

export function ApiKeysSection() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const providers = useSettingsStore((s) => s.providers);

  const providerStatus = useMemo(() => new Map(providers.map((provider) => [provider.provider, provider])), [providers]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold tracking-tight">API Keys</h3>
        <p className="mt-1 text-sm text-muted-foreground">Keys are write-only. Pi Code only tells you whether a provider is configured.</p>
      </div>

      <div className="space-y-3">
        {KNOWN_PROVIDERS.map((provider) => {
          const status = providerStatus.get(provider.id);
          const configured = Boolean(status?.configured);
          const draft = drafts[provider.id] ?? "";
          const disabled = busyProvider === provider.id;

          return (
            <div className="rounded-xl border border-border bg-background/60 p-4" key={provider.id}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg border border-border bg-card p-2 text-muted-foreground">
                    <Key className="size-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-medium">{provider.label}</h4>
                      <span className={`h-2 w-2 rounded-full ${configured ? "bg-green-500" : "bg-zinc-600"}`} />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{configured ? "Configured" : "Not configured"}</p>
                  </div>
                </div>
                {configured ? (
                  <button
                    className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={disabled}
                    onClick={() => {
                      setBusyProvider(provider.id);
                      void useSettingsStore.getState().removeApiKey(provider.id)
                        .then(() => {
                          setDrafts((current) => ({ ...current, [provider.id]: "" }));
                        })
                        .finally(() => {
                          setBusyProvider(null);
                        });
                    }}
                    type="button"
                  >
                    Remove
                  </button>
                ) : null}
              </div>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
                  onChange={(event) => {
                    const value = event.target.value;
                    setDrafts((current) => ({ ...current, [provider.id]: value }));
                  }}
                  placeholder={configured ? "Configured — enter a new key to replace it" : `Paste ${provider.label} API key`}
                  type="password"
                  value={draft}
                />
                <button
                  className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={!draft.trim() || disabled}
                  onClick={() => {
                    const apiKey = draft.trim();
                    if (!apiKey) {
                      return;
                    }

                    setBusyProvider(provider.id);
                    void useSettingsStore.getState().setApiKey(provider.id, apiKey)
                      .then(() => {
                        setDrafts((current) => ({ ...current, [provider.id]: "" }));
                      })
                      .finally(() => {
                        setBusyProvider(null);
                      });
                  }}
                  type="button"
                >
                  Save
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
