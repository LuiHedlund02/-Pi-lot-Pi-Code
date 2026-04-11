import assert from "node:assert/strict";
import test from "node:test";
import { normalizeEvent } from "./event-normalizer";

const sessionPath = "/tmp/session";

test("suppresses message_start and message_end for toolResult messages", () => {
  const message = {
    id: "msg-tool",
    role: "toolResult",
    toolCallId: "tool-1",
    toolName: "read",
    content: "file contents",
  };

  assert.equal(normalizeEvent({ type: "message_start", message }, sessionPath), null);
  assert.equal(normalizeEvent({ type: "message_end", message }, sessionPath), null);
});

test("suppresses message_update for toolResult messages with assistantMessageEvent", () => {
  const event = {
    type: "message_update",
    message: {
      id: "msg-tool",
      role: "toolResult",
      toolCallId: "tool-1",
      toolName: "read",
    },
    assistantMessageEvent: {
      type: "text_delta",
      delta: "partial file contents",
    },
  };

  assert.equal(normalizeEvent(event, sessionPath), null);
});

test("suppresses fallback message_update for toolResult messages", () => {
  const event = {
    type: "message_update",
    message: {
      id: "msg-tool",
      role: "toolResult",
      toolCallId: "tool-1",
      toolName: "read",
    },
    delta: "partial file contents",
  };

  assert.equal(normalizeEvent(event, sessionPath), null);
});

test("keeps tool_execution_end normalized as tool_end", () => {
  const normalized = normalizeEvent({
    type: "tool_execution_end",
    toolCallId: "tool-1",
    toolName: "read",
    result: { content: "file contents" },
    isError: false,
  }, sessionPath);

  assert.deepEqual(normalized, {
    type: "tool_end",
    sessionPath,
    toolCallId: "tool-1",
    toolName: "read",
    result: { content: "file contents" },
    isError: false,
    details: { content: "file contents" },
  });
});

test("keeps normal assistant message events normalized", () => {
  const message = {
    id: "msg-assistant",
    role: "assistant",
    content: "hello",
  };

  assert.deepEqual(normalizeEvent({ type: "message_start", message }, sessionPath), {
    type: "message_start",
    sessionPath,
    messageId: "msg-assistant",
    role: "assistant",
  });

  assert.deepEqual(normalizeEvent({
    type: "message_update",
    message,
    assistantMessageEvent: { type: "text_delta", delta: " world" },
  }, sessionPath), {
    type: "message_delta",
    sessionPath,
    messageId: "msg-assistant",
    textDelta: " world",
  });

  assert.deepEqual(normalizeEvent({ type: "message_end", message }, sessionPath), {
    type: "message_end",
    sessionPath,
    messageId: "msg-assistant",
    message: {
      id: "msg-assistant",
      role: "assistant",
      text: "hello",
      thinking: undefined,
      images: undefined,
      timestamp: undefined,
    },
  });
});
