import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ModelInfo } from "@picode/shared";
import { api } from "../../api";
import { getProviderLabel } from "../../lib/providers";
import { useSessionStore } from "../../stores/session-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useTimelineStore } from "../../stores/timeline-store";

export function ModelPicker() {
  const [open, setOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const allModels = useSettingsStore((s) => s.models);
  const modelFromTimeline = useTimelineStore((s) => s.model);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handler = (event: MouseEvent) => {
      if (!dropdownRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (!activeSessionPath || allModels.length === 0) {
      setOpen(false);
    }
  }, [activeSessionPath, allModels.length]);

  const groupedModels = useMemo(() => {
    const groups = new Map<string, ModelInfo[]>();

    for (const model of allModels) {
      const providerModels = groups.get(model.provider) ?? [];
      providerModels.push(model);
      groups.set(model.provider, providerModels);
    }

    return [...groups.entries()];
  }, [allModels]);

  const currentLabel = modelFromTimeline
    ? allModels.find((model) => model.provider === modelFromTimeline.provider && model.modelId === modelFromTimeline.modelId)?.name
      ?? modelFromTimeline.modelId
    : "Select model";

  const disabled = !activeSessionPath || updating || allModels.length === 0;

  return (
    <div ref={dropdownRef} className="relative">
      <button
        className="flex h-9 min-w-[160px] items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
        disabled={disabled}
        onClick={() => {
          setOpen((current) => !current);
        }}
        type="button"
      >
        <span className="flex-1 truncate text-left">{currentLabel}</span>
        <ChevronDown className={`size-3.5 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div className="absolute bottom-full left-0 z-50 mb-1 max-h-[300px] w-[280px] overflow-y-auto rounded-lg border border-border bg-card shadow-xl">
          {groupedModels.map(([provider, models]) => (
            <div key={provider}>
              <div className="sticky top-0 bg-card px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {getProviderLabel(provider)}
              </div>

              {models.map((model) => {
                const isSelected =
                  modelFromTimeline?.provider === model.provider && modelFromTimeline.modelId === model.modelId;

                return (
                  <button
                    className={`flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors ${
                      isSelected ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-muted"
                    } ${!model.available ? "cursor-not-allowed opacity-40" : ""}`}
                    disabled={!model.available || updating}
                    key={`${model.provider}:${model.modelId}`}
                    onClick={() => {
                      if (!activeSessionPath) {
                        return;
                      }

                      setUpdating(true);
                      void api
                        .setModel(activeSessionPath, model.provider, model.modelId)
                        .then(() => {
                          useTimelineStore.getState().setModel({ provider: model.provider, modelId: model.modelId });
                        })
                        .finally(() => {
                          setUpdating(false);
                        });
                      setOpen(false);
                    }}
                    type="button"
                  >
                    <span className="flex-1 truncate text-left">{model.name || model.modelId}</span>
                    {model.reasoning ? (
                      <span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px] text-primary">reasoning</span>
                    ) : null}
                    <span className="text-[10px] text-muted-foreground">{formatContext(model.contextWindow)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function formatContext(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(0)}M`;
  }

  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(0)}k`;
  }

  return String(value);
}
