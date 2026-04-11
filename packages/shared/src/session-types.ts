import type { ModelRef } from "./model-types";

export interface SessionMeta {
  path: string;
  id: string;
  workspaceId: string;
  cwd: string;
  name?: string;
  created: string;
  modified: string;
  messageCount: number;
  firstMessage: string;
}

export interface SessionSnapshot {
  meta: SessionMeta;
  timeline: TimelineNode[];
  stats: SessionStats;
  model: ModelRef | null;
  thinkingLevel: string;
}

export type TimelineNode =
  | { type: "user"; id: string; text: string; images?: string[]; timestamp?: string }
  | { type: "assistant"; id: string; text: string; thinking?: string; timestamp?: string }
  | { type: "turn_start"; id: string }
  | { type: "turn_end"; id: string }
  | { type: "tool_call"; id: string; toolCallId: string; toolName: string; args: unknown; partialResult?: unknown }
  | {
      type: "tool_result";
      id: string;
      toolCallId: string;
      toolName: string;
      args?: unknown;
      result: unknown;
      isError: boolean;
      details?: ToolDetails;
    }
  | { type: "thinking"; id: string; text: string; timestamp?: string }
  | { type: "system"; id: string; text: string; timestamp?: string };

export interface TimelineMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  thinking?: string;
  images?: string[];
  timestamp?: string;
}

export interface SessionStats {
  tokens: { input: number; output: number; total: number };
  cost: number;
  contextUsage?: { used: number; total: number };
}

export interface ToolDetails {
  deferred?: boolean;
  diff?: string;
  firstChangedLine?: number;
  truncation?: { originalSize: number; truncatedSize: number };
  fullOutputPath?: string;
  [key: string]: unknown;
}

export interface HistoricalToolPayload {
  args?: unknown;
  result: unknown;
  details?: ToolDetails;
}
