import assert from "node:assert/strict";
import test from "node:test";
import { AgentHost } from "./agent-host";

function createHost() {
  return new AgentHost({
    onEvent: () => {},
    onExtensionUIRequest: () => {},
    onSessionListChanged: () => {},
    onWorkspaceListChanged: () => {},
  });
}

test("historical assistant messages do not flatten tool payload fields into assistant text", () => {
  const host = createHost() as any;
  const timeline = host.buildTimelineFromMessages([
    {
      role: "assistant",
      content: {
        stdout: "SECRET STDOUT",
        stderr: "SECRET STDERR",
        result: "SECRET RESULT",
        message: "SECRET MESSAGE",
      },
    },
  ]);

  assert.equal(timeline.length, 0);
});

test("historical assistant text remains, while tool calls/results stay in tool nodes", () => {
  const host = createHost() as any;
  const timeline = host.buildTimelineFromMessages([
    {
      role: "assistant",
      content: [
        { type: "text", text: "I checked the file." },
        { type: "toolCall", id: "tool-1", name: "read", arguments: JSON.stringify({ path: "README.md" }) },
      ],
    },
    {
      role: "toolResult",
      toolCallId: "tool-1",
      toolName: "read",
      result: { content: "file contents here" },
      isError: false,
    },
  ]);

  assert.equal(timeline.length, 3);
  assert.deepEqual(
    timeline.map((node: { type: string }) => node.type),
    ["tool_call", "assistant", "tool_result"],
  );

  const assistantNode = timeline.find((node: { type: string }) => node.type === "assistant");
  assert.ok(assistantNode);
  assert.equal((assistantNode as { text: string }).text, "I checked the file.");

  const toolNode = timeline.find((node: { type: string }) => node.type === "tool_result");
  assert.ok(toolNode);
  assert.equal((toolNode as { type: string }).type, "tool_result");
});

test("historical bash tool output stays out of assistant text", () => {
  const host = createHost() as any;
  const timeline = host.buildTimelineFromMessages([
    {
      role: "assistant",
      content: {
        output: "npm test output",
      },
    },
    {
      role: "toolResult",
      toolCallId: "tool-2",
      toolName: "bash",
      result: { stdout: "npm test output", stderr: "" },
      isError: false,
    },
  ]);

  assert.equal(timeline.some((node: { type: string }) => node.type === "assistant"), false);
  assert.equal(timeline.some((node: { type: string }) => node.type === "tool_result"), true);
});
