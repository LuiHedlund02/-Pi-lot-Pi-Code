import { useMemo } from "react";
import { Cpu, Sparkles } from "lucide-react";
import type { ModelInfo } from "@picode/shared";
import { formatCost, formatTokens } from "../../lib/format";
import { getProviderLabel, isKnownProvider } from "../../lib/providers";
import { useSettingsStore } from "../../stores/settings-store";

const getModelValue = (model: Pick<ModelInfo, "provider" | "modelId">) => `${model.provider}:${model.modelId}`;

const parseModelValue = (value: string) => {
  const separatorIndex = value.indexOf(":");
  if (separatorIndex === -1) {
    return undefined;
  }

  return {
    provider: value.slice(0, separatorIndex),
    modelId: value.slice(separatorIndex + 1),
  };
};

export function ModelsSection() {
  const settings = useSettingsStore((s) => s.settings);
  const allModels = useSettingsStore((s) => s.models);
  const providers = useSettingsStore((s) => s.providers);

  const models = useMemo(() => allModels.filter((m) => isKnownProvider(m.provider)), [allModels]);

  const providerStatus = useMemo(() => new Map(providers.map((provider) => [provider.provider, provider])), [providers]);
  const groupedModels = useMemo(() => {
    const groups = new Map<string, ModelInfo[]>();

    for (const model of models) {
      const existing = groups.get(model.provider) ?? [];
      existing.push(model);
      groups.set(model.provider, existing);
    }

    return [...groups.entries()];
  }, [models]);

  const availableModels = models.filter((model) => model.available);
  const selectedValue = settings.defaultModel ? getModelValue(settings.defaultModel) : "";
  const selectedModelExists = !selectedValue || models.some((model) => getModelValue(model) === selectedValue);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold tracking-tight">Models</h3>
        <p className="mt-1 text-sm text-muted-foreground">Browse supported models and choose the default Pi Code should start with.</p>
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-background/60 p-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Cpu className="size-4 text-muted-foreground" />
          <span>Default model</span>
        </div>
        <select
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          disabled={availableModels.length === 0}
          onChange={(event) => {
            const nextModel = parseModelValue(event.target.value);
            void useSettingsStore.getState().updateSettings({ defaultModel: nextModel });
          }}
          value={selectedModelExists ? selectedValue : ""}
        >
          <option value="">{availableModels.length > 0 ? "Select a default model" : "Add an API key to enable models"}</option>
          {!selectedModelExists && selectedValue ? <option value={selectedValue}>{selectedValue}</option> : null}
          {availableModels.map((model) => (
            <option key={getModelValue(model)} value={getModelValue(model)}>
              {getProviderLabel(model.provider)} — {model.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-4">
        {groupedModels.map(([provider, providerModels]) => {
          const configured = Boolean(providerStatus.get(provider)?.configured);

          return (
            <div className={`rounded-xl border border-border bg-background/60 p-4 ${configured ? "" : "opacity-60"}`} key={provider}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold">{getProviderLabel(provider)}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {configured ? "Available for this workspace." : "Add API key in the API Keys tab to enable these models."}
                  </p>
                </div>
                <span className={`h-2 w-2 rounded-full ${configured ? "bg-green-500" : "bg-zinc-600"}`} />
              </div>

              <div className="mt-4 space-y-3">
                {providerModels.map((model) => (
                  <div className="rounded-lg border border-border bg-card/70 p-3" key={getModelValue(model)}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium">{model.name}</div>
                        <div className="mt-1 text-xs text-muted-foreground">{model.modelId}</div>
                      </div>
                      {model.reasoning ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[11px] text-muted-foreground">
                          <Sparkles className="size-3" />
                          Reasoning
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
                      <span>Context: {formatTokens(model.contextWindow)}</span>
                      <span>
                        Cost / 1M: {formatCost(model.cost.input)} in · {formatCost(model.cost.output)} out
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
