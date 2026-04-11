import assert from "node:assert/strict";
import test from "node:test";
import {
  AbortRequestSchema,
  ClientFrameSchema,
  ClientHelloSchema,
  ClientPingSchema,
  ClientSubscribeSchema,
  ClientUnsubscribeSchema,
  ErrorResponseSchema,
  ExtensionUIResponseRequestSchema,
  OkResponseSchema,
  PromptRequestSchema,
  ServerApprovalResolvedSchema,
  ServerErrorSchema,
  ServerExtensionUIRequestSchema,
  ServerFrameSchema,
  ServerHelloSchema,
  ServerPongSchema,
  ServerResyncRequiredSchema,
  ServerSessionEventSchema,
  ServerSessionListChangedSchema,
  ServerStatusSchema,
  SteerRequestSchema,
} from "../envelope.ts";

interface SchemaCase {
  name: string;
  schema: { safeParse(input: unknown): { success: boolean } };
  valid: unknown;
  invalid: readonly unknown[];
}

function expectValid(schemaName: string, schema: SchemaCase["schema"], value: unknown): void {
  const result = schema.safeParse(value);
  assert.equal(result.success, true, `${schemaName} should accept ${JSON.stringify(value)}`);
}

function expectInvalid(schemaName: string, schema: SchemaCase["schema"], value: unknown): void {
  const result = schema.safeParse(value);
  assert.equal(result.success, false, `${schemaName} should reject ${JSON.stringify(value)}`);
}

const schemaCases: readonly SchemaCase[] = [
  {
    name: "ClientHelloSchema",
    schema: ClientHelloSchema,
    valid: { type: "hello", protocolVersion: 1, minSupported: 1, clientName: "pi-code-mobile", clientVersion: "0.0.1" },
    invalid: [{ type: "hello", protocolVersion: -1, minSupported: 1, clientName: "pi-code-mobile", clientVersion: "0.0.1" }],
  },
  {
    name: "ServerHelloSchema",
    schema: ServerHelloSchema,
    valid: { type: "hello_ack", protocolVersion: 1, minSupported: 1, serverName: "pi-code-desktop", serverVersion: "0.0.1" },
    invalid: [{ type: "hello_ack", protocolVersion: 1, minSupported: 1, serverName: "", serverVersion: 42 }],
  },
  {
    name: "ClientSubscribeSchema",
    schema: ClientSubscribeSchema,
    valid: { type: "subscribe", sessionPath: "workspace/session", lastSeq: 0 },
    invalid: [{ type: "subscribe", sessionPath: "", lastSeq: 0 }],
  },
  {
    name: "ClientUnsubscribeSchema",
    schema: ClientUnsubscribeSchema,
    valid: { type: "unsubscribe", sessionPath: "workspace/session" },
    invalid: [{ type: "unsubscribe", sessionPath: "" }],
  },
  {
    name: "ClientPingSchema",
    schema: ClientPingSchema,
    valid: { type: "ping", ts: 123 },
    invalid: [{ type: "ping", ts: -1 }],
  },
  {
    name: "ServerSessionEventSchema",
    schema: ServerSessionEventSchema,
    valid: { type: "session_event", sessionPath: "workspace/session", seq: 7, event: { type: "status", status: "running" } },
    invalid: [{ type: "session_event", sessionPath: "workspace/session", seq: -1, event: {} }],
  },
  {
    name: "ServerSessionListChangedSchema",
    schema: ServerSessionListChangedSchema,
    valid: { type: "session_list_changed", workspaceId: "workspace-1", sessions: [{ id: "session-1" }] },
    invalid: [{ type: "session_list_changed", workspaceId: "workspace-1", sessions: "not-an-array" }],
  },
  {
    name: "ServerExtensionUIRequestSchema",
    schema: ServerExtensionUIRequestSchema,
    valid: { type: "extension_ui_request", requestId: "req-1", sessionPath: "workspace/session", request: { type: "confirm" } },
    invalid: [{ type: "extension_ui_request", requestId: 1, sessionPath: "workspace/session", request: {} }],
  },
  {
    name: "ServerApprovalResolvedSchema",
    schema: ServerApprovalResolvedSchema,
    valid: { type: "approval_resolved", requestId: "req-1", responder: "mobile:phone" },
    invalid: [{ type: "approval_resolved", requestId: "req-1", responder: 99 }],
  },
  {
    name: "ServerResyncRequiredSchema",
    schema: ServerResyncRequiredSchema,
    valid: { type: "resync_required", sessionPath: "workspace/session", reason: "gap" },
    invalid: [{ type: "resync_required", sessionPath: "workspace/session", reason: "other" }],
  },
  {
    name: "ServerStatusSchema",
    schema: ServerStatusSchema,
    valid: { type: "status", utilityStatus: "ready" },
    invalid: [{ type: "status", utilityStatus: "offline" }],
  },
  {
    name: "ServerPongSchema",
    schema: ServerPongSchema,
    valid: { type: "pong", ts: 123 },
    invalid: [{ type: "pong", ts: 1.5 }],
  },
  {
    name: "ServerErrorSchema",
    schema: ServerErrorSchema,
    valid: { type: "error", code: "version_mismatch", message: "Update the app." },
    invalid: [{ type: "error", code: "version_mismatch", message: 42 }],
  },
  {
    name: "PromptRequestSchema",
    schema: PromptRequestSchema,
    valid: { text: "Write a test.", idempotencyKey: "prompt-1" },
    invalid: [{ text: "", idempotencyKey: "prompt-1" }],
  },
  {
    name: "SteerRequestSchema",
    schema: SteerRequestSchema,
    valid: { text: "Tighten the diff.", idempotencyKey: "steer-1" },
    invalid: [{ text: "Tighten the diff.", idempotencyKey: "" }],
  },
  {
    name: "AbortRequestSchema",
    schema: AbortRequestSchema,
    valid: { idempotencyKey: "abort-1" },
    invalid: [{ idempotencyKey: "" }],
  },
  {
    name: "ExtensionUIResponseRequestSchema",
    schema: ExtensionUIResponseRequestSchema,
    valid: { response: { approved: true }, idempotencyKey: "ui-1" },
    invalid: [{ response: { approved: true }, idempotencyKey: "" }],
  },
  {
    name: "OkResponseSchema",
    schema: OkResponseSchema,
    valid: { ok: true },
    invalid: [{ ok: false }],
  },
  {
    name: "ErrorResponseSchema",
    schema: ErrorResponseSchema,
    valid: { ok: false, code: "bad_request", message: "Missing sessionPath." },
    invalid: [{ ok: true, code: "bad_request", message: "Missing sessionPath." }],
  },
];

for (const schemaCase of schemaCases) {
  test(`${schemaCase.name} parses valid input and rejects invalid input`, () => {
    expectValid(schemaCase.name, schemaCase.schema, schemaCase.valid);
    for (const value of schemaCase.invalid) {
      expectInvalid(schemaCase.name, schemaCase.schema, value);
    }
  });
}

test("ClientFrameSchema accepts hello and rejects unknown frame types", () => {
  expectValid("ClientFrameSchema", ClientFrameSchema, {
    type: "hello",
    protocolVersion: 1,
    minSupported: 1,
    clientName: "pi-code-mobile",
    clientVersion: "0.0.1",
  });
  expectInvalid("ClientFrameSchema", ClientFrameSchema, { type: "nope" });
});

test("ServerFrameSchema accepts session_event and rejects unknown frame types", () => {
  expectValid("ServerFrameSchema", ServerFrameSchema, {
    type: "session_event",
    sessionPath: "workspace/session",
    seq: 3,
    event: { type: "output", text: "hello" },
  });
  expectInvalid("ServerFrameSchema", ServerFrameSchema, { type: "nope" });
});
