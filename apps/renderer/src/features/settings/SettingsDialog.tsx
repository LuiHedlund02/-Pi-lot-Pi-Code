import { useEffect, useMemo, useState } from "react";
import { Cpu, Key, Palette, Smartphone, X } from "lucide-react";
import { ApiKeysSection } from "./ApiKeysSection";
import { GeneralSection } from "./GeneralSection";
import { ModelsSection } from "./ModelsSection";
import { RemoteSection } from "./RemoteSection";
import { useSettingsStore } from "../../stores/settings-store";
import { useUiStore } from "../../stores/ui-store";

type SettingsTab = "general" | "apiKeys" | "models" | "mobile";

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
  { id: "general", label: "General", icon: Palette },
  { id: "apiKeys", label: "API Keys", icon: Key },
  { id: "models", label: "Models", icon: Cpu },
  { id: "mobile", label: "Mobile", icon: Smartphone },
];

export function SettingsDialog() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const settingsOpen = useUiStore((state) => state.settingsOpen);
  const setSettingsOpen = useUiStore((state) => state.setSettingsOpen);
  const loading = useSettingsStore((state) => state.loading);

  const handleClose = () => {
    setSettingsOpen(false);
  };

  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        useUiStore.getState().setSettingsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    const store = useSettingsStore.getState();
    void Promise.all([store.loadSettings(), store.loadProviders(), store.loadModels()]);
  }, [settingsOpen]);

  const content = useMemo(() => {
    switch (activeTab) {
      case "apiKeys":
        return <ApiKeysSection />;
      case "models":
        return <ModelsSection />;
      case "mobile":
        return <RemoteSection />;
      case "general":
      default:
        return <GeneralSection />;
    }
  }, [activeTab]);

  if (!settingsOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={handleClose}
      role="presentation"
    >
      <div
        className="max-h-[80vh] w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
            <p className="mt-1 text-sm text-muted-foreground">Manage defaults, providers, and available models.</p>
          </div>
          <button
            aria-label="Close settings"
            className="rounded-md p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            onClick={handleClose}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="border-b border-border px-3">
          <div className="flex flex-wrap gap-1 pt-2">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = tab.id === activeTab;

              return (
                <button
                  className={`inline-flex items-center gap-2 border-b px-3 py-2 text-sm transition ${
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                  }}
                  type="button"
                >
                  <Icon className="size-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-h-[calc(80vh-121px)] overflow-y-auto px-6 py-5">
          {loading ? <div className="text-sm text-muted-foreground">Loading settings…</div> : content}
        </div>
      </div>
    </div>
  );
}
