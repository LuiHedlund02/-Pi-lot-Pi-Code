import fs from "node:fs";
import path from "node:path";
import type { HistoricalToolPayload, ModelRef, SessionMeta, ToolDetails } from "@picode/shared";

type SessionHeaderLike = {
  type?: string;
  version?: number;
  id?: string;
  timestamp?: string;
  cwd?: string;
  name?: string;
};

type SessionMessageLike = {
  role?: string;
  text?: unknown;
  content?: unknown;
  result?: unknown;
  timestamp?: unknown;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  details?: unknown;
};

type SessionEntryLike = {
  type?: string;
  timestamp?: string;
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  message?: SessionMessageLike;
};

type SessionMetaCacheEntry = {
  modifiedMs: number;
  size: number;
  meta: SessionMeta;
};

type HistoricalToolPayloadCacheEntry = {
  modifiedMs: number;
  size: number;
  payloads: Map<string, HistoricalToolPayload>;
};

type PersistedSessionMetaIndex = {
  version: 1;
  modifiedMs: number;
  size: number;
  id: string;
  cwd: string;
  name?: string;
  created: string;
  messageCount: number;
  firstMessage: string;
};

function generateId(): string {
  return `id_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function safeParseJson(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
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

type ParsedSessionData = {
  meta: SessionMeta;
  messages: Record<string, unknown>[];
  model: ModelRef | null;
  thinkingLevel: string;
};

function forEachNonEmptyLine(content: string, visitor: (line: string, lineIndex: number) => void): void {
  let lineStart = 0;
  let lineIndex = 0;

  for (let index = 0; index <= content.length; index += 1) {
    const isLineEnd = index === content.length || content.charCodeAt(index) === 10;
    if (!isLineEnd) {
      continue;
    }

    let line = content.slice(lineStart, index);
    if (line.endsWith("\r")) {
      line = line.slice(0, -1);
    }

    if (line.length > 0) {
      visitor(line, lineIndex);
      lineIndex += 1;
    }

    lineStart = index + 1;
  }
}

export class SessionStore {
  private readonly sessions = new Map<string, SessionMeta[]>();
  private readonly metaByPath = new Map<string, SessionMetaCacheEntry>();
  private readonly historicalToolPayloads = new Map<string, HistoricalToolPayloadCacheEntry>();

  listSessions(workspaceId: string, cwd: string): SessionMeta[] {
    const sessionsDir = path.join(cwd, ".pi", "sessions");
    const fileEntries: Array<{ sessionPath: string; stat: fs.Stats }> = [];

    try {
      for (const entry of fs.readdirSync(sessionsDir)) {
        if (!entry.endsWith(".jsonl")) {
          continue;
        }

        const sessionPath = path.join(sessionsDir, entry);
        try {
          const stat = fs.statSync(sessionPath);
          if (stat.isFile()) {
            fileEntries.push({ sessionPath, stat });
          }
        } catch {
          // Ignore unreadable session files.
        }
      }
    } catch {
      const cached = this.sessions.get(workspaceId) ?? [];
      return cached.map((session) => ({ ...session }));
    }

    const sessions = fileEntries
      .map(({ sessionPath, stat }) => this.parseSessionMeta(sessionPath, workspaceId, cwd, stat))
      .filter((session): session is SessionMeta => session !== null)
      .sort((left, right) => new Date(right.modified).getTime() - new Date(left.modified).getTime());

    if (sessions.length > 0) {
      this.sessions.set(workspaceId, sessions);
      return sessions.map((session) => ({ ...session }));
    }

    const cached = this.sessions.get(workspaceId) ?? [];
    return cached.map((session) => ({ ...session }));
  }

  createSession(workspaceId: string, cwd: string, name?: string): SessionMeta {
    const sessionsDir = path.join(cwd, ".pi", "sessions");
    try {
      fs.mkdirSync(sessionsDir, { recursive: true });
    } catch {
      // Ignore directory creation failures and let the write surface the error.
    }

    const id = generateId();
    const timestamp = new Date().toISOString();
    const sessionPath = path.join(sessionsDir, `${id}.jsonl`);
    const header = {
      type: "session",
      version: 1,
      id,
      timestamp,
      cwd,
      name: typeof name === "string" && name.trim() ? name.trim() : undefined,
    };

    try {
      fs.writeFileSync(sessionPath, `${JSON.stringify(header)}\n`, "utf8");
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : `Failed to create session: ${sessionPath}`);
    }

    const meta = this.parseSessionMeta(sessionPath, workspaceId, cwd);
    if (!meta) {
      throw new Error(`Failed to load created session: ${sessionPath}`);
    }

    const existing = this.sessions.get(workspaceId) ?? [];
    this.sessions.set(workspaceId, [meta, ...existing.filter((session) => session.path !== sessionPath)]);
    return { ...meta };
  }

  deleteSession(sessionPath: string): void {
    try {
      fs.unlinkSync(sessionPath);
    } catch {
      // Ignore missing files in the mock backend.
    }

    try {
      fs.unlinkSync(this.getSessionMetaIndexPath(sessionPath));
    } catch {
      // Ignore missing sidecar files.
    }

    this.metaByPath.delete(sessionPath);
    this.historicalToolPayloads.delete(sessionPath);

    for (const [workspaceId, sessions] of this.sessions) {
      this.sessions.set(
        workspaceId,
        sessions.filter((session) => session.path !== sessionPath),
      );
    }
  }

  renameSession(sessionPath: string, name: string): void {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Session name is required.");
    }

    const cachedMeta = this.getCachedSessionMeta(sessionPath);
    let lines: string[] = [];
    try {
      lines = fs.readFileSync(sessionPath, "utf8").split(/\r?\n/).filter((line) => line.length > 0);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : `Failed to read session: ${sessionPath}`);
    }

    const firstEntry = safeParseJson(lines[0] ?? "") as SessionHeaderLike | null;
    const header: SessionHeaderLike = {
      type: "session",
      version: typeof firstEntry?.version === "number" ? firstEntry.version : 1,
      id: typeof firstEntry?.id === "string" ? firstEntry.id : path.basename(sessionPath, ".jsonl"),
      timestamp: typeof firstEntry?.timestamp === "string" ? firstEntry.timestamp : new Date().toISOString(),
      cwd: typeof firstEntry?.cwd === "string" ? firstEntry.cwd : this.getCwdFromSessionPath(sessionPath),
      name: trimmedName,
    };

    const remainingLines = lines.length > 0 ? lines.slice(1) : [];

    try {
      fs.writeFileSync(sessionPath, `${[JSON.stringify(header), ...remainingLines].join("\n")}\n`, "utf8");
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : `Failed to rename session: ${sessionPath}`);
    }

    this.metaByPath.delete(sessionPath);

    if (cachedMeta) {
      this.persistSessionMeta(sessionPath, {
        ...cachedMeta,
        name: trimmedName,
      });
    }

    for (const [workspaceId, sessions] of this.sessions) {
      const updated = sessions.map((session) =>
        session.path === sessionPath
          ? {
              ...session,
              name: trimmedName,
              modified: new Date().toISOString(),
            }
          : session,
      );
      this.sessions.set(workspaceId, updated);
    }
  }

  appendUserMessage(sessionPath: string, text: string, timestamp = new Date().toISOString()): void {
    this.appendEntry(sessionPath, {
      type: "message",
      timestamp,
      message: {
        role: "user",
        content: [{ type: "text", text }],
        text,
      },
    });
  }

  appendAssistantToolCall(
    sessionPath: string,
    params: { toolCallId: string; toolName: string; args: unknown; timestamp?: string },
  ): void {
    this.appendEntry(sessionPath, {
      type: "message",
      timestamp: params.timestamp ?? new Date().toISOString(),
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: params.toolCallId,
            name: params.toolName,
            arguments: typeof params.args === "string" ? params.args : JSON.stringify(params.args ?? {}),
          },
        ],
      },
    });
  }

  appendToolResult(
    sessionPath: string,
    params: {
      toolCallId: string;
      toolName: string;
      result: unknown;
      isError: boolean;
      details?: ToolDetails;
      timestamp?: string;
    },
  ): void {
    this.appendEntry(sessionPath, {
      type: "message",
      timestamp: params.timestamp ?? new Date().toISOString(),
      message: {
        role: "toolResult",
        toolCallId: params.toolCallId,
        toolName: params.toolName,
        result: params.result,
        isError: params.isError,
        details: params.details,
      },
    });
  }

  getSessionMeta(sessionPath: string, workspaceId: string): SessionMeta {
    const cwd = this.getCwdFromSessionPath(sessionPath);
    const parsed = this.parseSessionMeta(sessionPath, workspaceId, cwd);
    if (!parsed) {
      throw new Error(`Session not found: ${sessionPath}`);
    }

    return { ...parsed };
  }

  getSessionHistory(sessionPath: string, workspaceId: string): ParsedSessionData {
    const cwd = this.getCwdFromSessionPath(sessionPath);
    const parsed = this.readSessionData(sessionPath, workspaceId, cwd);
    if (!parsed) {
      throw new Error(`Session not found: ${sessionPath}`);
    }

    return {
      meta: { ...parsed.meta },
      messages: parsed.messages.map((message) => ({ ...message })),
      model: parsed.model ? { ...parsed.model } : null,
      thinkingLevel: parsed.thinkingLevel,
    };
  }

  getHistoricalToolPayload(sessionPath: string, toolCallId: string): HistoricalToolPayload | null {
    const cachedEntry = this.getHistoricalToolPayloadCacheEntry(sessionPath);
    const cachedPayload = cachedEntry?.payloads.get(toolCallId);
    if (cachedPayload) {
      return cloneValue(cachedPayload);
    }

    const payload = this.readHistoricalToolPayloadFromFile(sessionPath, toolCallId);
    if (!payload) {
      return null;
    }

    this.cacheHistoricalToolPayload(sessionPath, toolCallId, payload);
    return cloneValue(payload);
  }

  cacheHistoricalToolPayload(sessionPath: string, toolCallId: string, payload: HistoricalToolPayload): void {
    const cacheEntry = this.getHistoricalToolPayloadCacheEntry(sessionPath, true);
    if (!cacheEntry) {
      return;
    }

    cacheEntry.payloads.set(toolCallId, cloneValue(payload));
  }

  private appendEntry(sessionPath: string, entry: Record<string, unknown>): void {
    const cachedMeta = this.getCachedSessionMeta(sessionPath);

    try {
      fs.appendFileSync(sessionPath, `${JSON.stringify(entry)}\n`, "utf8");
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : `Failed to append to session: ${sessionPath}`);
    }

    this.metaByPath.delete(sessionPath);
    this.historicalToolPayloads.delete(sessionPath);
    this.updatePersistedSessionMetaAfterAppend(sessionPath, entry, cachedMeta);
  }

  private parseSessionMeta(
    sessionPath: string,
    workspaceId: string,
    cwd: string,
    stat?: fs.Stats,
  ): SessionMeta | null {
    let resolvedStat = stat;
    if (!resolvedStat) {
      try {
        resolvedStat = fs.statSync(sessionPath);
      } catch {
        return null;
      }
    }

    const cached = this.metaByPath.get(sessionPath);
    if (
      cached
      && cached.modifiedMs === resolvedStat.mtimeMs
      && cached.size === resolvedStat.size
      && cached.meta.workspaceId === workspaceId
    ) {
      return { ...cached.meta };
    }

    const modified = resolvedStat.mtime.toISOString();
    const persistedMeta = this.readPersistedSessionMetaIndex(sessionPath, resolvedStat);
    if (persistedMeta) {
      const meta = this.buildSessionMetaFromIndex(sessionPath, workspaceId, modified, persistedMeta);
      this.metaByPath.set(sessionPath, {
        modifiedMs: resolvedStat.mtimeMs,
        size: resolvedStat.size,
        meta,
      });
      return { ...meta };
    }

    let content = "";
    try {
      content = fs.readFileSync(sessionPath, "utf8");
    } catch {
      return null;
    }

    let header: SessionHeaderLike = {};
    let messageCount = 0;
    let firstMessage = "";

    forEachNonEmptyLine(content, (line, lineIndex) => {
      if (lineIndex === 0) {
        header = (safeParseJson(line) as SessionHeaderLike | null) ?? {};
        return;
      }

      const entry = safeParseJson(line) as SessionEntryLike | null;
      if (!entry || entry.type !== "message" || !entry.message) {
        return;
      }

      messageCount += 1;
      if (!firstMessage && entry.message.role === "user") {
        firstMessage = this.extractMessageText(entry.message).slice(0, 160);
      }
    });

    const sessionId = typeof header.id === "string" && header.id ? header.id : path.basename(sessionPath, ".jsonl");
    const sessionCwd = typeof header.cwd === "string" && header.cwd ? header.cwd : cwd;
    const sessionName = typeof header.name === "string" && header.name.trim() ? header.name.trim() : undefined;
    const created = typeof header.timestamp === "string" && header.timestamp ? header.timestamp : modified;

    const meta: SessionMeta = {
      path: sessionPath,
      id: sessionId,
      workspaceId,
      cwd: sessionCwd,
      name: sessionName,
      created,
      modified,
      messageCount,
      firstMessage,
    };

    this.metaByPath.set(sessionPath, {
      modifiedMs: resolvedStat.mtimeMs,
      size: resolvedStat.size,
      meta,
    });
    this.writePersistedSessionMetaIndex(sessionPath, this.toPersistedSessionMetaIndex(resolvedStat, meta));

    return { ...meta };
  }

  private readSessionData(sessionPath: string, workspaceId: string, cwd: string): ParsedSessionData | null {
    let content = "";
    try {
      content = fs.readFileSync(sessionPath, "utf8");
    } catch {
      return null;
    }

    let resolvedStat: fs.Stats | null = null;
    let modified = new Date().toISOString();
    try {
      resolvedStat = fs.statSync(sessionPath);
      modified = resolvedStat.mtime.toISOString();
    } catch {
      // Ignore stat failures and keep the current timestamp fallback.
    }

    let header: SessionHeaderLike = {};
    let messageCount = 0;
    let firstMessage = "";
    let model: ModelRef | null = null;
    let thinkingLevel = "medium";
    const messages: Record<string, unknown>[] = [];

    forEachNonEmptyLine(content, (line, lineIndex) => {
      if (lineIndex === 0) {
        header = (safeParseJson(line) as SessionHeaderLike | null) ?? {};
        return;
      }

      const entry = safeParseJson(line) as SessionEntryLike | null;
      if (!entry) {
        return;
      }

      if (entry.type === "model_change") {
        if (typeof entry.provider === "string" && entry.provider && typeof entry.modelId === "string" && entry.modelId) {
          model = {
            provider: entry.provider,
            modelId: entry.modelId,
          };
        }
        return;
      }

      if (entry.type === "thinking_level_change") {
        if (typeof entry.thinkingLevel === "string" && entry.thinkingLevel) {
          thinkingLevel = entry.thinkingLevel;
        }
        return;
      }

      if (entry.type !== "message" || !entry.message) {
        return;
      }

      messageCount += 1;
      if (!firstMessage && entry.message.role === "user") {
        firstMessage = this.extractMessageText(entry.message).slice(0, 160);
      }

      const normalizedMessage: Record<string, unknown> = { ...entry.message };
      const timestamp = typeof entry.timestamp === "string" && entry.timestamp
        ? entry.timestamp
        : typeof entry.message.timestamp === "string" && entry.message.timestamp
          ? entry.message.timestamp
          : undefined;
      if (timestamp) {
        normalizedMessage.timestamp = timestamp;
      }
      messages.push(normalizedMessage);
    });

    const sessionId = typeof header.id === "string" && header.id ? header.id : path.basename(sessionPath, ".jsonl");
    const sessionCwd = typeof header.cwd === "string" && header.cwd ? header.cwd : cwd;
    const sessionName = typeof header.name === "string" && header.name.trim() ? header.name.trim() : undefined;
    const created = typeof header.timestamp === "string" && header.timestamp ? header.timestamp : modified;

    const meta: SessionMeta = {
      path: sessionPath,
      id: sessionId,
      workspaceId,
      cwd: sessionCwd,
      name: sessionName,
      created,
      modified,
      messageCount,
      firstMessage,
    };

    if (resolvedStat) {
      this.metaByPath.set(sessionPath, {
        modifiedMs: resolvedStat.mtimeMs,
        size: resolvedStat.size,
        meta,
      });
      this.writePersistedSessionMetaIndex(sessionPath, this.toPersistedSessionMetaIndex(resolvedStat, meta));
    }

    return {
      meta,
      messages,
      model,
      thinkingLevel,
    };
  }

  private getCwdFromSessionPath(sessionPath: string): string {
    return path.resolve(path.dirname(sessionPath), "..", "..");
  }

  private getSessionMetaIndexPath(sessionPath: string): string {
    return `${sessionPath}.meta.json`;
  }

  private getCachedSessionMeta(sessionPath: string): SessionMeta | null {
    const cachedMeta = this.metaByPath.get(sessionPath)?.meta;
    if (cachedMeta) {
      return { ...cachedMeta };
    }

    for (const sessions of this.sessions.values()) {
      const session = sessions.find((candidate) => candidate.path === sessionPath);
      if (session) {
        return { ...session };
      }
    }

    return null;
  }

  private buildSessionMetaFromIndex(
    sessionPath: string,
    workspaceId: string,
    modified: string,
    index: PersistedSessionMetaIndex,
  ): SessionMeta {
    return {
      path: sessionPath,
      id: index.id,
      workspaceId,
      cwd: index.cwd,
      name: index.name,
      created: index.created,
      modified,
      messageCount: index.messageCount,
      firstMessage: index.firstMessage,
    };
  }

  private toPersistedSessionMetaIndex(stat: fs.Stats, meta: SessionMeta): PersistedSessionMetaIndex {
    return {
      version: 1,
      modifiedMs: stat.mtimeMs,
      size: stat.size,
      id: meta.id,
      cwd: meta.cwd,
      name: meta.name,
      created: meta.created,
      messageCount: meta.messageCount,
      firstMessage: meta.firstMessage,
    };
  }

  private readPersistedSessionMetaIndex(
    sessionPath: string,
    stat?: fs.Stats,
    requireFingerprintMatch = true,
  ): PersistedSessionMetaIndex | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(this.getSessionMetaIndexPath(sessionPath), "utf8")) as unknown;
    } catch {
      return null;
    }

    const record = asRecord(parsed);
    if (!record || record.version !== 1) {
      return null;
    }

    const id = typeof record.id === "string" && record.id ? record.id : path.basename(sessionPath, ".jsonl");
    const cwd = typeof record.cwd === "string" && record.cwd ? record.cwd : this.getCwdFromSessionPath(sessionPath);
    const created = typeof record.created === "string" && record.created ? record.created : null;
    const messageCount = typeof record.messageCount === "number" && Number.isFinite(record.messageCount)
      ? record.messageCount
      : null;
    const firstMessage = typeof record.firstMessage === "string" ? record.firstMessage : null;
    const modifiedMs = typeof record.modifiedMs === "number" && Number.isFinite(record.modifiedMs)
      ? record.modifiedMs
      : null;
    const size = typeof record.size === "number" && Number.isFinite(record.size)
      ? record.size
      : null;

    if (created === null || messageCount === null || firstMessage === null || modifiedMs === null || size === null) {
      return null;
    }

    if (requireFingerprintMatch && stat && (modifiedMs !== stat.mtimeMs || size !== stat.size)) {
      return null;
    }

    const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : undefined;
    return {
      version: 1,
      modifiedMs,
      size,
      id,
      cwd,
      name,
      created,
      messageCount,
      firstMessage,
    };
  }

  private writePersistedSessionMetaIndex(sessionPath: string, index: PersistedSessionMetaIndex): void {
    try {
      fs.writeFileSync(this.getSessionMetaIndexPath(sessionPath), JSON.stringify(index), "utf8");
    } catch {
      // Ignore sidecar write failures and fall back to full scans.
    }
  }

  private persistSessionMeta(sessionPath: string, meta: SessionMeta): void {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(sessionPath);
    } catch {
      return;
    }

    this.writePersistedSessionMetaIndex(sessionPath, this.toPersistedSessionMetaIndex(stat, meta));
  }

  private updatePersistedSessionMetaAfterAppend(
    sessionPath: string,
    entry: Record<string, unknown>,
    cachedMeta: SessionMeta | null,
  ): void {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(sessionPath);
    } catch {
      return;
    }

    const index = this.readPersistedSessionMetaIndex(sessionPath, undefined, false)
      ?? (cachedMeta ? this.toPersistedSessionMetaIndex(stat, cachedMeta) : null);
    if (!index) {
      return;
    }

    const nextIndex: PersistedSessionMetaIndex = {
      ...index,
      modifiedMs: stat.mtimeMs,
      size: stat.size,
    };

    const sessionEntry = entry as SessionEntryLike;
    if (sessionEntry.type === "message" && sessionEntry.message) {
      nextIndex.messageCount += 1;
      if (!nextIndex.firstMessage && sessionEntry.message.role === "user") {
        nextIndex.firstMessage = this.extractMessageText(sessionEntry.message).slice(0, 160);
      }
    }

    this.writePersistedSessionMetaIndex(sessionPath, nextIndex);
  }

  private getHistoricalToolPayloadCacheEntry(
    sessionPath: string,
    createIfMissing = false,
  ): HistoricalToolPayloadCacheEntry | null {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(sessionPath);
    } catch {
      this.historicalToolPayloads.delete(sessionPath);
      return null;
    }

    const cached = this.historicalToolPayloads.get(sessionPath);
    if (cached && cached.modifiedMs === stat.mtimeMs && cached.size === stat.size) {
      return cached;
    }

    if (!createIfMissing) {
      this.historicalToolPayloads.delete(sessionPath);
      return null;
    }

    const nextEntry: HistoricalToolPayloadCacheEntry = {
      modifiedMs: stat.mtimeMs,
      size: stat.size,
      payloads: new Map<string, HistoricalToolPayload>(),
    };
    this.historicalToolPayloads.set(sessionPath, nextEntry);
    return nextEntry;
  }

  private readHistoricalToolPayloadFromFile(sessionPath: string, toolCallId: string): HistoricalToolPayload | null {
    let content = "";
    try {
      content = fs.readFileSync(sessionPath, "utf8");
    } catch {
      return null;
    }

    let args: unknown;
    let payload: HistoricalToolPayload | null = null;

    forEachNonEmptyLine(content, (line, lineIndex) => {
      if (lineIndex === 0) {
        return;
      }

      const entry = safeParseJson(line) as SessionEntryLike | null;
      const message = entry?.type === "message" ? asRecord(entry.message) : null;
      if (!message) {
        return;
      }

      if (message.role === "assistant") {
        const matchedArgs = this.extractToolArgsFromMessage(message, toolCallId);
        if (matchedArgs !== undefined) {
          args = matchedArgs;
        }
        return;
      }

      if (message.role !== "toolResult" || message.toolCallId !== toolCallId) {
        return;
      }

      const result = "result" in message
        ? message.result
        : "content" in message
          ? message.content
          : message.text;

      payload = {
        args: cloneValue(args),
        result: cloneValue(result),
        details: cloneValue(extractHistoricalToolDetails(result, message.details, true)),
      };
    });

    return payload;
  }

  private extractToolArgsFromMessage(message: Record<string, unknown>, toolCallId: string): unknown {
    const content = message.content;
    if (!Array.isArray(content)) {
      return undefined;
    }

    for (const part of content) {
      const record = asRecord(part);
      if (record?.type !== "toolCall") {
        continue;
      }

      if (record.id !== toolCallId) {
        continue;
      }

      return this.parseToolArgs(record.arguments);
    }

    return undefined;
  }

  private parseToolArgs(value: unknown): unknown {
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
  }

  private extractMessageText(message: SessionMessageLike | undefined): string {
    if (!message) {
      return "";
    }

    if (typeof message.text === "string") {
      return message.text;
    }

    const content = message.content;
    if (typeof content === "string") {
      return content;
    }

    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (typeof part === "string") {
            return part;
          }

          if (!part || typeof part !== "object") {
            return "";
          }

          const record = part as { text?: unknown; content?: unknown };
          if (typeof record.text === "string") {
            return record.text;
          }

          return typeof record.content === "string" ? record.content : "";
        })
        .filter(Boolean)
        .join(" ");
    }

    return "";
  }
}
