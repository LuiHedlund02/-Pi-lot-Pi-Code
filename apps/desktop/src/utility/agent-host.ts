import path from "node:path";
import type {
  AppSettings,
  ExtensionUIRequest,
  HistoricalToolPayload,
  ModelRef,
  SessionEvent,
  SessionMeta,
  SessionSnapshot,
  TimelineNode,
  ToolDetails,
  WorkspaceMeta,
} from "@picode/shared";
import { normalizeEvent } from "./event-normalizer";
import { ClaudeCodeHost } from "./claude-code-host";
import { PiRpcClient } from "./pi-rpc";
import { SessionStore } from "./session-store";
import { SettingsBridge } from "./settings-bridge";
import { WorkspaceStore } from "./workspace-store";

type AgentHostCallbacks = {
  onEvent: (event: SessionEvent) => void;
  onSessionListChanged: (workspaceId: string, sessions: SessionMeta[]) => void;
  onWorkspaceListChanged: (workspaces: WorkspaceMeta[]) => void;
  onExtensionUIRequest: (request: ExtensionUIRequest) => void;
};

const HISTORICAL_RESULT_SUMMARY_MAX_CHARS = 2400;
const HISTORICAL_RESULT_SUMMARY_MAX_LINES = 40;
const HISTORICAL_DIFF_SUMMARY_MAX_CHARS = 4000;
const HISTORICAL_DIFF_SUMMARY_MAX_LINES = 80;
const HISTORICAL_WRITE_ARGS_SUMMARY_MAX_CHARS = 4000;
const HISTORICAL_WRITE_ARGS_SUMMARY_MAX_LINES = 60;

function generateId(): string {
  return `id_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null) {
    return value;
  }

  try {
    return structuredClone(value);
  } catch {
    try {
      return JSON.parse(JSON.stringify(value)) as T;
    } catch {
      return value;
    }
  }
}

function buildTextPreview(text: string, maxLines: number, maxChars: number): string {
  if (!text) {
    return "";
  }

  let endIndex = text.length;
  let lineCount = 1;

  for (let index = 0; index < text.length; index += 1) {
    if (index >= maxChars) {
      endIndex = index;
      break;
    }

    if (text.charCodeAt(index) === 10) {
      if (lineCount >= maxLines) {
        endIndex = index;
        break;
      }
      lineCount += 1;
    }
  }

  const preview = text.slice(0, endIndex).trimEnd();
  return endIndex < text.length ? `${preview}\n…` : preview;
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (value == null) {
    return "";
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function extractMessageTextParts(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => extractMessageTextParts(item));
  }

  const record = asRecord(value);
  if (!record) {
    return [];
  }

  if (record.type === "text" && typeof record.text === "string") {
    return [record.text];
  }

  const parts: string[] = [];
  if (typeof record.text === "string") {
    parts.push(record.text);
  }

  if (typeof record.content === "string") {
    parts.push(record.content);
  } else if (Array.isArray(record.content)) {
    parts.push(...record.content.flatMap((item) => extractMessageTextParts(item)));
  }

  if (record.type === "text" && typeof record.value === "string") {
    parts.push(record.value);
  }

  return parts;
}

function extractToolishTextParts(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => extractToolishTextParts(item));
  }

  const record = asRecord(value);
  if (!record) {
    return [];
  }

  if (record.type === "text" && typeof record.text === "string") {
    return [record.text];
  }

  const parts: string[] = [];
  for (const key of ["text", "content", "output", "stdout", "stderr", "message", "result"] as const) {
    const part = record[key];
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }

    if (Array.isArray(part)) {
      parts.push(...part.flatMap((item) => extractToolishTextParts(item)));
    }
  }

  return parts;
}

function extractToolPayloadText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  const text = extractToolishTextParts(value).join("\n").trim();
  return text || stringifyValue(value);
}

function pickToolDetails(
  value: Record<string, unknown>,
  includeResults = false,
): ToolDetails | undefined {
  const detailKeys = [
    "deferred",
    "diff",
    "firstChangedLine",
    "fullOutputPath",
    "messagesDeferred",
    ...(includeResults ? (["results"] as const) : []),
    "truncation",
  ] as const;

  const picked = Object.fromEntries(
    detailKeys
      .filter((key) => key in value)
      .map((key) => [key, cloneValue(value[key])]),
  );

  return Object.keys(picked).length > 0 ? picked as ToolDetails : undefined;
}

function extractHistoricalToolDetails(
  result: unknown,
  topLevelDetails: unknown,
  allowResultFallback = false,
  includeResultsFallback = false,
): ToolDetails | undefined {
  const directDetails = asRecord(topLevelDetails);
  if (directDetails && Object.keys(directDetails).length > 0) {
    return directDetails as ToolDetails;
  }

  const resultRecord = asRecord(result);
  const nestedDetails = asRecord(resultRecord?.details);
  if (nestedDetails && Object.keys(nestedDetails).length > 0) {
    return nestedDetails as ToolDetails;
  }

  return allowResultFallback && resultRecord
    ? pickToolDetails(resultRecord, includeResultsFallback)
    : undefined;
}

function createHistoricalSubagentSummary(details: ToolDetails | undefined): ToolDetails | undefined {
  const detailsRecord = asRecord(details);
  if (!detailsRecord || !Array.isArray(detailsRecord.results)) {
    return details ? cloneValue(details) : undefined;
  }

  let trimmedAnyMessages = false;
  const summarizedResults = detailsRecord.results.map((item) => {
    const resultRecord = asRecord(item);
    if (!resultRecord || !Array.isArray(resultRecord.messages)) {
      return item;
    }

    trimmedAnyMessages = trimmedAnyMessages || resultRecord.messages.length > 0;
    const { messages: _messages, ...rest } = resultRecord;
    return {
      ...rest,
      messagesDeferred: resultRecord.messages.length > 0,
    };
  });

  if (!trimmedAnyMessages) {
    return cloneValue(details);
  }

  return {
    ...cloneValue(detailsRecord as ToolDetails),
    results: summarizedResults,
    messagesDeferred: true,
    deferred: true,
  } as ToolDetails;
}

function summarizeHistoricalToolArgs(toolName: string, args: unknown): { args: unknown; deferred: boolean } {
  if (toolName.toLowerCase() !== "write") {
    return {
      args: cloneValue(args),
      deferred: false,
    };
  }

  const record = asRecord(args);
  if (!record || typeof record.content !== "string") {
    return {
      args: cloneValue(args),
      deferred: false,
    };
  }

  const summarizedContent = buildTextPreview(
    record.content,
    HISTORICAL_WRITE_ARGS_SUMMARY_MAX_LINES,
    HISTORICAL_WRITE_ARGS_SUMMARY_MAX_CHARS,
  );
  if (summarizedContent === record.content) {
    return {
      args: cloneValue(args),
      deferred: false,
    };
  }

  return {
    args: {
      ...cloneValue(record),
      content: summarizedContent,
    },
    deferred: true,
  };
}

function summarizeHistoricalToolPayload(toolName: string, payload: HistoricalToolPayload): HistoricalToolPayload {
  let deferred = false;
  let result = cloneValue(payload.result);
  let details = payload.details ? cloneValue(payload.details) : undefined;

  const summarizedArgs = summarizeHistoricalToolArgs(toolName, payload.args);
  if (summarizedArgs.deferred) {
    deferred = true;
  }

  const resultText = extractToolPayloadText(payload.result);
  const summarizedResult = buildTextPreview(
    resultText,
    HISTORICAL_RESULT_SUMMARY_MAX_LINES,
    HISTORICAL_RESULT_SUMMARY_MAX_CHARS,
  );
  if (summarizedResult && summarizedResult !== resultText) {
    const resultRecord = asRecord(payload.result);
    if (toolName.toLowerCase() === "bash" && resultRecord) {
      const summarizedBashResult: Record<string, unknown> = {};
      for (const key of ["stdout", "stderr", "text", "output", "message", "result"] as const) {
        if (typeof resultRecord[key] === "string" && resultRecord[key].length > 0) {
          summarizedBashResult[key] = buildTextPreview(
            resultRecord[key],
            HISTORICAL_RESULT_SUMMARY_MAX_LINES,
            HISTORICAL_RESULT_SUMMARY_MAX_CHARS,
          );
        }
      }
      for (const key of ["exitCode", "code", "status", "success"] as const) {
        if (key in resultRecord) {
          summarizedBashResult[key] = cloneValue(resultRecord[key]);
        }
      }
      result = Object.keys(summarizedBashResult).length > 0 ? summarizedBashResult : summarizedResult;
    } else {
      result = summarizedResult;
    }
    deferred = true;
  }

  if (typeof details?.diff === "string") {
    const summarizedDiff = buildTextPreview(
      details.diff,
      HISTORICAL_DIFF_SUMMARY_MAX_LINES,
      HISTORICAL_DIFF_SUMMARY_MAX_CHARS,
    );
    if (summarizedDiff !== details.diff) {
      details = {
        ...details,
        diff: summarizedDiff,
      };
      deferred = true;
    }
  }

  if (toolName.toLowerCase() === "subagent") {
    const summarizedDetails = createHistoricalSubagentSummary(details);
    if (summarizedDetails?.deferred) {
      deferred = true;
    }
    details = summarizedDetails;
  }

  if (!deferred) {
    return {
      args: summarizedArgs.args,
      result,
      details,
    };
  }

  return {
    args: summarizedArgs.args,
    result,
    details: {
      ...(details ?? {}),
      deferred: true,
    },
  };
}

export class AgentHost {
  private readonly callbacks: AgentHostCallbacks;
  private readonly workspaceStore = new WorkspaceStore();
  private readonly sessionStore = new SessionStore();
  private readonly settingsBridge = new SettingsBridge();

  // One RPC client per active session
  private readonly rpcClients = new Map<string, PiRpcClient>();
  private readonly pendingRpcClients = new Map<string, Promise<PiRpcClient>>();
  private readonly claudeRuns = new Map<string, ClaudeCodeHost>();
  // Tracks which session originated each outstanding extension UI request.
  // Used to route respondToExtensionUI() to the correct RPC client and to
  // enforce single-resolution semantics (first responder wins, duplicates no-op).
  private readonly extensionUiRequestOrigins = new Map<string, string>();
  private activeSessionPath: string | null = null;

  constructor(callbacks: AgentHostCallbacks) {
    this.callbacks = callbacks;
  }

  async handleRequest(method: string, params: unknown[]): Promise<unknown> {
    switch (method) {
      // ── Workspaces ──
      case "listWorkspaces":
        return this.workspaceStore.list();

      case "addWorkspace": {
        const cwd = this.requireString(params[0], "cwd");
        const name = this.optionalString(params[1]);
        const workspace = this.workspaceStore.add(cwd, name);
        this.emitWorkspaceListChanged();
        return workspace;
      }

      case "removeWorkspace": {
        this.workspaceStore.remove(this.requireString(params[0], "id"));
        this.emitWorkspaceListChanged();
        return undefined;
      }

      case "renameWorkspace": {
        const workspace = this.workspaceStore.rename(
          this.requireString(params[0], "id"),
          this.requireString(params[1], "name"),
        );
        this.emitWorkspaceListChanged();
        return workspace;
      }

      case "setWorkspaceTags": {
        const workspace = this.workspaceStore.setTags(
          this.requireString(params[0], "id"),
          this.requireStringArray(params[1], "tags"),
        );
        this.emitWorkspaceListChanged();
        return workspace;
      }

      case "getWorkspace":
        return this.workspaceStore.get(this.requireString(params[0], "id"));

      // ── Sessions ──
      case "listSessions": {
        const workspaceId = this.requireString(params[0], "workspaceId");
        const workspace = this.workspaceStore.get(workspaceId);
        this.workspaceStore.updateLastOpened(workspaceId);
        return this.sessionStore.listSessions(workspaceId, workspace.cwd);
      }

      case "createSession": {
        const opts = this.requireRecord(params[0], "options");
        const workspaceId = this.requireString(opts.workspaceId, "workspaceId");
        const workspace = this.workspaceStore.get(workspaceId);
        const session = this.sessionStore.createSession(workspaceId, workspace.cwd, this.optionalString(opts.name));
        this.emitSessionListChanged(workspaceId);
        return session;
      }

      case "openSession": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        return this.openSession(sessionPath);
      }

      case "getHistoricalToolPayload": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const toolCallId = this.requireString(params[1], "toolCallId");
        return this.getHistoricalToolPayload(sessionPath, toolCallId);
      }

      case "getSubagentResultDetails": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const toolCallId = this.requireString(params[1], "toolCallId");
        return this.getSubagentResultDetails(sessionPath, toolCallId);
      }

      case "deleteSession": {
        const request = this.requireRecord(params[0], "params");
        const sessionPath = this.requireString(request.sessionPath, "sessionPath");
        const resolved = this.resolveSession(sessionPath);
        const workspaceId = this.optionalString(request.workspaceId) ?? resolved.workspaceId;
        // Stop any running clients for this session
        this.stopClaudeRun(sessionPath);
        this.stopRpc(sessionPath);
        this.sessionStore.deleteSession(sessionPath);
        if (workspaceId) this.emitSessionListChanged(workspaceId);
        return undefined;
      }

      case "renameSession": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const name = this.requireString(params[1], "name");
        this.sessionStore.renameSession(sessionPath, name);
        const resolved = this.resolveSession(sessionPath);
        if (resolved.workspaceId) this.emitSessionListChanged(resolved.workspaceId);
        return undefined;
      }

      // ── Agent interaction (via RPC) ──
      case "prompt": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const text = this.requireString(params[1], "text");
        const images = Array.isArray(params[2]) ? params[2] : undefined;
        const rpc = await this.getOrCreateRpc(sessionPath);
        this.callbacks.onEvent({ type: "status", sessionPath, status: "running" });
        try {
          await rpc.prompt(text, images);
        } catch (err) {
          this.callbacks.onEvent({
            type: "error", sessionPath,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return undefined;
      }

      case "runClaudeCode": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const task = this.requireString(params[1], "task");
        const displayText = this.optionalString(params[2]);
        await this.runClaudeCode(sessionPath, task, displayText);
        return undefined;
      }

      case "getCommands": {
        const sessionPath = typeof params[0] === "string" ? params[0] : "";
        if (!sessionPath) {
          return [];
        }

        try {
          const rpc = await this.getOrCreateRpc(sessionPath);
          const raw = await rpc.getCommands();
          return raw.map((cmd: any) => ({
            name: typeof cmd.name === "string" ? cmd.name : "",
            description: typeof cmd.description === "string" ? cmd.description : undefined,
            source: ["extension", "prompt", "skill"].includes(cmd.source) ? cmd.source : "extension",
          }));
        } catch {
          return [];
        }
      }

      case "abort": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const claudeRun = this.claudeRuns.get(sessionPath);
        if (claudeRun) {
          claudeRun.abort();
          return undefined;
        }

        const rpc = this.rpcClients.get(sessionPath);
        if (!rpc) {
          this.callbacks.onEvent({ type: "status", sessionPath, status: "idle" });
          return undefined;
        }

        try {
          await rpc.abort();
        } catch {
          this.callbacks.onEvent({ type: "status", sessionPath, status: "idle" });
        }
        return undefined;
      }

      case "steer": {
        const rpc = this.rpcClients.get(this.requireString(params[0], "sessionPath"));
        if (rpc) await rpc.steer(this.requireString(params[1], "text"));
        return undefined;
      }

      case "followUp": {
        const rpc = this.rpcClients.get(this.requireString(params[0], "sessionPath"));
        if (rpc) await rpc.followUp(this.requireString(params[1], "text"));
        return undefined;
      }

      case "compact": {
        const rpc = this.rpcClients.get(this.requireString(params[0], "sessionPath"));
        if (rpc) await rpc.compact();
        return undefined;
      }

      // ── Models (via RPC) ──
      case "setModel": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const provider = this.requireString(params[1], "provider");
        const modelId = this.requireString(params[2], "modelId");
        const rpc = await this.getOrCreateRpc(sessionPath);
        await rpc.setModel(provider, modelId);
        return undefined;
      }

      case "setThinkingLevel": {
        const sessionPath = this.requireString(params[0], "sessionPath");
        const rpc = await this.getOrCreateRpc(sessionPath);
        await rpc.setThinkingLevel(this.requireString(params[1], "level"));
        return undefined;
      }

      case "getAvailableModels": {
        // During startup there may be no active RPC client yet.
        // In that case return an empty list and let the renderer refresh models
        // after a session is opened and Pi RPC has been spawned.
        const rpc = this.getAnyRpc();
        if (rpc) return rpc.getAvailableModels();
        return this.settingsBridge.getAvailableModels();
      }

      case "getConfiguredProviders":
        return this.settingsBridge.getConfiguredProviders();

      // ── Settings ──
      case "setApiKey":
        this.settingsBridge.setApiKey(
          this.requireString(params[0], "provider"),
          this.requireString(params[1], "apiKey"),
        );
        return undefined;

      case "removeApiKey":
        this.settingsBridge.removeApiKey(this.requireString(params[0], "provider"));
        return undefined;

      case "getSettings":
        return this.settingsBridge.get();

      case "updateSettings":
        return this.settingsBridge.update(this.requireRecord(params[0], "patch") as Partial<AppSettings>);

      case "respondToExtensionUI": {
        const requestId = this.requireString(params[0], "requestId");
        // Route response to the originating session's RPC client only.
        // First-writer-wins: once we delete the map entry, any duplicate
        // response (e.g. from a second UI client) is silently ignored.
        const sessionPath = this.extensionUiRequestOrigins.get(requestId);
        if (!sessionPath) {
          // Unknown or already-resolved request. No-op per single-resolution invariant.
          return undefined;
        }
        this.extensionUiRequestOrigins.delete(requestId);
        const rpc = this.rpcClients.get(sessionPath);
        rpc?.respondToExtensionUI(requestId, params[1]);
        return undefined;
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  }

  // ── Session management ──

  private async openSession(sessionPath: string): Promise<SessionSnapshot> {
    const resolved = this.resolveSession(sessionPath);
    const workspaceId = resolved.workspaceId ?? "unknown";
    this.activeSessionPath = sessionPath;

    const existingRpc = this.rpcClients.get(sessionPath);
    if (existingRpc) {
      return this.openSessionFromRpc(sessionPath, workspaceId, existingRpc);
    }

    try {
      const localSession = this.sessionStore.getSessionHistory(sessionPath, workspaceId);
      void this.primeRpcSession(sessionPath);
      return {
        meta: localSession.meta,
        timeline: this.buildTimelineFromMessages(localSession.messages),
        stats: this.emptySessionStats(),
        model: localSession.model,
        thinkingLevel: localSession.thinkingLevel,
      };
    } catch {
      const rpc = await this.getOrCreateRpc(sessionPath);
      return this.openSessionFromRpc(sessionPath, workspaceId, rpc);
    }
  }

  private async openSessionFromRpc(sessionPath: string, workspaceId: string, rpc: PiRpcClient): Promise<SessionSnapshot> {
    const meta = this.sessionStore.getSessionMeta(sessionPath, workspaceId);

    let model: ModelRef | null = null;
    let thinkingLevel = "medium";
    let timeline: TimelineNode[] = [];
    let stats = this.emptySessionStats();

    try {
      const state = await rpc.getState();
      model = this.extractModelRef(state);
      thinkingLevel = state?.thinkingLevel ?? "medium";
    } catch {
      // ignore — fresh session
    }

    try {
      const messages = await rpc.getMessages();
      timeline = this.buildTimelineFromMessages(messages);
    } catch {
      // ignore — timeline stays empty
    }

    try {
      stats = this.normalizeSessionStats(await rpc.getSessionStats());
    } catch {
      // ignore — keep zeroed stats
    }

    return { meta, timeline, stats, model, thinkingLevel };
  }

  private async primeRpcSession(sessionPath: string): Promise<void> {
    try {
      const rpc = await this.getOrCreateRpc(sessionPath);
      const sessionStats = await rpc.getSessionStats();
      this.callbacks.onEvent({
        type: "cost_update",
        sessionPath,
        stats: this.normalizeSessionStats(sessionStats),
      });
    } catch {
      // ignore — local history is already rendered
    }
  }

  private emptySessionStats(): SessionSnapshot["stats"] {
    return {
      tokens: {
        input: 0,
        output: 0,
        total: 0,
      },
      cost: 0,
      contextUsage: undefined,
    };
  }

  private normalizeSessionStats(sessionStats: any): SessionSnapshot["stats"] {
    return {
      tokens: {
        input: sessionStats?.tokens?.input ?? 0,
        output: sessionStats?.tokens?.output ?? 0,
        total: sessionStats?.tokens?.total ?? 0,
      },
      cost: sessionStats?.cost ?? 0,
      contextUsage: sessionStats?.contextUsage
        ? {
            used: sessionStats.contextUsage.tokens ?? 0,
            total: sessionStats.contextUsage.contextWindow ?? 0,
          }
        : undefined,
    };
  }

  private extractModelRef(state: any): ModelRef | null {
    if (!state?.model) {
      return null;
    }

    return {
      provider: typeof state.model.provider === "string" ? state.model.provider : state.model.provider?.name ?? "",
      modelId: state.model.id ?? "",
    };
  }

  private buildTimelineFromMessages(messages: unknown[]): TimelineNode[] {
    if (!Array.isArray(messages)) {
      return [];
    }

    const nodes: TimelineNode[] = [];
    const toolArgsById = new Map<string, unknown>();
    const completedToolCallIds = new Set(
      messages
        .map((message) => asRecord(message))
        .flatMap((message) => (
          message?.role === "toolResult" && typeof message.toolCallId === "string" && message.toolCallId
            ? [message.toolCallId]
            : []
        )),
    );
    let id = 0;
    const nextId = () => `msg-${++id}`;

    const toTimestamp = (value: unknown): string | undefined => {
      if (typeof value === "number" && Number.isFinite(value)) {
        return new Date(value).toISOString();
      }

      return typeof value === "string" && value ? value : undefined;
    };

    const extractThinking = (content: unknown): string => {
      if (!Array.isArray(content)) {
        return "";
      }

      let thinking = "";
      for (const part of content) {
        const partRecord = asRecord(part);
        if (partRecord?.type !== "thinking") {
          continue;
        }

        if (typeof partRecord.thinking === "string") {
          thinking += partRecord.thinking;
        } else if (typeof partRecord.text === "string") {
          thinking += partRecord.text;
        }
      }

      return thinking;
    };

    const extractImages = (content: unknown): string[] | undefined => {
      if (!Array.isArray(content)) {
        return undefined;
      }

      const images = content.flatMap((part) => {
        const partRecord = asRecord(part);
        if (partRecord?.type !== "image") {
          return [];
        }

        if (typeof partRecord.url === "string") {
          return [partRecord.url];
        }

        if (typeof partRecord.data === "string" && typeof partRecord.mimeType === "string") {
          return [`data:${partRecord.mimeType};base64,${partRecord.data}`];
        }

        if (typeof partRecord.data === "string") {
          return [partRecord.data];
        }

        return [];
      });

      return images.length > 0 ? images : undefined;
    };

    const parseToolArgs = (value: unknown): unknown => {
      if (typeof value !== "string") {
        return value;
      }

      if (!value.trim()) {
        return {};
      }

      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    };

    for (const message of messages) {
      const msg = asRecord(message);
      if (!msg) {
        continue;
      }

      const role = msg.role;
      const timestamp = toTimestamp(msg.timestamp);

      if (role === "user") {
        const text = extractMessageTextParts(msg.content).join("").trim();
        const images = extractImages(msg.content);
        if (text || images?.length) {
          nodes.push({ type: "user", id: nextId(), text, images, timestamp });
        }
        continue;
      }

      if (role === "assistant") {
        const text = extractMessageTextParts(msg.content).join("");
        const thinking = extractThinking(msg.content);

        if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            const partRecord = asRecord(part);
            if (partRecord?.type !== "toolCall") {
              continue;
            }

            const toolCallId = typeof partRecord.id === "string" && partRecord.id ? partRecord.id : nextId();
            const toolName = typeof partRecord.name === "string" && partRecord.name ? partRecord.name : "unknown";
            const parsedArgs = parseToolArgs(partRecord.arguments);
            const args = completedToolCallIds.has(toolCallId)
              ? summarizeHistoricalToolArgs(toolName, parsedArgs).args
              : parsedArgs;
            toolArgsById.set(toolCallId, args);
            nodes.push({
              type: "tool_call",
              id: nextId(),
              toolCallId,
              toolName,
              args,
            });
          }
        }

        if (text || thinking) {
          nodes.push({
            type: "assistant",
            id: nextId(),
            text,
            thinking: thinking || undefined,
            timestamp,
          });
        }
        continue;
      }

      if (role === "toolResult") {
        const toolCallId = typeof msg.toolCallId === "string" && msg.toolCallId ? msg.toolCallId : nextId();
        const toolName = typeof msg.toolName === "string" && msg.toolName ? msg.toolName : "unknown";
        const rawResult = "result" in msg ? msg.result : "content" in msg ? msg.content : msg.text;
        const summarizedPayload = summarizeHistoricalToolPayload(toolName, {
          args: toolArgsById.get(toolCallId),
          result: rawResult,
          details: extractHistoricalToolDetails(rawResult, msg.details, true, true),
        });
        nodes.push({
          type: "tool_result",
          id: nextId(),
          toolCallId,
          toolName,
          args: summarizedPayload.args,
          result: summarizedPayload.result,
          isError: Boolean(msg.isError),
          details: summarizedPayload.details,
        });
        continue;
      }

      if (role === "system") {
        const text = extractMessageTextParts(msg.content).join("");
        if (text) {
          nodes.push({ type: "system", id: nextId(), text, timestamp });
        }
      }
    }

    return nodes;
  }

  private async getHistoricalToolPayload(sessionPath: string, toolCallId: string): Promise<HistoricalToolPayload | null> {
    try {
      const cachedOrExtracted = this.sessionStore.getHistoricalToolPayload(sessionPath, toolCallId);
      if (cachedOrExtracted) {
        return cachedOrExtracted;
      }
    } catch {
      // ignore — fall back to RPC path
    }

    try {
      const rpc = await this.getOrCreateRpc(sessionPath);
      const messages = await rpc.getMessages();
      const payload = this.extractHistoricalToolPayloadFromMessages(messages, toolCallId);
      if (payload) {
        this.sessionStore.cacheHistoricalToolPayload(sessionPath, toolCallId, payload);
      }
      return payload;
    } catch {
      return null;
    }
  }

  private extractHistoricalToolPayloadFromMessages(messages: unknown[], toolCallId: string): HistoricalToolPayload | null {
    if (!Array.isArray(messages)) {
      return null;
    }

    let args: unknown;
    let payload: HistoricalToolPayload | null = null;

    const parseToolArgs = (value: unknown): unknown => {
      if (typeof value !== "string") {
        return value;
      }

      if (!value.trim()) {
        return {};
      }

      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    };

    for (const message of messages) {
      const msg = asRecord(message);
      if (!msg) {
        continue;
      }

      if (msg.role === "assistant" && Array.isArray(msg.content)) {
        for (const part of msg.content) {
          const partRecord = asRecord(part);
          if (partRecord?.type !== "toolCall" || partRecord.id !== toolCallId) {
            continue;
          }

          args = parseToolArgs(partRecord.arguments);
        }
        continue;
      }

      if (msg.role !== "toolResult" || msg.toolCallId !== toolCallId) {
        continue;
      }

      const rawResult = "result" in msg ? msg.result : "content" in msg ? msg.content : msg.text;
      payload = {
        args: cloneValue(args),
        result: cloneValue(rawResult),
        details: cloneValue(extractHistoricalToolDetails(rawResult, msg.details, true)),
      };
    }

    return payload;
  }

  private async getSubagentResultDetails(sessionPath: string, toolCallId: string): Promise<ToolDetails | null> {
    const payload = await this.getHistoricalToolPayload(sessionPath, toolCallId);
    return payload?.details ?? null;
  }

  private async runClaudeCode(sessionPath: string, task: string, displayText?: string): Promise<void> {
    const existingRpc = this.rpcClients.get(sessionPath);
    if (existingRpc?.isStreaming) {
      throw new Error("Another agent run is already active for this session.");
    }

    if (this.claudeRuns.has(sessionPath)) {
      throw new Error("Claude Code is already running for this session.");
    }

    const resolved = this.resolveSession(sessionPath);
    const toolCallId = `claude-${generateId()}`;
    const args = {
      agent: "claude-code",
      task,
      cwd: resolved.cwd,
    };
    const startedAt = new Date().toISOString();

    // Ensure future session reloads see the synthetic Claude entries instead of
    // a stale cached Pi RPC view.
    this.stopRpc(sessionPath);

    try {
      this.sessionStore.appendUserMessage(sessionPath, displayText ?? `/claude ${task}`, startedAt);
      this.sessionStore.appendAssistantToolCall(sessionPath, {
        toolCallId,
        toolName: "subagent",
        args,
        timestamp: startedAt,
      });
      if (resolved.workspaceId) {
        this.emitSessionListChanged(resolved.workspaceId);
      }
    } catch {
      // Keep the live run working even if persistence fails.
    }

    this.callbacks.onEvent({ type: "status", sessionPath, status: "running" });
    this.callbacks.onEvent({ type: "turn_start", sessionPath });
    this.callbacks.onEvent({
      type: "tool_start",
      sessionPath,
      toolCallId,
      toolName: "subagent",
      args,
    });

    const host = new ClaudeCodeHost();
    this.claudeRuns.set(sessionPath, host);

    let pendingUpdate: ReturnType<typeof setTimeout> | null = null;
    let latestUpdate: { combinedText: string; stderr: string } | null = null;
    let lastUpdateAt = 0;
    const flushUpdate = () => {
      pendingUpdate = null;
      if (!latestUpdate) {
        return;
      }

      lastUpdateAt = Date.now();
      this.callbacks.onEvent({
        type: "tool_update",
        sessionPath,
        toolCallId,
        partialResult: this.buildClaudeSubagentPayload(task, latestUpdate.combinedText, latestUpdate.stderr, -1, false),
      });
    };

    try {
      const completed = await host.run({
        cwd: resolved.cwd,
        task,
        onUpdate: ({ combinedText, stderr }) => {
          latestUpdate = { combinedText, stderr };
          const now = Date.now();
          if (now - lastUpdateAt >= 120) {
            flushUpdate();
            return;
          }

          if (!pendingUpdate) {
            pendingUpdate = setTimeout(flushUpdate, 120 - (now - lastUpdateAt));
          }
        },
      });

      if (pendingUpdate) {
        clearTimeout(pendingUpdate);
        pendingUpdate = null;
      }

      const payload = this.buildClaudeSubagentPayload(
        task,
        completed.combinedText,
        completed.stderr,
        completed.exitCode,
        completed.aborted,
      );
      const isError = completed.aborted || completed.exitCode !== 0;
      const details = { results: payload.results };
      const finishedAt = new Date().toISOString();

      this.callbacks.onEvent({
        type: "tool_end",
        sessionPath,
        toolCallId,
        toolName: "subagent",
        result: payload,
        isError,
        details,
      });
      this.callbacks.onEvent({ type: "turn_end", sessionPath });
      this.callbacks.onEvent({ type: "status", sessionPath, status: "idle" });

      try {
        this.sessionStore.appendToolResult(sessionPath, {
          toolCallId,
          toolName: "subagent",
          result: payload,
          isError,
          details,
          timestamp: finishedAt,
        });
        if (resolved.workspaceId) {
          this.emitSessionListChanged(resolved.workspaceId);
        }
      } catch {
        // Ignore persistence failures after a completed live run.
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const payload = this.buildClaudeSubagentPayload(task, message, message, 1, false);
      const details = { results: payload.results };
      const finishedAt = new Date().toISOString();

      this.callbacks.onEvent({
        type: "tool_end",
        sessionPath,
        toolCallId,
        toolName: "subagent",
        result: payload,
        isError: true,
        details,
      });
      this.callbacks.onEvent({ type: "turn_end", sessionPath });
      this.callbacks.onEvent({ type: "status", sessionPath, status: "idle" });

      try {
        this.sessionStore.appendToolResult(sessionPath, {
          toolCallId,
          toolName: "subagent",
          result: payload,
          isError: true,
          details,
          timestamp: finishedAt,
        });
        if (resolved.workspaceId) {
          this.emitSessionListChanged(resolved.workspaceId);
        }
      } catch {
        // Ignore persistence failures after an errored live run.
      }
    } finally {
      if (pendingUpdate) {
        clearTimeout(pendingUpdate);
      }
      this.claudeRuns.delete(sessionPath);
    }
  }

  private buildClaudeSubagentPayload(
    task: string,
    text: string,
    stderr: string,
    exitCode: number,
    aborted: boolean,
  ): {
    mode: "single";
    text: string;
    results: Array<Record<string, unknown>>;
  } {
    const trimmedText = text.trim();
    const trimmedStderr = stderr.trim();
    const messages = trimmedText
      ? [{ role: "assistant", content: [{ type: "text", text: trimmedText }] }]
      : [];
    const errorMessage = aborted
      ? "Claude Code run aborted"
      : exitCode === 0
        ? undefined
        : trimmedStderr || trimmedText || "Claude Code failed";

    return {
      mode: "single",
      text: trimmedText || trimmedStderr,
      results: [
        {
          agent: "claude-code",
          task,
          exitCode,
          stopReason: aborted ? "aborted" : exitCode === 0 ? "completed" : "error",
          errorMessage,
          stderr: trimmedStderr || undefined,
          messages,
        },
      ],
    };
  }

  // ── RPC lifecycle ──

  private async getOrCreateRpc(sessionPath: string): Promise<PiRpcClient> {
    const existingRpc = this.rpcClients.get(sessionPath);
    if (existingRpc) {
      return existingRpc;
    }

    const pendingRpc = this.pendingRpcClients.get(sessionPath);
    if (pendingRpc) {
      return pendingRpc;
    }

    const startPromise = this.startRpc(sessionPath).finally(() => {
      this.pendingRpcClients.delete(sessionPath);
    });
    this.pendingRpcClients.set(sessionPath, startPromise);
    return startPromise;
  }

  private async startRpc(sessionPath: string): Promise<PiRpcClient> {
    const rpc = new PiRpcClient();
    const resolved = this.resolveSession(sessionPath);

    // Subscribe to events — normalize and forward
    rpc.onEvent((event) => {
      const normalized = normalizeEvent(event, sessionPath);
      if (normalized) {
        this.callbacks.onEvent(normalized);
      }
      // After agent_end, also push updated stats
      if (event.type === "agent_end") {
        this.callbacks.onEvent({ type: "status", sessionPath, status: "idle" });
        rpc.getSessionStats().then((stats) => {
          if (stats) {
            this.callbacks.onEvent({
              type: "cost_update",
              sessionPath,
              stats: this.normalizeSessionStats(stats),
            });
          }
        }).catch(() => {});
      }
    });

    // Subscribe to extension UI requests
    rpc.onExtensionUI((request) => {
      // Remember which session originated this request so respondToExtensionUI()
      // can route the response back to exactly one RPC client.
      this.extensionUiRequestOrigins.set(request.id, sessionPath);
      this.callbacks.onExtensionUIRequest({
        requestId: request.id,
        sessionPath,
        type: request.method, // select, confirm, input
        config: request,
      });
    });

    await rpc.start(resolved.cwd, sessionPath);
    this.rpcClients.set(sessionPath, rpc);
    this.activeSessionPath = sessionPath;
    return rpc;
  }

  private stopClaudeRun(sessionPath: string): void {
    const claudeRun = this.claudeRuns.get(sessionPath);
    if (!claudeRun) {
      return;
    }

    claudeRun.abort();
    this.claudeRuns.delete(sessionPath);
  }

  private stopRpc(sessionPath: string): void {
    const rpc = this.rpcClients.get(sessionPath);
    if (rpc) {
      rpc.stop();
      this.rpcClients.delete(sessionPath);
    }

    const pendingRpc = this.pendingRpcClients.get(sessionPath);
    if (pendingRpc) {
      void pendingRpc.then((client) => {
        client.stop();
        this.rpcClients.delete(sessionPath);
      }).catch(() => {});
      this.pendingRpcClients.delete(sessionPath);
    }

    // Drop any outstanding extension UI request origins for this session so
    // late responses to a closed session become no-ops instead of routing
    // into an unrelated RPC client.
    for (const [requestId, originSessionPath] of this.extensionUiRequestOrigins) {
      if (originSessionPath === sessionPath) {
        this.extensionUiRequestOrigins.delete(requestId);
      }
    }
  }

  private getAnyRpc(): PiRpcClient | null {
    if (this.activeSessionPath) {
      return this.rpcClients.get(this.activeSessionPath) ?? null;
    }
    const first = this.rpcClients.values().next();
    return first.done ? null : first.value;
  }

  // ── Helpers ──

  private emitSessionListChanged(workspaceId: string): void {
    const workspace = this.workspaceStore.get(workspaceId);
    const sessions = this.sessionStore.listSessions(workspaceId, workspace.cwd);
    this.callbacks.onSessionListChanged(workspaceId, sessions);
  }

  private emitWorkspaceListChanged(): void {
    this.callbacks.onWorkspaceListChanged(this.workspaceStore.list());
  }

  private resolveSession(sessionPath: string): { cwd: string; workspaceId?: string } {
    const cwd = path.resolve(path.dirname(sessionPath), "..", "..");
    const workspace = this.workspaceStore.findByCwd(cwd);
    return { cwd, workspaceId: workspace?.id };
  }

  private requireString(value: unknown, name: string): string {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string`);
    return value;
  }

  private optionalString(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }

  private requireRecord(value: unknown, name: string): Record<string, unknown> {
    if (!value || typeof value !== "object") throw new Error(`${name} must be an object`);
    return value as Record<string, unknown>;
  }

  private requireStringArray(value: unknown, name: string): string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new Error(`${name} must be an array of strings`);
    }

    return value;
  }
}
