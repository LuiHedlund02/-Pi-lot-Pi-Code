import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import {
  type ClientSubscribe,
  type ExtensionUIResponseRequest,
  AbortRequestSchema,
  ClientFrameSchema,
  ClientHelloSchema,
  ExtensionUIResponseRequestSchema,
  MIN_SUPPORTED_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  PromptRequestSchema,
  ServerFrameSchema,
  SteerRequestSchema,
} from "@picode/protocol";
import { type ExtensionUIRequest, type SessionEvent } from "@picode/shared";
import { WebSocketServer, WebSocket } from "ws";
import type { RawData } from "ws";
import type { UtilityGateway } from "../utility-gateway";
import { ReplayBuffer } from "./replay-buffer";
import { ApprovalCoordinator, type ApprovalDecision, type ResolvedApproval } from "./approval-coordinator";
import { DeviceRegistry } from "./device-registry";
import { RemoteFeatureFlag } from "./feature-flag";
import { validateSessionPath } from "./path-guard";
import { getSelfStatus, isPeerSameUser, type TailscalePeerIdentity } from "./tailscale";

export interface RemoteServerOptions {
  gateway: UtilityGateway;
  registry: DeviceRegistry;
  flag: RemoteFeatureFlag;
  onPendingTrust: (input: { hostname: string; userLogin: string; firstSeenAt: string }) => void;
  onListening: (info: { url: string; ipv4: string; port: number }) => void;
  serverName: string;
  serverVersion: string;
  port?: number;
}

interface RouteResult {
  status: number;
  body: unknown;
}

interface AuthContext {
  peerIp: string;
  identity: TailscalePeerIdentity;
}

interface AuthFailure {
  status: number;
  body: unknown;
}

interface IdempotencyEntry {
  promise: Promise<RouteResult>;
  settled: boolean;
  expiresAt: number;
}

interface ClientConnection {
  ws: WebSocket;
  identity: TailscalePeerIdentity;
  handshaken: boolean;
  subscriptions: Set<string>;
}

const BODY_LIMIT_BYTES = 1024 * 1024;
const IDEMPOTENCY_TTL_MS = 5 * 60_000;

export class RemoteServer {
  private readonly replayBuffer = new ReplayBuffer();
  private readonly coordinator: ApprovalCoordinator;
  private readonly selfStatusPromise: ReturnType<typeof getSelfStatus>;
  private readonly connections = new Set<ClientConnection>();
  private readonly subscribers = new Map<string, Set<ClientConnection>>();
  private readonly sockets = new Set<Socket>();
  private readonly idempotency = new Map<string, IdempotencyEntry>();
  private httpServer: http.Server | null = null;
  private wsServer: WebSocketServer | null = null;
  private url: string | null = null;
  private listening = false;
  private stopPromise: Promise<void> | null = null;

  constructor(private readonly options: RemoteServerOptions) {
    this.selfStatusPromise = getSelfStatus();
    this.coordinator = new ApprovalCoordinator({
      onResolved: (resolution) => this.broadcastApprovalResolved(resolution),
    });
  }

  async start(): Promise<void> {
    if (this.listening) return;
    if (this.httpServer) return;

    const self = await this.selfStatusPromise;
    const server = http.createServer((req, res) => {
      void this.handleHttp(req, res);
    });
    const wsServer = new WebSocketServer({ noServer: true });

    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    server.on("upgrade", (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    });
    server.on("close", () => {
      this.listening = false;
      this.url = null;
      this.options.flag.markStopped();
    });

    const preferredPort = typeof this.options.port === "number" && this.options.port > 0 ? this.options.port : 0;
    try {
      await this.listenOn(server, self.ipv4, preferredPort);
    } catch (error) {
      if (this.isAddrInUse(error) && preferredPort !== 0) {
        console.warn(`[remote] port ${preferredPort} in use, falling back to OS-assigned port`);
        await this.listenOn(server, self.ipv4, 0);
      } else {
        throw error;
      }
    }

    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Remote server failed to resolve a bound TCP port.");
    }

    this.httpServer = server;
    this.wsServer = wsServer;
    this.listening = true;
    this.url = `http://${self.ipv4}:${address.port}`;
    this.options.flag.markRunning();
    this.options.onListening({ url: this.url, ipv4: self.ipv4, port: address.port });
  }

  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;

    this.stopPromise = (async () => {
      const server = this.httpServer;
      const wsServer = this.wsServer;
      this.httpServer = null;
      this.wsServer = null;

      for (const connection of this.connections) {
        connection.ws.close(1001, "server_stop");
      }
      for (const socket of this.sockets) {
        socket.destroy();
      }

      if (wsServer) {
        await new Promise<void>((resolve) => wsServer.close(() => resolve()));
      }
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }

      this.connections.clear();
      this.subscribers.clear();
      this.idempotency.clear();
      this.coordinator.reset();
      for (const sessionPath of this.replayBuffer.stats().perSession.keys()) {
        this.replayBuffer.drop(sessionPath);
      }
      this.options.flag.markStopped();
      this.stopPromise = null;
    })();

    return this.stopPromise;
  }

  publishSessionEvent(event: SessionEvent): void {
    const appended = this.replayBuffer.append(event.sessionPath, event);
    if (appended.seq == null) return;

    const buffered = this.lookupBufferedEvent(event.sessionPath, appended.seq) ?? event;
    this.broadcastToSubscribers(event.sessionPath, {
      type: "session_event",
      sessionPath: event.sessionPath,
      seq: appended.seq,
      event: buffered,
    });
  }

  publishSessionListChanged(workspaceId: string, sessions: unknown[]): void {
    this.broadcastAll({ type: "session_list_changed", workspaceId, sessions });
  }

  publishExtensionUIRequest(request: ExtensionUIRequest): void {
    this.coordinator.register(request);
    this.broadcastAll({
      type: "extension_ui_request",
      requestId: request.requestId,
      sessionPath: request.sessionPath,
      request,
    });
  }

  getStatus(): { listening: boolean; url: string | null; bytesBuffered: number; activeConnections: number } {
    return {
      listening: this.listening,
      url: this.url,
      bytesBuffered: this.replayBuffer.stats().totalBytes,
      activeConnections: this.connections.size,
    };
  }

  /**
   * Route a renderer-originated extension UI response through the same
   * approval coordinator the remote server uses. This preserves the
   * single-resolution invariant when both the desktop renderer and a
   * connected mobile client can answer the same requestId.
   *
   * Returns the outcome so main.ts can decide whether to actually forward
   * the response to the utility process (on `ok: true`) or discard it
   * because another responder already won (on `already_resolved`).
   *
   * Called by main.ts from its `pi:respondToExtensionUI` IPC handler.
   */
  tryResolveFromLocal(requestId: string, response: unknown):
    | { ok: true; decision: ApprovalDecision }
    | { ok: false; reason: "unknown_request" | "already_resolved"; winner?: ResolvedApproval } {
    const decision = this.inferDecision(response);
    const outcome = this.coordinator.tryResolve(requestId, decision, "desktop");
    if (outcome.ok) {
      return { ok: true, decision: outcome.decision };
    }
    return { ok: false, reason: outcome.reason, winner: outcome.winner };
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const segments = url.pathname.split("/").filter(Boolean).map((segment) => decodeURIComponent(segment));

    if (req.method === "GET" && url.pathname === "/api/health") {
      this.sendJson(res, 200, {
        ok: true,
        protocolVersion: PROTOCOL_VERSION,
        serverVersion: this.options.serverVersion,
      });
      return;
    }

    const auth = await this.authenticateHttp(req, res);
    if (!auth) return;

    try {
      if (req.method === "GET" && url.pathname === "/api/workspaces") {
        this.sendJson(res, 200, await this.options.gateway.call("listWorkspaces"));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/sessions") {
        const workspaceId = url.searchParams.get("workspaceId");
        if (!workspaceId) {
          this.sendJson(res, 400, this.errorBody("bad_request", "workspaceId is required."));
          return;
        }
        this.sendJson(res, 200, await this.options.gateway.call("listSessions", workspaceId));
        return;
      }

      if (req.method === "GET" && segments.length === 3 && segments[0] === "api" && segments[1] === "sessions") {
        const session = this.decodeAndValidateSessionPath(segments[2]!);
        if (!session.ok) {
          this.sendJson(res, 400, this.errorBody("invalid_path", session.message));
          return;
        }
        this.sendJson(res, 200, await this.options.gateway.call("openSession", session.canonical));
        return;
      }

      if (req.method === "POST" && segments.length === 4 && segments[0] === "api" && segments[1] === "sessions") {
        const body = await this.readJsonBody(req);
        const action = segments[3]!;
        if (action === "prompt") {
          const parsed = PromptRequestSchema.safeParse(body);
          this.sendJson(res, ...(await this.handleCommandPost(auth.identity.hostname, parsed, async (input) => {
            const session = this.decodeAndValidateSessionPath(segments[2]!);
            if (!session.ok) return { status: 400, body: this.errorBody("invalid_path", session.message) };
            await this.options.gateway.call("prompt", session.canonical, input.text);
            return { status: 200, body: { ok: true } };
          })));
          return;
        }
        if (action === "abort") {
          const parsed = AbortRequestSchema.safeParse(body);
          this.sendJson(res, ...(await this.handleCommandPost(auth.identity.hostname, parsed, async () => {
            const session = this.decodeAndValidateSessionPath(segments[2]!);
            if (!session.ok) return { status: 400, body: this.errorBody("invalid_path", session.message) };
            await this.options.gateway.call("abort", session.canonical);
            return { status: 200, body: { ok: true } };
          })));
          return;
        }
        if (action === "steer") {
          const parsed = SteerRequestSchema.safeParse(body);
          this.sendJson(res, ...(await this.handleCommandPost(auth.identity.hostname, parsed, async (input) => {
            const session = this.decodeAndValidateSessionPath(segments[2]!);
            if (!session.ok) return { status: 400, body: this.errorBody("invalid_path", session.message) };
            await this.options.gateway.call("steer", session.canonical, input.text);
            return { status: 200, body: { ok: true } };
          })));
          return;
        }
      }

      if (
        req.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "extension" &&
        segments[3] === "respond"
      ) {
        const body = await this.readJsonBody(req);
        const parsed = ExtensionUIResponseRequestSchema.safeParse(body);
        this.sendJson(res, ...(await this.handleCommandPost(auth.identity.hostname, parsed, async (input) => {
          return this.handleExtensionResponse(segments[2]!, auth.identity, input);
        })));
        return;
      }

      this.sendJson(res, 404, this.errorBody("not_found", "Route not found."));
    } catch (error) {
      if (error instanceof SyntaxError) {
        this.sendJson(res, 400, this.errorBody("invalid_body", "Request body must be valid JSON."));
        return;
      }
      if (error instanceof Error && error.message.includes("exceeds 1MB")) {
        this.sendJson(res, 413, this.errorBody("body_too_large", error.message));
        return;
      }
      this.sendJson(res, 500, this.errorBody("internal_error", this.errorMessage(error)));
    }
  }

  private async handleUpgrade(req: IncomingMessage, socket: Socket, head: Buffer): Promise<void> {
    if ((req.url ? new URL(req.url, "http://localhost").pathname : "") !== "/api/events") {
      this.writeUpgradeError(socket, 404, this.errorBody("not_found", "Route not found."));
      return;
    }

    const auth = await this.authenticateSocket(req);
    if ("status" in auth) {
      this.writeUpgradeError(socket, auth.status, auth.body);
      return;
    }

    this.wsServer?.handleUpgrade(req, socket, head, (ws) => {
      const connection: ClientConnection = {
        ws,
        identity: auth.identity,
        handshaken: false,
        subscriptions: new Set(),
      };
      this.connections.add(connection);
      ws.on("close", () => this.dropConnection(connection));
      ws.on("message", (data) => void this.handleWsMessage(connection, data));
      this.sendFrame(ws, {
        type: "hello_ack",
        protocolVersion: PROTOCOL_VERSION,
        minSupported: MIN_SUPPORTED_PROTOCOL_VERSION,
        serverName: this.options.serverName,
        serverVersion: this.options.serverVersion,
      });
    });
  }

  private async handleWsMessage(connection: ClientConnection, data: RawData): Promise<void> {
    const text = this.rawDataToString(data);
    if (text == null) {
      this.sendWsError(connection.ws, "bad_frame", "Unsupported WebSocket frame encoding.", 1003);
      return;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      this.sendWsError(connection.ws, "bad_frame", "WebSocket frame must be valid JSON.", 1003);
      return;
    }

    if (!connection.handshaken) {
      const hello = ClientHelloSchema.safeParse(raw);
      if (!hello.success) {
        this.sendWsError(connection.ws, "bad_hello", "Client hello did not match the protocol schema.", 1008);
        return;
      }
      if (hello.data.protocolVersion < MIN_SUPPORTED_PROTOCOL_VERSION) {
        this.sendWsError(
          connection.ws,
          "version_mismatch",
          `Mobile app protocol v${hello.data.protocolVersion} is too old for this desktop (requires >= v${MIN_SUPPORTED_PROTOCOL_VERSION}). Update the mobile app.`,
          1008,
        );
        return;
      }
      if (hello.data.minSupported > PROTOCOL_VERSION) {
        this.sendWsError(
          connection.ws,
          "version_mismatch",
          `Desktop protocol v${PROTOCOL_VERSION} is too old for this mobile app (mobile requires >= v${hello.data.minSupported}). Update the desktop app.`,
          1008,
        );
        return;
      }
      connection.handshaken = true;
      return;
    }

    const frame = ClientFrameSchema.safeParse(raw);
    if (!frame.success) {
      this.sendWsError(connection.ws, "bad_frame", "Client frame did not match the protocol schema.", 1008);
      return;
    }

    switch (frame.data.type) {
      case "subscribe":
        this.handleSubscribe(connection, frame.data);
        return;
      case "unsubscribe": {
        const session = this.decodeAndValidateSessionPath(frame.data.sessionPath);
        if (!session.ok) {
          this.sendFrame(connection.ws, { type: "error", code: "invalid_path", message: session.message });
          return;
        }
        this.removeSubscription(connection, session.canonical);
        return;
      }
      case "ping":
        this.sendFrame(connection.ws, { type: "pong", ts: frame.data.ts });
        return;
      case "hello":
        this.sendWsError(connection.ws, "bad_frame", "Hello has already been received.", 1008);
        return;
    }
  }

  private handleSubscribe(connection: ClientConnection, frame: ClientSubscribe): void {
    const session = this.decodeAndValidateSessionPath(frame.sessionPath);
    if (!session.ok) {
      this.sendFrame(connection.ws, { type: "error", code: "invalid_path", message: session.message });
      return;
    }

    const replay = this.replayBuffer.replay(session.canonical, frame.lastSeq ?? 0);
    if (replay.kind === "resync_required") {
      this.sendFrame(connection.ws, { type: "resync_required", sessionPath: session.canonical, reason: "gap" });
      return;
    }

    for (const entry of replay.events) {
      this.sendFrame(connection.ws, {
        type: "session_event",
        sessionPath: session.canonical,
        seq: entry.seq,
        event: entry.event,
      });
    }
    let subscribers = this.subscribers.get(session.canonical);
    if (!subscribers) {
      subscribers = new Set();
      this.subscribers.set(session.canonical, subscribers);
    }
    subscribers.add(connection);
    connection.subscriptions.add(session.canonical);
  }

  private async authenticateHttp(req: IncomingMessage, res: ServerResponse): Promise<AuthContext | null> {
    const auth = await this.authenticateSocket(req);
    if ("status" in auth) {
      this.sendJson(res, auth.status, auth.body, auth.status === 401);
      return null;
    }
    return auth;
  }

  private async authenticateSocket(req: IncomingMessage): Promise<AuthContext | AuthFailure> {
    const peerIp = this.normalizePeerIp(req.socket.remoteAddress);
    if (!peerIp) {
      return { status: 401, body: this.errorBody("not_trusted_peer", "Peer IP could not be determined.") };
    }

    try {
      const { trusted, identity } = await isPeerSameUser(peerIp);
      if (!trusted || !identity) {
        return { status: 401, body: this.errorBody("not_trusted_peer", "Peer is not trusted.") };
      }
      if (!this.options.registry.isTrusted(identity.hostname)) {
        this.options.onPendingTrust({
          hostname: identity.hostname,
          userLogin: identity.userLogin,
          firstSeenAt: new Date().toISOString(),
        });
        return {
          status: 403,
          body: {
            ...this.errorBody("awaiting_trust", "Device is awaiting desktop trust."),
            hostname: identity.hostname,
          },
        };
      }
      this.options.registry.touch(identity.hostname);
      return { peerIp, identity };
    } catch (error) {
      return { status: 500, body: this.errorBody("auth_unavailable", this.errorMessage(error)) };
    }
  }

  private async handleCommandPost<T extends { idempotencyKey: string }>(
    hostname: string,
    parsed: { success: true; data: T } | { success: false; error: { issues: { message: string }[] } },
    runner: (input: T) => Promise<RouteResult>,
  ): Promise<[number, unknown]> {
    if (!parsed.success) {
      return [400, this.errorBody("invalid_body", parsed.error.issues[0]?.message ?? "Invalid request body.")];
    }

    const result = await this.withIdempotency(hostname, parsed.data.idempotencyKey, async () => {
      try {
        return await runner(parsed.data);
      } catch (error) {
        return { status: 500, body: this.errorBody("internal_error", this.errorMessage(error)) };
      }
    });
    return [result.status, result.body];
  }

  private async handleExtensionResponse(
    requestId: string,
    identity: TailscalePeerIdentity,
    input: ExtensionUIResponseRequest,
  ): Promise<RouteResult> {
    const decision = this.inferDecision(input.response);
    const outcome = this.coordinator.tryResolve(requestId, decision, `mobile:${identity.hostname}`);
    if (!outcome.ok) {
      if (outcome.reason === "unknown_request") {
        return { status: 404, body: this.errorBody("unknown_request", "Unknown extension UI request.") };
      }
      return {
        status: 409,
        body: {
          ...this.errorBody("already_resolved", "Extension UI request was already resolved."),
          winner: outcome.winner,
        },
      };
    }

    await this.options.gateway.call("respondToExtensionUI", requestId, input.response);
    return { status: 200, body: { ok: true, decision } };
  }

  private broadcastApprovalResolved(resolution: ResolvedApproval): void {
    this.broadcastAll({
      type: "approval_resolved",
      requestId: resolution.requestId,
      responder: resolution.responder,
    });
  }

  private broadcastAll(frame: Parameters<typeof ServerFrameSchema.parse>[0]): void {
    for (const connection of this.connections) {
      if (connection.handshaken) this.sendFrame(connection.ws, frame);
    }
  }

  private broadcastToSubscribers(sessionPath: string, frame: Parameters<typeof ServerFrameSchema.parse>[0]): void {
    for (const connection of this.subscribers.get(sessionPath) ?? []) {
      if (connection.handshaken) this.sendFrame(connection.ws, frame);
    }
  }

  private sendFrame(ws: WebSocket, frame: Parameters<typeof ServerFrameSchema.parse>[0]): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(ServerFrameSchema.parse(frame)));
  }

  private sendWsError(ws: WebSocket, code: string, message: string, closeCode: number): void {
    this.sendFrame(ws, { type: "error", code, message });
    ws.close(closeCode, message);
  }

  private sendJson(res: ServerResponse, status: number, body: unknown, closeSocket = false): void {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Connection", "close");
    res.end(JSON.stringify(body), () => {
      if (closeSocket) res.socket?.end();
    });
  }

  private writeUpgradeError(socket: Socket, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    socket.write(
      `HTTP/1.1 ${status} Error\r\nContent-Type: application/json; charset=utf-8\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`,
    );
    socket.destroy();
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      total += buffer.length;
      if (total > BODY_LIMIT_BYTES) {
        throw new Error("Request body exceeds 1MB.");
      }
      chunks.push(buffer);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text.trim()) return {};
    return JSON.parse(text);
  }

  private withIdempotency(keyPrefix: string, idempotencyKey: string, runner: () => Promise<RouteResult>): Promise<RouteResult> {
    const now = Date.now();
    for (const [key, entry] of this.idempotency) {
      if (entry.settled && entry.expiresAt <= now) this.idempotency.delete(key);
    }

    const key = `${keyPrefix}:${idempotencyKey}`;
    const existing = this.idempotency.get(key);
    if (existing && (!existing.settled || existing.expiresAt > now)) {
      return existing.promise;
    }

    const entry: IdempotencyEntry = { promise: Promise.resolve({ status: 500, body: null }), settled: false, expiresAt: Infinity };
    entry.promise = runner().then((result) => {
      entry.settled = true;
      entry.expiresAt = Date.now() + IDEMPOTENCY_TTL_MS;
      return result;
    });
    this.idempotency.set(key, entry);
    return entry.promise;
  }

  private decodeAndValidateSessionPath(encoded: string): { ok: true; canonical: string } | { ok: false; message: string } {
    let decoded: string;
    try {
      const normalized = encoded.replace(/=+$/u, "");
      const buffer = Buffer.from(normalized, "base64url");
      decoded = buffer.toString("utf8");
      if (!decoded || Buffer.from(decoded, "utf8").toString("base64url") !== normalized) {
        return { ok: false, message: "sessionPath is not valid base64url." };
      }
    } catch {
      return { ok: false, message: "sessionPath is not valid base64url." };
    }

    const validated = validateSessionPath(decoded);
    return validated.ok
      ? { ok: true, canonical: validated.canonical }
      : { ok: false, message: validated.reason };
  }

  private inferDecision(response: unknown): ApprovalDecision {
    if (response == null) return "deny";
    if (typeof response === "boolean") return response ? "approve" : "deny";
    if (typeof response === "object") {
      const record = response as Record<string, unknown>;
      if (record.cancelled === true || record.canceled === true) return "deny";
      if (typeof record.confirmed === "boolean") return record.confirmed ? "approve" : "deny";
    }
    return "approve";
  }

  private lookupBufferedEvent(sessionPath: string, seq: number): SessionEvent | null {
    const replay = this.replayBuffer.replay(sessionPath, seq - 1);
    if (replay.kind !== "events") return null;
    return replay.events.find((entry) => entry.seq === seq)?.event ?? null;
  }

  private removeSubscription(connection: ClientConnection, sessionPath: string): void {
    connection.subscriptions.delete(sessionPath);
    const subscribers = this.subscribers.get(sessionPath);
    if (!subscribers) return;
    subscribers.delete(connection);
    if (subscribers.size === 0) this.subscribers.delete(sessionPath);
  }

  private dropConnection(connection: ClientConnection): void {
    for (const sessionPath of connection.subscriptions) {
      this.removeSubscription(connection, sessionPath);
    }
    this.connections.delete(connection);
  }

  private rawDataToString(data: RawData): string | null {
    if (typeof data === "string") return data;
    if (Buffer.isBuffer(data)) return data.toString("utf8");
    if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
    if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
    if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
    return null;
  }

  private listenOn(server: http.Server, ip: string, port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (error: Error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, ip);
    });
  }

  private isAddrInUse(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && error.code === "EADDRINUSE";
  }

  private normalizePeerIp(remoteAddress: string | undefined): string | null {
    if (!remoteAddress) return null;
    return remoteAddress.startsWith("::ffff:") ? remoteAddress.slice(7) : remoteAddress;
  }

  private errorBody(code: string, message: string): { ok: false; code: string; message: string } {
    return { ok: false, code, message };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
