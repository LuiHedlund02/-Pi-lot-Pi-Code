import { useMemo, useState } from "react";
import { Key, Sparkles, Zap } from "lucide-react";
import { KNOWN_PROVIDERS } from "../../lib/providers";
import { useSettingsStore } from "../../stores/settings-store";
import { useToastStore } from "../../stores/toast-store";
import { useWorkspaceStore } from "../../stores/workspace-store";

export function WelcomeScreen() {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [addingProject, setAddingProject] = useState(false);
  const providers = useSettingsStore((state) => state.providers);
  const setApiKey = useSettingsStore((state) => state.setApiKey);
  const addWorkspace = useWorkspaceStore((state) => state.addWorkspace);
  const addToast = useToastStore((state) => state.addToast);

  const hasConfiguredProvider = useMemo(
    () => providers.some((provider) => KNOWN_PROVIDERS.some((knownProvider) => knownProvider.id === provider.provider) && provider.configured),
    [providers],
  );

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-3xl rounded-xl border border-border bg-card shadow-xl">
        <div className="border-b border-border px-8 py-6 text-center">
          <div className="mx-auto inline-flex size-12 items-center justify-center rounded-2xl border border-border bg-background text-primary">
            <Zap className="size-6" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Pi Code</h1>
          <p className="mt-2 text-sm text-muted-foreground">Welcome! Set up your first AI provider to get started.</p>
        </div>

        <div className="grid gap-4 px-8 py-6 md:grid-cols-3">
          {KNOWN_PROVIDERS.map((provider) => {
            const configured = providers.some((entry) => entry.provider === provider.id && entry.configured);
            const draft = drafts[provider.id] ?? "";
            const disabled = busyProvider === provider.id;

            return (
              <div className="rounded-xl border border-border bg-background/60 p-4" key={provider.id}>
                <div className="flex items-start gap-3">
                  <div className="rounded-lg border border-border bg-card p-2 text-muted-foreground">
                    <Key className="size-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">{provider.label}</h2>
                      <span className={`h-2 w-2 rounded-full ${configured ? "bg-green-500" : "bg-zinc-600"}`} />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{provider.description}</p>
                  </div>
                </div>

                <input
                  className="mt-4 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  onChange={(event) => {
                    const value = event.target.value;
                    setDrafts((current) => ({ ...current, [provider.id]: value }));
                  }}
                  placeholder={configured ? "Configured — enter a new key to replace it" : `${provider.label} API key`}
                  type="password"
                  value={draft}
                />

                <button
                  className="mt-3 w-full rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={!draft.trim() || disabled}
                  onClick={() => {
                    const apiKey = draft.trim();
                    if (!apiKey) {
                      return;
                    }

                    setBusyProvider(provider.id);
                    void setApiKey(provider.id, apiKey)
                      .then(() => {
                        setDrafts((current) => ({ ...current, [provider.id]: "" }));
                        addToast(`${provider.label} API key saved`, "success");
                      })
                      .catch((error) => {
                        console.error(`Failed to save ${provider.label} API key`, error);
                        addToast(`Failed to save ${provider.label} API key`, "error");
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
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-3 border-t border-border px-8 py-5 text-center sm:flex-row sm:justify-between sm:text-left">
          <div className="text-sm text-muted-foreground">
            {hasConfiguredProvider ? (
              <span className="inline-flex items-center gap-2 text-foreground">
                <Sparkles className="size-4 text-primary" />
                You’re ready. Add a project to start your first session.
              </span>
            ) : (
              "You can always update providers later from Settings."
            )}
          </div>
          {hasConfiguredProvider ? (
            <button
              className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={addingProject}
              onClick={() => {
                setAddingProject(true);
                void addWorkspace()
                  .then((workspace) => {
                    if (workspace) {
                      addToast(`Added project: ${workspace.name}`, "success");
                    }
                  })
                  .catch((error) => {
                    console.error("Failed to add project", error);
                    addToast("Failed to add project", "error");
                  })
                  .finally(() => {
                    setAddingProject(false);
                  });
              }}
              type="button"
            >
              Add a project
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
