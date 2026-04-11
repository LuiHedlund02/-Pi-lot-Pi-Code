import type { SlashCommandInfo } from "@picode/shared";
import type { SessionAction } from "./session-actions";

/**
 * Discriminated union of everything the slash dropdown can render. The two
 * variants are deliberately structurally similar (both have `name` and
 * `description` at the top level) so list rendering can stay simple and
 * branch only when it needs the type-specific data (badge label, dispatch).
 */
export type CommandItem =
  | (SlashCommandInfo & { kind: "workflow" })
  | SessionAction;

/** Wrap an RPC command into a workflow CommandItem. */
export function asWorkflow(cmd: SlashCommandInfo): CommandItem {
  return { ...cmd, kind: "workflow" };
}

/** Type guard for narrowing in handlers. */
export function isSessionAction(cmd: CommandItem): cmd is SessionAction {
  return cmd.kind === "session-action";
}
