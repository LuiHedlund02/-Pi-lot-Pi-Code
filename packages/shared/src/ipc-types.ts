import type { ModelInfo, ModelRef, ProviderStatus } from "./model-types";
import type { PiCodeRemoteBridge } from "./remote-ipc-types";
import type { ElementInfo, PreviewStatus } from "./preview-types";
import type { AppSettings, ExtensionUIRequest, SerializedImage } from "./settings-types";
import type { HistoricalToolPayload, SessionMeta, SessionSnapshot, SessionStats, TimelineMessage, ToolDetails } from "./session-types";
import type { WorkspaceMeta } from "./workspace-types";

export const PI_CHANNEL_PREFIX = "pi:" as const;
export const PI_SESSION_EVENT_CHANNEL = "pi:session-event" as const;
export const PI_SESSION_LIST_CHANGED_CHANNEL = "pi:session-list-changed" as const;
export const PI_WORKSPACE_LIST_CHANGED_CHANNEL = "pi:workspace-list-changed" as const;
export const PI_EXTENSION_UI_REQUEST_CHANNEL = "pi:extension-ui-request" as const;
export const PI_UTILITY_STATUS_CHANNEL = "pi:utility-status" as const;
export const PI_PREVIEW_PRELOAD_PATH_CHANNEL = "pi:preview:preload-path" as const;
export const PI_PREVIEW_DETECT_SERVER_CHANNEL = "pi:preview:detect-server" as const;

export interface SlashCommandInfo {
  name: string;
  description?: string;
  source: "extension" | "prompt" | "skill";
}

export interface PiCodeBridge extends PiCodeRemoteBridge {
  listWorkspaces(): Promise<WorkspaceMeta[]>;
  addWorkspace(cwd: string, name?: string): Promise<WorkspaceMeta>;
  removeWorkspace(id: string): Promise<void>;
  renameWorkspace(id: string, name: string): Promise<WorkspaceMeta>;
  setWorkspaceTags(id: string, tags: string[]): Promise<WorkspaceMeta>;
  getWorkspace(id: string): Promise<WorkspaceMeta>;

  listSessions(workspaceId: string): Promise<SessionMeta[]>;
  createSession(opts: { workspaceId: string; model?: ModelRef; name?: string }): Promise<SessionMeta>;
  openSession(sessionPath: string): Promise<SessionSnapshot>;
  getHistoricalToolPayload(sessionPath: string, toolCallId: string): Promise<HistoricalToolPayload | null>;
  getSubagentResultDetails(sessionPath: string, toolCallId: string): Promise<ToolDetails | null>;
  deleteSession(params: { workspaceId: string; sessionPath: string }): Promise<void>;
  renameSession(sessionPath: string, name: string): Promise<void>;

  prompt(sessionPath: string, text: string, images?: SerializedImage[]): Promise<void>;
  runClaudeCode(sessionPath: string, task: string, displayText?: string): Promise<void>;
  abort(sessionPath: string): Promise<void>;
  steer(sessionPath: string, text: string): Promise<void>;
  followUp(sessionPath: string, text: string): Promise<void>;
  compact(sessionPath: string): Promise<void>;
  getCommands(sessionPath: string): Promise<SlashCommandInfo[]>;

  setModel(sessionPath: string, provider: string, modelId: string): Promise<void>;
  setThinkingLevel(sessionPath: string, level: string): Promise<void>;
  getAvailableModels(): Promise<ModelInfo[]>;
  getConfiguredProviders(): Promise<ProviderStatus[]>;

  setApiKey(provider: string, apiKey: string): Promise<void>;
  removeApiKey(provider: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;

  pickFolder(): Promise<string | null>;
  openExternal(url: string): Promise<boolean>;
  getAppVersion(): string;

  respondToExtensionUI(requestId: string, response: unknown): Promise<void>;

  // Preview
  getPreviewPreloadPath(): Promise<string>;
  detectDevServer(workspaceCwd: string): Promise<{ url: string } | null>;

  onSessionEvent(callback: (event: SessionEvent) => void): () => void;
  onSessionListChanged(callback: (workspaceId: string, sessions: SessionMeta[]) => void): () => void;
  onWorkspaceListChanged(callback: (workspaces: WorkspaceMeta[]) => void): () => void;
  onExtensionUIRequest(callback: (request: ExtensionUIRequest) => void): () => void;
  onUtilityStatus(callback: (status: "ready" | "crashed" | "restarting") => void): () => void;
}

export type UtilityRequest = {
  id: string;
  method: string;
  params: unknown[];
};

export type UtilityResponse =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

export type UtilityPush =
  | { type: "event"; event: SessionEvent }
  | { type: "session_list_changed"; workspaceId: string; sessions: SessionMeta[] }
  | { type: "workspace_list_changed"; workspaces: WorkspaceMeta[] }
  | { type: "extension_ui_request"; request: ExtensionUIRequest };

export type SessionEvent =
  | { type: "status"; sessionPath: string; status: "idle" | "running" | "error"; error?: string }
  | { type: "turn_start"; sessionPath: string }
  | { type: "turn_end"; sessionPath: string }
  | { type: "message_start"; sessionPath: string; messageId: string; role: "assistant" }
  | { type: "message_delta"; sessionPath: string; messageId: string; textDelta: string; thinkingDelta?: string }
  | { type: "message_end"; sessionPath: string; messageId: string; message: TimelineMessage }
  | { type: "tool_start"; sessionPath: string; toolCallId: string; toolName: string; args: unknown }
  | { type: "tool_update"; sessionPath: string; toolCallId: string; partialResult: unknown }
  | { type: "tool_end"; sessionPath: string; toolCallId: string; toolName: string; result: unknown; isError: boolean; details?: ToolDetails }
  | { type: "cost_update"; sessionPath: string; stats: SessionStats }
  | { type: "queue_update"; sessionPath: string; steering: string[]; followUp: string[] }
  | { type: "compaction_start"; sessionPath: string; reason: string }
  | { type: "compaction_end"; sessionPath: string; aborted: boolean }
  | { type: "error"; sessionPath: string; error: string };
