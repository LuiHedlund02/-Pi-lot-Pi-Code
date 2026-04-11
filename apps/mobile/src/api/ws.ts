import {
  MIN_SUPPORTED_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  ServerFrameSchema,
  type SessionEvent,
} from "./types";
import { RestError, encodeSessionPath, fetchWorkspaces } from "./rest";

export type WsConnectionState = "idle" | "connecting" | "handshaking" | "ready" | "reconnecting" | "fatal";

export interface WsClient {
  readonly state: WsConnectionState;
  connect(baseUrl: string): void;
  disconnect(): void;
  subscribe(sessionPath: string, lastSeq: number): void;
  unsubscribe(sessionPath: string): void;
  onState(cb: (state: WsConnectionState, detail?: { error?: string }) => void): () => void;
  onSessionEvent(cb: (sessionPath: string, seq: number, event: unknown) => void): () => void;
  onExtensionUIRequest(cb: (request: { requestId: string; sessionPath: string; request: unknown }) => void): () => void;
  onApprovalResolved(cb: (resolution: { requestId: string; responder: string }) => void): () => void;
  onResyncRequired(cb: (sessionPath: string) => void): () => void;
  onSessionListChanged(cb: (workspaceId: string, sessions: unknown[]) => void): () => void;
}

type StateListener = (state: WsConnectionState, detail?: { error?: string }) => void;
type SessionEventListener = (sessionPath: string, seq: number, event: unknown) => void;
type ExtensionListener = (request: { requestId: string; sessionPath: string; request: unknown }) => void;
type ApprovalListener = (resolution: { requestId: string; responder: string }) => void;
type ResyncListener = (sessionPath: string) => void;
type SessionListListener = (workspaceId: string, sessions: unknown[]) => void;

function buildWsUrl(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/api/events";
  url.search = "";
  url.hash = "";
  return url.toString();
}

function getErrorMessage(error: unknown): string {
  if (error instanceof RestError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function getEventMessage(event: unknown): string | undefined {
  if (event && typeof event === "object" && "message" in event) {
    const message = (event as { message?: unknown }).message;
    return typeof message === "string" ? message : undefined;
  }
  return undefined;
}

function parseCloseReason(reason: string, lastError?: string): { fatal: boolean; message: string } {
  const detail = [reason, lastError].filter(Boolean).join(" ").trim();
  if (/401|not_trusted_peer/i.test(detail)) {
    return {
      fatal: true,
      message: "This phone isn't on the same Tailscale user as your desktop.",
    };
  }
  if (/403|awaiting_trust/i.test(detail)) {
    return {
      fatal: false,
      message: "Awaiting approval on the desktop. Open Settings → Mobile on Pi Code and trust this device.",
    };
  }
  return { fatal: false, message: detail || "Connection lost." };
}

export function createWsClient(): WsClient {
  let state: WsConnectionState = "idle";
  let desiredBaseUrl: string | null = null;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempt = 0;
  let manualDisconnect = false;
  let connectNonce = 0;
  let handshaken = false;
  let lastSocketError: string | undefined;

  const subscriptions = new Set<string>();
  const lastSeqBySession = new Map<string, number>();

  const stateListeners = new Set<StateListener>();
  const sessionEventListeners = new Set<SessionEventListener>();
  const extensionListeners = new Set<ExtensionListener>();
  const approvalListeners = new Set<ApprovalListener>();
  const resyncListeners = new Set<ResyncListener>();
  const sessionListListeners = new Set<SessionListListener>();

  const emitState = (next: WsConnectionState, detail?: { error?: string }) => {
    state = next;
    for (const listener of stateListeners) {
      listener(next, detail);
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const cleanupSocket = () => {
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close();
      } catch {
        // Ignore close errors during cleanup.
      }
      socket = null;
    }
    handshaken = false;
  };

  const sendFrame = (frame: unknown) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify(frame));
  };

  const resendSubscriptions = () => {
    for (const sessionPath of subscriptions) {
      sendFrame({
        type: "subscribe",
        sessionPath: encodeSessionPath(sessionPath),
        lastSeq: lastSeqBySession.get(sessionPath) ?? 0,
      });
    }
  };

  const scheduleReconnect = (error?: string) => {
    if (manualDisconnect || !desiredBaseUrl) {
      emitState("idle");
      return;
    }
    clearReconnectTimer();
    reconnectAttempt += 1;
    const delay = Math.min(1000 * 2 ** Math.max(reconnectAttempt - 1, 0), 30_000);
    emitState("reconnecting", error ? { error } : undefined);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void attemptConnect();
    }, delay);
  };

  const handleSessionEvent = (sessionPath: string, seq: number, event: unknown) => {
    const previousSeq = lastSeqBySession.get(sessionPath) ?? 0;
    if (seq > previousSeq) {
      lastSeqBySession.set(sessionPath, seq);
    }
    for (const listener of sessionEventListeners) {
      listener(sessionPath, seq, event);
    }
  };

  const handleServerFrame = (frame: ReturnType<typeof ServerFrameSchema.parse>) => {
    switch (frame.type) {
      case "hello_ack": {
        // Handshake invariant: both sides advertise a supported version range.
        // If those ranges do not overlap, fail fast with a fatal, actionable
        // message instead of reconnecting forever on an impossible pairing.
        if (frame.protocolVersion < MIN_SUPPORTED_PROTOCOL_VERSION) {
          cleanupSocket();
          emitState("fatal", { error: "Desktop is running an older Pi Code. Update the desktop app." });
          return;
        }
        if (frame.minSupported > PROTOCOL_VERSION) {
          cleanupSocket();
          emitState("fatal", { error: "Mobile app is older than the desktop. Update the mobile app." });
          return;
        }

        sendFrame({
          type: "hello",
          protocolVersion: PROTOCOL_VERSION,
          minSupported: MIN_SUPPORTED_PROTOCOL_VERSION,
          clientName: "pi-code-mobile",
          clientVersion: "0.0.1",
        });
        handshaken = true;
        reconnectAttempt = 0;
        emitState("ready");
        resendSubscriptions();
        return;
      }
      case "session_event":
        handleSessionEvent(frame.sessionPath, frame.seq, frame.event as SessionEvent);
        return;
      case "extension_ui_request":
        for (const listener of extensionListeners) {
          listener({
            requestId: frame.requestId,
            sessionPath: frame.sessionPath,
            request: frame.request,
          });
        }
        return;
      case "approval_resolved":
        for (const listener of approvalListeners) {
          listener({ requestId: frame.requestId, responder: frame.responder });
        }
        return;
      case "resync_required":
        for (const listener of resyncListeners) {
          listener(frame.sessionPath);
        }
        return;
      case "session_list_changed":
        for (const listener of sessionListListeners) {
          listener(frame.workspaceId, frame.sessions);
        }
        return;
      case "status":
      case "pong":
        return;
      case "error":
        if (frame.code === "version_mismatch") {
          cleanupSocket();
          emitState("fatal", { error: frame.message });
          return;
        }
        lastSocketError = frame.message;
        console.warn(`[ws] server error ${frame.code}: ${frame.message}`);
        return;
    }
  };

  const attemptConnect = async () => {
    if (manualDisconnect || !desiredBaseUrl) {
      emitState("idle");
      return;
    }

    const nonce = ++connectNonce;
    cleanupSocket();
    lastSocketError = undefined;
    emitState("connecting");

    try {
      await fetchWorkspaces(desiredBaseUrl);
    } catch (error) {
      if (nonce !== connectNonce || manualDisconnect) {
        return;
      }
      if (error instanceof RestError && error.status === 401) {
        emitState("fatal", { error: error.message });
        return;
      }
      scheduleReconnect(getErrorMessage(error));
      return;
    }

    if (nonce !== connectNonce || manualDisconnect || !desiredBaseUrl) {
      return;
    }

    const nextSocket = new WebSocket(buildWsUrl(desiredBaseUrl));
    socket = nextSocket;

    nextSocket.onopen = () => {
      if (socket !== nextSocket || manualDisconnect) {
        return;
      }
      emitState("handshaking");
    };

    nextSocket.onmessage = (event) => {
      const payload = typeof event.data === "string" ? event.data : null;
      if (!payload) {
        console.warn("[ws] dropping non-text frame from server");
        return;
      }

      let raw: unknown;
      try {
        raw = JSON.parse(payload) as unknown;
      } catch (error) {
        console.warn("[ws] dropping invalid JSON frame", error);
        return;
      }

      const parsed = ServerFrameSchema.safeParse(raw);
      if (!parsed.success) {
        console.warn("[ws] dropping frame that failed schema validation", parsed.error.flatten());
        return;
      }

      handleServerFrame(parsed.data);
    };

    nextSocket.onerror = (event) => {
      lastSocketError = getEventMessage(event);
    };

    nextSocket.onclose = (event) => {
      if (socket === nextSocket) {
        socket = null;
      }
      handshaken = false;
      if (manualDisconnect || nonce !== connectNonce) {
        emitState("idle");
        return;
      }
      const parsed = parseCloseReason(event.reason, lastSocketError);
      if (parsed.fatal) {
        emitState("fatal", { error: parsed.message });
        return;
      }
      scheduleReconnect(parsed.message);
    };
  };

  return {
    get state() {
      return state;
    },
    connect(baseUrl: string) {
      manualDisconnect = false;
      const normalized = baseUrl.replace(/\/+$/u, "");
      if (desiredBaseUrl === normalized && (state === "connecting" || state === "handshaking" || state === "ready" || state === "reconnecting")) {
        return;
      }
      desiredBaseUrl = normalized;
      reconnectAttempt = 0;
      clearReconnectTimer();
      void attemptConnect();
    },
    disconnect() {
      manualDisconnect = true;
      desiredBaseUrl = null;
      connectNonce += 1;
      clearReconnectTimer();
      cleanupSocket();
      emitState("idle");
    },
    subscribe(sessionPath: string, lastSeq: number) {
      subscriptions.add(sessionPath);
      const previousSeq = lastSeqBySession.get(sessionPath) ?? 0;
      lastSeqBySession.set(sessionPath, Math.max(previousSeq, lastSeq));
      if (state === "ready" && handshaken) {
        sendFrame({
          type: "subscribe",
          sessionPath: encodeSessionPath(sessionPath),
          lastSeq: lastSeqBySession.get(sessionPath) ?? 0,
        });
      }
    },
    unsubscribe(sessionPath: string) {
      subscriptions.delete(sessionPath);
      if (state === "ready" && handshaken) {
        sendFrame({ type: "unsubscribe", sessionPath: encodeSessionPath(sessionPath) });
      }
    },
    onState(cb) {
      stateListeners.add(cb);
      return () => {
        stateListeners.delete(cb);
      };
    },
    onSessionEvent(cb) {
      sessionEventListeners.add(cb);
      return () => {
        sessionEventListeners.delete(cb);
      };
    },
    onExtensionUIRequest(cb) {
      extensionListeners.add(cb);
      return () => {
        extensionListeners.delete(cb);
      };
    },
    onApprovalResolved(cb) {
      approvalListeners.add(cb);
      return () => {
        approvalListeners.delete(cb);
      };
    },
    onResyncRequired(cb) {
      resyncListeners.add(cb);
      return () => {
        resyncListeners.delete(cb);
      };
    },
    onSessionListChanged(cb) {
      sessionListListeners.add(cb);
      return () => {
        sessionListListeners.delete(cb);
      };
    },
  };
}
