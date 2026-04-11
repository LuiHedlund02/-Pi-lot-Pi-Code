export * from "./version";
export * from "./envelope";

// Re-export the wire-relevant domain types from @picode/shared so consumers
// (especially the future Expo app, which must NOT import the full shared
// package) have a single, RN-safe import surface.
export type {
  SessionEvent,
  SessionMeta,
  SessionSnapshot,
  SessionStats,
  TimelineMessage,
  TimelineNode,
  ToolDetails,
} from "@picode/shared";
export type { ExtensionUIRequest } from "@picode/shared";
