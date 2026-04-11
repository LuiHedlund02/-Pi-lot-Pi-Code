import { contextBridge, ipcRenderer } from "electron";
import type {
  ExtensionUIRequest,
  PendingTrustRequest,
  PiCodeBridge,
  RemoteServerStatus,
  SessionEvent,
  SessionMeta,
  TrustedDevice,
  WorkspaceMeta,
} from "@picode/shared";
import {
  PI_CHANNEL_PREFIX,
  PI_EXTENSION_UI_REQUEST_CHANNEL,
  PI_REMOTE_DEVICES_CHANNEL,
  PI_REMOTE_PENDING_TRUST_CHANNEL,
  PI_REMOTE_STATUS_CHANNEL,
  PI_SESSION_EVENT_CHANNEL,
  PI_SESSION_LIST_CHANGED_CHANNEL,
  PI_UTILITY_STATUS_CHANNEL,
  PI_WORKSPACE_LIST_CHANGED_CHANNEL,
} from "@picode/shared";

const invoke = <T>(method: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(`${PI_CHANNEL_PREFIX}${method}`, ...args);

const bridge: PiCodeBridge = {
  // Workspaces
  listWorkspaces: () => invoke("listWorkspaces"),
  addWorkspace: (cwd, name) => invoke("addWorkspace", cwd, name),
  removeWorkspace: (id) => invoke("removeWorkspace", id),
  renameWorkspace: (id, name) => invoke("renameWorkspace", id, name),
  setWorkspaceTags: (id, tags) => invoke("setWorkspaceTags", id, tags),
  getWorkspace: (id) => invoke("getWorkspace", id),

  // Sessions
  listSessions: (workspaceId) => invoke("listSessions", workspaceId),
  createSession: (opts) => invoke("createSession", opts),
  openSession: (path) => invoke("openSession", path),
  getHistoricalToolPayload: (sessionPath, toolCallId) => invoke("getHistoricalToolPayload", sessionPath, toolCallId),
  getSubagentResultDetails: (sessionPath, toolCallId) => invoke("getSubagentResultDetails", sessionPath, toolCallId),
  deleteSession: (params) => invoke("deleteSession", params),
  renameSession: (path, name) => invoke("renameSession", path, name),

  // Agent
  prompt: (path, text, images) => invoke("prompt", path, text, images),
  runClaudeCode: (path, task, displayText) => invoke("runClaudeCode", path, task, displayText),
  getCommands: (sessionPath) => invoke("getCommands", sessionPath),
  abort: (path) => invoke("abort", path),
  steer: (path, text) => invoke("steer", path, text),
  followUp: (path, text) => invoke("followUp", path, text),
  compact: (path) => invoke("compact", path),

  // Models
  setModel: (path, provider, modelId) => invoke("setModel", path, provider, modelId),
  setThinkingLevel: (path, level) => invoke("setThinkingLevel", path, level),
  getAvailableModels: () => invoke("getAvailableModels"),
  getConfiguredProviders: () => invoke("getConfiguredProviders"),

  // Settings / Auth
  setApiKey: (provider, key) => invoke("setApiKey", provider, key),
  removeApiKey: (provider) => invoke("removeApiKey", provider),
  getSettings: () => invoke("getSettings"),
  updateSettings: (patch) => invoke("updateSettings", patch),

  // Desktop native
  pickFolder: () => invoke("pickFolder"),
  openExternal: (url) => invoke("openExternal", url),
  getAppVersion: () => ipcRenderer.sendSync(`${PI_CHANNEL_PREFIX}getAppVersion`),

  // Extension UI
  respondToExtensionUI: (id, response) => invoke("respondToExtensionUI", id, response),

  // Preview
  getPreviewPreloadPath: () => invoke("preview:preload-path"),
  detectDevServer: (workspaceCwd: string) => invoke("preview:detect-server", workspaceCwd),

  // Remote
  remoteGetStatus: () => ipcRenderer.invoke("pi:remote:getStatus"),
  remoteSetEnabled: (enabled) => ipcRenderer.invoke("pi:remote:setEnabled", enabled),
  remoteListDevices: () => ipcRenderer.invoke("pi:remote:listDevices"),
  remoteTrustDevice: (input) => ipcRenderer.invoke("pi:remote:trustDevice", input),
  remoteRevokeDevice: (hostname) => ipcRenderer.invoke("pi:remote:revokeDevice", hostname),
  remoteListPendingTrust: () => ipcRenderer.invoke("pi:remote:listPendingTrust"),
  remoteDismissPendingTrust: (hostname) => ipcRenderer.invoke("pi:remote:dismissPendingTrust", hostname),
  remoteGetNtfyConfig: () => ipcRenderer.invoke("pi:remote:getNtfyConfig"),
  remoteSetNtfyConfig: (config) => ipcRenderer.invoke("pi:remote:setNtfyConfig", config),
  remoteTestNtfy: () => ipcRenderer.invoke("pi:remote:testNtfy"),

  // Event subscriptions
  onSessionEvent: (cb: (event: SessionEvent) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, event: SessionEvent) => cb(event);
    ipcRenderer.on(PI_SESSION_EVENT_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_SESSION_EVENT_CHANNEL, handler); };
  },
  onSessionListChanged: (cb: (workspaceId: string, sessions: SessionMeta[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, workspaceId: string, sessions: SessionMeta[]) => cb(workspaceId, sessions);
    ipcRenderer.on(PI_SESSION_LIST_CHANGED_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_SESSION_LIST_CHANGED_CHANNEL, handler); };
  },
  onWorkspaceListChanged: (cb: (workspaces: WorkspaceMeta[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, workspaces: WorkspaceMeta[]) => cb(workspaces);
    ipcRenderer.on(PI_WORKSPACE_LIST_CHANGED_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_WORKSPACE_LIST_CHANGED_CHANNEL, handler); };
  },
  onExtensionUIRequest: (cb: (req: ExtensionUIRequest) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, req: ExtensionUIRequest) => cb(req);
    ipcRenderer.on(PI_EXTENSION_UI_REQUEST_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_EXTENSION_UI_REQUEST_CHANNEL, handler); };
  },
  onUtilityStatus: (cb: (status: "ready" | "crashed" | "restarting") => void) => {
    const handler = (_e: Electron.IpcRendererEvent, status: "ready" | "crashed" | "restarting") => cb(status);
    ipcRenderer.on(PI_UTILITY_STATUS_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_UTILITY_STATUS_CHANNEL, handler); };
  },
  onRemoteStatusChanged: (cb: (status: RemoteServerStatus) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, status: RemoteServerStatus) => cb(status);
    ipcRenderer.on(PI_REMOTE_STATUS_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_REMOTE_STATUS_CHANNEL, handler); };
  },
  onRemoteDevicesChanged: (cb: (devices: TrustedDevice[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, devices: TrustedDevice[]) => cb(devices);
    ipcRenderer.on(PI_REMOTE_DEVICES_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_REMOTE_DEVICES_CHANNEL, handler); };
  },
  onRemotePendingTrust: (cb: (pending: PendingTrustRequest[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, pending: PendingTrustRequest[]) => cb(pending);
    ipcRenderer.on(PI_REMOTE_PENDING_TRUST_CHANNEL, handler);
    return () => { ipcRenderer.removeListener(PI_REMOTE_PENDING_TRUST_CHANNEL, handler); };
  },
};

contextBridge.exposeInMainWorld("piCode", bridge);
