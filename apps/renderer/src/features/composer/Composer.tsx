import type { Annotation } from "@picode/shared";
import { ClipboardList, Paperclip, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { api } from "../../api";
import { useKeyboardShortcuts } from "../../hooks/use-keyboard-shortcuts";
import { useCommandStore } from "../../stores/command-store";
import { usePreviewStore } from "../../stores/preview-store";
import { useSessionStore } from "../../stores/session-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useToastStore } from "../../stores/toast-store";
import { asWorkflow, isSessionAction, type CommandItem } from "../commands/command-types";
import { SESSION_ACTIONS } from "../commands/session-actions";
import { AnnotationChip } from "../preview/AnnotationChip";
import { CommandList } from "./CommandList";
import { ModelPicker } from "./ModelPicker";
import { OpenAIFastModeToggle } from "./OpenAIFastModeToggle";
import { PromptInput } from "./PromptInput";
import { SendButton } from "./SendButton";
import { ThinkingPicker } from "./ThinkingPicker";

function formatAnnotationsContext(annotations: Annotation[]): string {
  if (annotations.length === 0) return "";

  const lines = annotations.map((ann, i) => {
    const parts = [
      `[UI ANNOTATION #${i + 1}]`,
      `Element: <${ann.element.tagName}> ${ann.element.selector}`,
      `Breadcrumb: ${ann.element.breadcrumb}`,
      `Classes: ${ann.element.classList.join(" ") || "(none)"}`,
      `Computed Styles: ${Object.entries(ann.element.computedStyles).map(([k, v]) => `${k}: ${v}`).join("; ")}`,
      ann.comment ? `Comment: ${ann.comment}` : "Comment: (no comment)",
      ann.isStale ? "⚠️ Note: This element may have changed since annotation was placed." : "",
    ].filter(Boolean);
    return parts.join("\n  ");
  });

  return "\n\n---\n[UI ANNOTATIONS - The user has pinpointed specific elements in their website preview]\n\n" + lines.join("\n\n") + "\n---\n";
}

const getErrorMessage = (error: unknown) => (error instanceof Error ? error.message : "Request failed.");

const CLAUDE_COMMAND: CommandItem = {
  kind: "workflow",
  name: "claude",
  description: "Delegate the next prompt to Claude Code as a subagent",
  source: "prompt",
};

export function Composer() {
  const [prompt, setPrompt] = useState("");
  const [planMode, setPlanMode] = useState(false);
  const [commandListDismissedAt, setCommandListDismissedAt] = useState<string | null>(null);
  const [attachedImages, setAttachedImages] = useState<Array<{ data: string; mimeType: string; preview: string }>>([]);
  const commands = useCommandStore((s) => s.commands);
  const [commandIndex, setCommandIndex] = useState(0);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);
  const annotations = usePreviewStore((s) => s.annotations);
  const removeAnnotation = usePreviewStore((s) => s.removeAnnotation);
  const clearAnnotations = usePreviewStore((s) => s.clearAnnotations);
  const status = useTimelineStore((s) => s.status);
  const streamingMessageId = useTimelineStore((s) => s.streamingMessageId);
  // Treat an active streaming message as "running" even if a stale idle
  // event briefly cleared the status. This guarantees the Stop button stays
  // available whenever the agent is actually doing something.
  const running = status === "running" || streamingMessageId !== null;
  const hasDraftContent = Boolean(prompt.trim() || annotations.length > 0 || attachedImages.length > 0);
  const canSend = Boolean(activeSessionPath && hasDraftContent && !running);
  const showCommands = Boolean(
    activeSessionPath
    && prompt.startsWith("/")
    && !prompt.includes(" ")
    && commandListDismissedAt !== prompt,
  );
  const commandFilter = showCommands ? prompt.slice(1) : "";

  const filteredCommands: CommandItem[] = useMemo(() => {
    const merged: CommandItem[] = [
      CLAUDE_COMMAND,
      ...SESSION_ACTIONS,
      ...commands.map(asWorkflow),
    ];
    if (!commandFilter) {
      return merged;
    }

    const q = commandFilter.toLowerCase();
    return merged.filter((c) =>
      c.name.toLowerCase().includes(q)
      || c.description?.toLowerCase().includes(q),
    );
  }, [commands, commandFilter]);

  useEffect(() => {
    setCommandIndex(0);
  }, [commandFilter]);

  useEffect(() => {
    if (activeSessionPath) {
      void useCommandStore.getState().loadCommands(activeSessionPath);
    } else {
      useCommandStore.getState().clear();
    }
  }, [activeSessionPath]);

  const handleCommandSelect = useCallback((cmd: CommandItem) => {
    if (isSessionAction(cmd)) {
      void cmd.dispatch();
      setCommandIndex(-1);
      setPrompt("");
      return;
    }

    setPrompt(`/${cmd.name} `);
    setCommandIndex(-1);
  }, []);

  const handleImageFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.split(",")[1] ?? "";
      setAttachedImages((prev) => [...prev, {
        data: base64,
        mimeType: file.type,
        preview: dataUrl,
      }]);
    };
    reader.readAsDataURL(file);
  }, []);

  const handleSend = useCallback(async () => {
    const text = prompt.trim();
    const sp = useSessionStore.getState().activeSessionPath;
    const currentAnnotations = usePreviewStore.getState().annotations;
    const tStore = useTimelineStore.getState();
    // Block sending if either status is running OR a stream is in flight
    // (handles the race where idle event arrives before message_end).
    if (
      !sp
      || (!text && currentAnnotations.length === 0 && attachedImages.length === 0)
      || tStore.status === "running"
      || tStore.streamingMessageId !== null
    ) return;

    const isClaudeCommand = text === "/claude" || text.startsWith("/claude ");
    const claudeTask = isClaudeCommand ? text.slice("/claude".length).trim() : "";
    if (isClaudeCommand && !claudeTask) {
      useToastStore.getState().addToast("Add a task after /claude", "error", 3000);
      return;
    }

    if (isClaudeCommand && attachedImages.length > 0) {
      useToastStore.getState().addToast("Claude Code delegation does not support image attachments yet", "error", 3500);
      return;
    }

    const annotationContext = formatAnnotationsContext(usePreviewStore.getState().annotations);
    const basePrompt = `${isClaudeCommand ? claudeTask : text}${annotationContext}`;
    const finalPrompt = planMode
      ? `[PLAN MODE] Create a detailed plan for the following request. Do NOT execute any changes — only describe what you would do, which files you'd modify, and why. Present the plan in a clear numbered list.\n\n${basePrompt}`
      : basePrompt;
    const images = attachedImages.length > 0
      ? attachedImages.map((img) => ({ data: img.data, mimeType: img.mimeType }))
      : undefined;

    setPrompt("");
    const annotationSummary = currentAnnotations.length > 0
      ? `\n\n📌 ${currentAnnotations.length} UI annotation${currentAnnotations.length > 1 ? "s" : ""} attached`
      : "";
    useTimelineStore.getState().appendUserMessage(text + annotationSummary, attachedImages.map((img) => img.preview));

    try {
      if (isClaudeCommand) {
        await api.runClaudeCode(sp, finalPrompt, text);
      } else {
        await api.prompt(sp, finalPrompt, images);
      }
      setAttachedImages([]);
      clearAnnotations();
    } catch (error) {
      setPrompt(text);
      useTimelineStore.getState().handleEvent({
        type: "error",
        sessionPath: sp,
        error: getErrorMessage(error),
      });
    }
  }, [attachedImages, clearAnnotations, planMode, prompt]);

  const handleAbort = useCallback(async () => {
    const sp = useSessionStore.getState().activeSessionPath;
    if (!sp) return;

    try {
      await api.abort(sp);
      useToastStore.getState().addToast("Agent stopped", "info", 2000);
    } catch (error) {
      useTimelineStore.getState().handleEvent({
        type: "error",
        sessionPath: sp,
        error: getErrorMessage(error),
      });
    }
  }, []);

  const handlePromptKeyDown = useCallback((e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (showCommands && filteredCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCommandIndex((i) => Math.min(i + 1, filteredCommands.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCommandIndex((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === "Enter" && filteredCommands[commandIndex]) {
        e.preventDefault();
        handleCommandSelect(filteredCommands[commandIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCommandListDismissedAt(prompt);
        return;
      }
    }
  }, [showCommands, filteredCommands, commandIndex, handleCommandSelect, prompt]);

  useKeyboardShortcuts({
    onSend: () => { void handleSend(); },
    onAbort: () => { void handleAbort(); },
  });

  return (
    <form
      aria-label="Message composer"
      className="border-t border-border/30 bg-background/80 px-4 pt-2.5 pb-3 backdrop-blur-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (running) {
          void handleAbort();
          return;
        }
        void handleSend();
      }}
    >
      <div className="mx-auto max-w-3xl">
        <div
          className="relative flex flex-col gap-3 rounded-lg border border-border/30 bg-card/50 p-3 ring-1 ring-border/5"
          onDragOver={(event) => {
            event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            const files = event.dataTransfer?.files;
            if (!files) return;
            for (const file of Array.from(files)) {
              if (file.type.startsWith("image/")) {
                handleImageFile(file);
              }
            }
          }}
          onPaste={(event) => {
            const items = event.clipboardData?.items;
            if (!items) return;

            let foundImage = false;
            for (const item of Array.from(items)) {
              if (!item.type.startsWith("image/")) {
                continue;
              }

              if (!foundImage) {
                event.preventDefault();
                foundImage = true;
              }

              const file = item.getAsFile();
              if (file) {
                handleImageFile(file);
              }
            }
          }}
        >
          {showCommands && (
            <CommandList
              filter={commandFilter}
              commands={filteredCommands}
              activeIndex={commandIndex}
              onSelect={handleCommandSelect}
              listboxId="command-listbox"
            />
          )}
          {attachedImages.length > 0 && (
            <div className="flex flex-wrap gap-2 px-1 pb-2">
              {attachedImages.map((img, index) => (
                <div key={`${img.preview}-${index}`} className="group relative">
                  <img src={img.preview} alt="" className="size-16 rounded-md border border-border object-cover" />
                  <button
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-destructive p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={() => {
                      setAttachedImages((prev) => prev.filter((_, imageIndex) => imageIndex !== index));
                    }}
                    type="button"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {annotations.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-1 pb-1" role="list" aria-label="UI annotations">
              {annotations.map((ann, index) => (
                <AnnotationChip
                  key={ann.id}
                  annotation={ann}
                  index={index}
                  onRemove={removeAnnotation}
                  onClick={() => {
                    // Could scroll preview to element in future
                  }}
                />
              ))}
            </div>
          )}
          <PromptInput
            disabled={!activeSessionPath}
            onChange={setPrompt}
            onKeyDown={handlePromptKeyDown}
            onSend={() => { void handleSend(); }}
            textareaProps={{
              role: "combobox",
              "aria-autocomplete": "list",
              "aria-expanded": showCommands,
              "aria-controls": showCommands ? "command-listbox" : undefined,
              "aria-activedescendant":
                showCommands && filteredCommands[commandIndex]
                  ? `cmd-${filteredCommands[commandIndex].name}`
                  : undefined,
            }}
            value={prompt}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <ModelPicker />
              <OpenAIFastModeToggle />
              <button
                className="flex items-center gap-1 rounded-md border border-border px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = "image/*";
                  input.multiple = true;
                  input.onchange = () => {
                    if (!input.files) {
                      return;
                    }

                    for (const file of Array.from(input.files)) {
                      handleImageFile(file);
                    }
                  };
                  input.click();
                }}
                title="Attach image"
                type="button"
              >
                <Paperclip className="size-4" />
              </button>
              <ThinkingPicker />
              <button
                className={`flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                  planMode
                    ? "border-purple-500/50 bg-purple-500/10 text-purple-400"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
                onClick={() => {
                  setPlanMode((current) => !current);
                }}
                title={planMode
                  ? "Plan mode: Agent will propose changes without executing"
                  : "Chat mode: Agent will execute changes directly"}
                type="button"
              >
                <ClipboardList className="size-3.5" />
                {planMode ? "Plan" : "Chat"}
              </button>
              <span className="ml-1 text-[11px] text-muted-foreground/50">⌘/Ctrl + Enter</span>
            </div>
            <SendButton
              disabled={running ? !activeSessionPath : !canSend}
              onClick={() => {
                if (running) { void handleAbort(); return; }
                void handleSend();
              }}
              running={running}
            />
          </div>
        </div>
      </div>
    </form>
  );
}
