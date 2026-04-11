import { z } from "zod";

/**
 * Wire envelope shapes for the desktop ↔ mobile remote protocol.
 *
 * Design notes:
 * - HTTP carries commands (low frequency, request/response).
 * - WebSocket carries server→client events (high frequency, streaming).
 * - Every WS event has a monotonic per-session `seq` so a reconnecting client
 *   can request replay of missed events from a bounded server-side buffer.
 *   If `lastSeq` is older than the buffer floor, the server tells the client
 *   to fetch a fresh snapshot via HTTP.
 * - Schemas are zod, not bare TypeScript, because the JSON wire boundary
 *   erases type safety. Validating on decode catches drift between desktop
 *   and mobile builds before it becomes "weird bug from six weeks ago".
 *
 * The `SessionEvent` payload itself is intentionally `z.unknown()` here:
 * the canonical type lives in `@picode/shared/session-types` and changes
 * frequently as the SDK evolves. We keep the wire envelope stable and
 * trust the inner SessionEvent shape via TypeScript at the consumer end.
 */

// ── Hello / handshake ────────────────────────────────────────────────────────

export const ClientHelloSchema = z.object({
  type: z.literal("hello"),
  protocolVersion: z.number().int().nonnegative(),
  minSupported: z.number().int().nonnegative(),
  clientName: z.string().min(1).max(64),
  clientVersion: z.string().min(1).max(32),
});
export type ClientHello = z.infer<typeof ClientHelloSchema>;

export const ServerHelloSchema = z.object({
  type: z.literal("hello_ack"),
  protocolVersion: z.number().int().nonnegative(),
  minSupported: z.number().int().nonnegative(),
  serverName: z.string(),
  serverVersion: z.string(),
});
export type ServerHello = z.infer<typeof ServerHelloSchema>;

// ── Client → server WebSocket frames ─────────────────────────────────────────

export const ClientSubscribeSchema = z.object({
  type: z.literal("subscribe"),
  sessionPath: z.string().min(1),
  /** Last seq the client has already applied; server replays from seq+1. */
  lastSeq: z.number().int().nonnegative().optional(),
});
export type ClientSubscribe = z.infer<typeof ClientSubscribeSchema>;

export const ClientUnsubscribeSchema = z.object({
  type: z.literal("unsubscribe"),
  sessionPath: z.string().min(1),
});
export type ClientUnsubscribe = z.infer<typeof ClientUnsubscribeSchema>;

export const ClientPingSchema = z.object({
  type: z.literal("ping"),
  ts: z.number().int().nonnegative(),
});
export type ClientPing = z.infer<typeof ClientPingSchema>;

export const ClientFrameSchema = z.discriminatedUnion("type", [
  ClientHelloSchema,
  ClientSubscribeSchema,
  ClientUnsubscribeSchema,
  ClientPingSchema,
]);
export type ClientFrame = z.infer<typeof ClientFrameSchema>;

// ── Server → client WebSocket frames ─────────────────────────────────────────

/**
 * A session event with its monotonic sequence number. The actual `event`
 * payload is the existing `SessionEvent` from `@picode/shared/session-types`,
 * untouched. This envelope adds only ordering metadata.
 */
export const ServerSessionEventSchema = z.object({
  type: z.literal("session_event"),
  sessionPath: z.string(),
  seq: z.number().int().nonnegative(),
  event: z.unknown(),
});
export type ServerSessionEvent = z.infer<typeof ServerSessionEventSchema>;

export const ServerSessionListChangedSchema = z.object({
  type: z.literal("session_list_changed"),
  workspaceId: z.string(),
  sessions: z.array(z.unknown()),
});
export type ServerSessionListChanged = z.infer<typeof ServerSessionListChangedSchema>;

/**
 * An extension UI request that the agent has surfaced and that any connected
 * UI (desktop renderer, mobile app) may answer. The first valid response
 * wins; later responses are silently no-op'd by the gateway.
 */
export const ServerExtensionUIRequestSchema = z.object({
  type: z.literal("extension_ui_request"),
  requestId: z.string(),
  sessionPath: z.string(),
  request: z.unknown(),
});
export type ServerExtensionUIRequest = z.infer<typeof ServerExtensionUIRequestSchema>;

/**
 * Broadcast when an extension UI request has been resolved (by any UI).
 * Other UIs use this to dismiss their dialogs and avoid duplicate prompts.
 */
export const ServerApprovalResolvedSchema = z.object({
  type: z.literal("approval_resolved"),
  requestId: z.string(),
  responder: z.string(),
});
export type ServerApprovalResolved = z.infer<typeof ServerApprovalResolvedSchema>;

/**
 * Sent when the client's `lastSeq` is older than the server's replay buffer
 * floor and the server cannot fill the gap. Client must fetch a fresh
 * snapshot via the HTTP API and then resume the WS stream.
 */
export const ServerResyncRequiredSchema = z.object({
  type: z.literal("resync_required"),
  sessionPath: z.string(),
  reason: z.enum(["gap", "epoch_changed"]),
});
export type ServerResyncRequired = z.infer<typeof ServerResyncRequiredSchema>;

export const ServerStatusSchema = z.object({
  type: z.literal("status"),
  utilityStatus: z.enum(["ready", "restarting", "crashed"]),
});
export type ServerStatus = z.infer<typeof ServerStatusSchema>;

export const ServerPongSchema = z.object({
  type: z.literal("pong"),
  ts: z.number().int().nonnegative(),
});
export type ServerPong = z.infer<typeof ServerPongSchema>;

export const ServerErrorSchema = z.object({
  type: z.literal("error"),
  code: z.string(),
  message: z.string(),
});
export type ServerError = z.infer<typeof ServerErrorSchema>;

export const ServerFrameSchema = z.discriminatedUnion("type", [
  ServerHelloSchema,
  ServerSessionEventSchema,
  ServerSessionListChangedSchema,
  ServerExtensionUIRequestSchema,
  ServerApprovalResolvedSchema,
  ServerResyncRequiredSchema,
  ServerStatusSchema,
  ServerPongSchema,
  ServerErrorSchema,
]);
export type ServerFrame = z.infer<typeof ServerFrameSchema>;

// ── HTTP request bodies ──────────────────────────────────────────────────────

export const PromptRequestSchema = z.object({
  text: z.string().min(1).max(64 * 1024),
  idempotencyKey: z.string().min(1).max(64),
});
export type PromptRequest = z.infer<typeof PromptRequestSchema>;

export const SteerRequestSchema = z.object({
  text: z.string().min(1).max(16 * 1024),
  idempotencyKey: z.string().min(1).max(64),
});
export type SteerRequest = z.infer<typeof SteerRequestSchema>;

export const AbortRequestSchema = z.object({
  idempotencyKey: z.string().min(1).max(64),
});
export type AbortRequest = z.infer<typeof AbortRequestSchema>;

export const ExtensionUIResponseRequestSchema = z.object({
  /** Arbitrary response payload — shape depends on the request type. */
  response: z.unknown(),
  idempotencyKey: z.string().min(1).max(64),
});
export type ExtensionUIResponseRequest = z.infer<typeof ExtensionUIResponseRequestSchema>;

// ── HTTP response bodies ─────────────────────────────────────────────────────

export const OkResponseSchema = z.object({
  ok: z.literal(true),
});
export type OkResponse = z.infer<typeof OkResponseSchema>;

export const ErrorResponseSchema = z.object({
  ok: z.literal(false),
  code: z.string(),
  message: z.string(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
