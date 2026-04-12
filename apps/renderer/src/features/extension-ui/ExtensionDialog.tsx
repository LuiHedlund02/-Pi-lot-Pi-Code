import { useEffect, useMemo, useState } from "react";
import type { ExtensionUIRequest } from "@picode/shared";
import { X } from "lucide-react";
import { api } from "../../api";
import { useSessionActivityStore } from "../../stores/session-activity-store";
import { useSessionStore } from "../../stores/session-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUiStore } from "../../stores/ui-store";

type ParsedSelectOption = { label: string; value: string };

type ParsedSelectConfig = {
  title: string;
  message: string;
  options: ParsedSelectOption[];
  defaultValue: string;
};

type ParsedConfirmConfig = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
};

type ParsedInputConfig = {
  title: string;
  message: string;
  placeholder: string;
  defaultValue: string;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : null;

const getString = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);

const parseSelectConfig = (config: unknown): ParsedSelectConfig => {
  const record = asRecord(config);
  const rawOptions = Array.isArray(record?.options) ? record.options : [];
  const options = rawOptions
    .map((option) => {
      if (typeof option === "string") {
        return { label: option, value: option };
      }

      const optionRecord = asRecord(option);
      const value = getString(optionRecord?.value);
      if (!value) {
        return null;
      }

      return {
        label: getString(optionRecord?.label, value),
        value,
      };
    })
    .filter((option): option is ParsedSelectOption => Boolean(option));

  const defaultValue = getString(record?.defaultValue, options[0]?.value ?? "");

  return {
    title: getString(record?.title, "Extension Request"),
    message: getString(record?.message, getString(record?.label)),
    options,
    defaultValue,
  };
};

const parseConfirmConfig = (config: unknown): ParsedConfirmConfig => {
  const record = asRecord(config);

  return {
    title: getString(record?.title, "Confirmation"),
    message: getString(record?.message, getString(record?.label, "Please confirm this action.")),
    confirmLabel: getString(record?.confirmLabel, "Yes"),
    cancelLabel: getString(record?.cancelLabel, "No"),
  };
};

const parseInputConfig = (config: unknown): ParsedInputConfig => {
  const record = asRecord(config);

  return {
    title: getString(record?.title, "Input Required"),
    message: getString(record?.message, getString(record?.label)),
    placeholder: getString(record?.placeholder),
    defaultValue: getString(record?.defaultValue),
  };
};

export function ExtensionDialog() {
  const [request, setRequest] = useState<ExtensionUIRequest | null>(null);
  const [selectValue, setSelectValue] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => api.onExtensionUIRequest((nextRequest) => {
    const activeSessionPath = useSessionStore.getState().activeSessionPath;
    const isActiveSession = nextRequest.sessionPath === activeSessionPath;

    useSessionActivityStore.getState().setNeedsInput(nextRequest.sessionPath, isActiveSession);
    if (isActiveSession) {
      useTimelineStore.getState().setNeedsInput();
    }

    setRequest(nextRequest);
  }), []);

  const selectConfig = useMemo(() => (request?.type === "select" ? parseSelectConfig(request.config) : null), [request]);
  const confirmConfig = useMemo(() => (request?.type === "confirm" ? parseConfirmConfig(request.config) : null), [request]);
  const inputConfig = useMemo(() => (request?.type === "input" ? parseInputConfig(request.config) : null), [request]);

  useEffect(() => {
    if (selectConfig) {
      setSelectValue(selectConfig.defaultValue);
    }
  }, [selectConfig]);

  useEffect(() => {
    if (inputConfig) {
      setInputValue(inputConfig.defaultValue);
    }
  }, [inputConfig]);

  const clearNeedsInputState = (sessionPath: string) => {
    useSessionActivityStore.getState().clearNeedsInput(sessionPath);
    if (useSessionStore.getState().activeSessionPath === sessionPath) {
      const currentCompletion = useTimelineStore.getState().threadCompletion;
      if (currentCompletion?.state === "needs_input") {
        useTimelineStore.setState({ threadCompletion: null });
      }
    }
  };

  const respond = async (response: unknown) => {
    if (!request) {
      return;
    }

    setSubmitting(true);
    try {
      await api.respondToExtensionUI(request.requestId, response);
      clearNeedsInputState(request.sessionPath);
      setRequest(null);
      setSelectValue("");
      setInputValue("");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    useUiStore.getState().setExtensionDialogOpen(Boolean(request));
    return () => {
      useUiStore.getState().setExtensionDialogOpen(false);
    };
  }, [request]);

  useEffect(() => {
    if (!request) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || submitting) {
        return;
      }

      event.preventDefault();
      void api.respondToExtensionUI(request.requestId, request.type === "confirm" ? false : null).then(() => {
        clearNeedsInputState(request.sessionPath);
        setRequest(null);
      });
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [request, submitting]);

  if (!request) {
    return null;
  }

  const title = selectConfig?.title ?? confirmConfig?.title ?? inputConfig?.title ?? "Extension Request";
  const message = selectConfig?.message ?? confirmConfig?.message ?? inputConfig?.message ?? "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {message ? <p className="mt-1 text-sm text-muted-foreground">{message}</p> : null}
          </div>
          <button
            aria-label="Close extension dialog"
            className="rounded-md p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            disabled={submitting}
            onClick={() => {
              void respond(request.type === "confirm" ? false : null);
            }}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {request.type === "select" && selectConfig ? (
            <select
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              onChange={(event) => {
                setSelectValue(event.target.value);
              }}
              value={selectValue}
            >
              {selectConfig.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : null}

          {request.type === "input" && inputConfig ? (
            <input
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              onChange={(event) => {
                setInputValue(event.target.value);
              }}
              placeholder={inputConfig.placeholder}
              type="text"
              value={inputValue}
            />
          ) : null}

          <div className="flex justify-end gap-2">
            {request.type === "confirm" && confirmConfig ? (
              <>
                <button
                  className="rounded-md border border-border px-4 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting}
                  onClick={() => {
                    void respond(false);
                  }}
                  type="button"
                >
                  {confirmConfig.cancelLabel}
                </button>
                <button
                  className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting}
                  onClick={() => {
                    void respond(true);
                  }}
                  type="button"
                >
                  {confirmConfig.confirmLabel}
                </button>
              </>
            ) : (
              <>
                <button
                  className="rounded-md border border-border px-4 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting}
                  onClick={() => {
                    void respond(null);
                  }}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting || (request.type === "select" && !selectValue)}
                  onClick={() => {
                    void respond(request.type === "select" ? selectValue : inputValue);
                  }}
                  type="button"
                >
                  OK
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
