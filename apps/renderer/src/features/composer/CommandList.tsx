import { Puzzle, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import type { CommandItem } from "../commands/command-types";
import { isSessionAction } from "../commands/command-types";

interface CommandListProps {
  filter: string;
  commands: CommandItem[];
  activeIndex: number;
  onSelect: (command: CommandItem) => void;
  listboxId: string;
}

const SOURCE_LABELS: Record<string, { label: string; className: string; Icon: LucideIcon }> = {
  extension: { label: "Extension", className: "bg-purple-500/20 text-purple-400", Icon: Puzzle },
  prompt: { label: "Workflow", className: "bg-blue-500/20 text-blue-400", Icon: Workflow },
  skill: { label: "Skill", className: "bg-emerald-500/20 text-emerald-400", Icon: Sparkles },
};

export function CommandList({ filter, commands, activeIndex, onSelect, listboxId }: CommandListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  const filtered = useMemo(() => {
    const normalizedFilter = filter.toLowerCase();
    return commands.filter((c) =>
      c.name.toLowerCase().includes(normalizedFilter)
      || c.description?.toLowerCase().includes(normalizedFilter),
    );
  }, [commands, filter]);

  useEffect(() => {
    if (activeIndex < 0 || !listRef.current) return;
    // Use a positional lookup rather than `querySelector('#cmd-' + name)` —
    // skill names are prefixed by Pi as `skill:<name>` and the colon makes
    // the ID selector parse as a CSS pseudo-class (`:brave-search`), which
    // throws a SyntaxError. Section headers are `role="presentation"` so
    // `[role="option"]` returns exactly the selectable items in the same
    // order as `filtered`, and activeIndex indexes into both 1:1.
    const options = listRef.current.querySelectorAll<HTMLElement>('[role="option"]');
    const item = options[activeIndex];
    item?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, filtered]);

  if (filtered.length === 0) {
    return null;
  }

  return (
    <ul
      ref={listRef}
      id={listboxId}
      role="listbox"
      aria-label="Available commands"
      className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-[240px] overflow-y-auto rounded-lg border border-border bg-popover shadow-xl"
    >
      {(() => {
        let lastKind: CommandItem["kind"] | null = null;

        return filtered.flatMap((cmd, i) => {
          const badge = isSessionAction(cmd)
            ? { label: "Action", className: "bg-amber-500/20 text-amber-400", Icon: cmd.Icon }
            : (SOURCE_LABELS[cmd.source] ?? { label: cmd.source, className: "bg-muted text-muted-foreground", Icon: Workflow });
          const isActive = i === activeIndex;
          // Section label: Workflows + Skills both have kind=="workflow" so they
          // share one section. The old "Workflows" label stopped being accurate
          // once skills were added — "Commands" covers both without misleading.
          const sectionLabel = cmd.kind === "session-action" ? "Session actions" : "Commands";
          const nodes = [];

          if (cmd.kind !== lastKind) {
            nodes.push(
              <li
                key={`section-${cmd.kind}`}
                role="presentation"
                className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {sectionLabel}
              </li>,
            );
            lastKind = cmd.kind;
          }

          nodes.push(
            <li
              key={cmd.name}
              id={`cmd-${cmd.name}`}
              role="option"
              aria-selected={isActive}
              className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm transition-colors ${
                isActive ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-muted"
              }`}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(cmd);
              }}
            >
              <span className="shrink-0 font-mono font-medium text-primary">/{cmd.name}</span>
              {cmd.description ? (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{cmd.description}</span>
              ) : null}
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.className}`}>
                <badge.Icon size={11} aria-hidden="true" />
                {badge.label}
              </span>
            </li>,
          );

          return nodes;
        });
      })()}
    </ul>
  );
}
