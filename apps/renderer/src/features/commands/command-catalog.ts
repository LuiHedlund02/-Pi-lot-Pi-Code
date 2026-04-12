import type { SlashCommandInfo } from "@picode/shared";
import { asWorkflow, type CommandItem } from "./command-types";
import { SESSION_ACTIONS } from "./session-actions";

export const CLAUDE_COMMAND: CommandItem = {
  kind: "workflow",
  name: "claude",
  description: "Delegate the next prompt to Claude Code as a subagent",
  source: "prompt",
};

export function buildCommandCatalog(commands: SlashCommandInfo[]): CommandItem[] {
  return [
    CLAUDE_COMMAND,
    ...SESSION_ACTIONS,
    ...commands.map(asWorkflow),
  ];
}

export function filterCommandCatalog(commands: CommandItem[], query: string): CommandItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return commands;
  }

  return commands.filter((command) =>
    command.name.toLowerCase().includes(normalizedQuery)
    || command.description?.toLowerCase().includes(normalizedQuery),
  );
}
