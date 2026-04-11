import type { ModelRef } from "./model-types";

export type PreviewUrlSource = "manual" | "detected";

export interface AppSettings {
  defaultModel?: ModelRef;
  defaultThinkingLevel?: string;
  lastWorkspaceId?: string;
  lastSessionPath?: string;
  autoCompaction?: boolean;
  openAIFastMode?: boolean;
  inAppCompletionNotifications?: boolean;
  notifyOnActiveThreadCompletion?: boolean;
  sidebarWidth?: number;
  previewUrl?: string;
  previewOpen?: boolean;
  previewAutoDetect?: boolean;
  previewUrlSource?: PreviewUrlSource;
  previewUrlWorkspaceId?: string;
}

export interface ExtensionUIRequest {
  requestId: string;
  sessionPath: string;
  type: "select" | "confirm" | "input";
  config: unknown;
}

export interface SerializedImage {
  data: string;
  mimeType: string;
}
