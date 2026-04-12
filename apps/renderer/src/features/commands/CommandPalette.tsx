import { Search, Sparkles, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCommandStore } from "../../stores/command-store";
import { useComposerStore } from "../../stores/composer-store";
import { useSessionStore } from "../../stores/session-store";
import { useUiStore } from "../../stores/ui-store";
import { buildCommandCatalog, filterCommandCatalog } from "./command-catalog";
import { isSessionAction } from "./command-types";

const getCommandBadge = (source: "extension" | "prompt" | "skill") => {
  switch (source) {
    case "extension":
      return { label: "Extension", className: "bg-purple-500/20 text-purple-400" };
    case "skill":
      return { label: "Skill", className: "bg-emerald-500/20 text-emerald-400" };
    case "prompt":
    default:
      return { label: "Workflow", className: "bg-blue-500/20 text-blue-400" };
  }
};

export function CommandPalette() {
  const open = useUiStore((s) => s.commandPaletteOpen);
  const commands = useCommandStore((s) => s.commands);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const catalog = useMemo(
    () => buildCommandCatalog(activeSessionPath ? commands : []),
    [activeSessionPath, commands],
  );
  const filteredCommands = useMemo(() => filterCommandCatalog(catalog, query), [catalog, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }

    inputRef.current?.focus();
    if (activeSessionPath) {
      void useCommandStore.getState().loadCommands(activeSessionPath);
    }
  }, [activeSessionPath, open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) {
    return null;
  }

  const close = () => {
    useUiStore.getState().setCommandPaletteOpen(false);
  };

  const handleSelect = async (index: number) => {
    const command = filteredCommands[index];
    if (!command) {
      return;
    }

    close();
    if (isSessionAction(command)) {
      await command.dispatch();
      return;
    }

    useComposerStore.getState().primeWorkflowCommand(command.name);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh]"
      onClick={close}
      role="presentation"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            ref={inputRef}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((current) => Math.min(current + 1, filteredCommands.length - 1));
                return;
              }

              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((current) => Math.max(current - 1, 0));
                return;
              }

              if (event.key === "Enter") {
                event.preventDefault();
                void handleSelect(activeIndex);
                return;
              }

              if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
            }}
            placeholder="Search commands…"
            value={query}
          />
          <span className="hidden rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground sm:inline-flex">
            ⌘/Ctrl K
          </span>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2">
          {filteredCommands.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">No commands found.</div>
          ) : (
            <ul className="space-y-1" role="listbox" aria-label="Command palette results">
              {filteredCommands.map((command, index) => {
                const active = index === activeIndex;

                if (isSessionAction(command)) {
                  const Icon = command.Icon;
                  return (
                    <li key={`${command.kind}-${command.name}`}>
                      <button
                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                          active ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-muted"
                        }`}
                        onClick={() => {
                          void handleSelect(index);
                        }}
                        onMouseEnter={() => {
                          setActiveIndex(index);
                        }}
                        type="button"
                      >
                        <span className="inline-flex size-8 items-center justify-center rounded-md border border-border/70 bg-background/70 text-amber-400">
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-primary">/{command.name}</div>
                          <div className="truncate text-muted-foreground">{command.description}</div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                          <Wrench className="size-3" />
                          Action
                        </span>
                      </button>
                    </li>
                  );
                }

                const badge = getCommandBadge(command.source);
                return (
                  <li key={`${command.kind}-${command.name}`}>
                    <button
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                        active ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-muted"
                      }`}
                      onClick={() => {
                        void handleSelect(index);
                      }}
                      onMouseEnter={() => {
                        setActiveIndex(index);
                      }}
                      type="button"
                    >
                      <span className="inline-flex size-8 items-center justify-center rounded-md border border-border/70 bg-background/70 text-blue-400">
                        <Sparkles className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-primary">/{command.name}</div>
                        <div className="truncate text-muted-foreground">{command.description}</div>
                      </div>
                      <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.className}`}>
                        {badge.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Workflows insert into the composer. Session actions run immediately.
        </div>
      </div>
    </div>
  );
}
