import type { SessionEvent } from "../api/types";

export interface RenderedEvent {
  id: string;
  seq: number;
  kind: "assistant_message" | "tool" | "status" | "error" | "cost" | "system";
  text: string;
  ts: number;
}

function makeEventId(seq: number, suffix: string): string {
  return `${seq}:${suffix}`;
}

export function reduceEvents(events: Array<{ seq: number; event: unknown }>): RenderedEvent[] {
  const rendered: RenderedEvent[] = [];

  const pushRendered = (entry: RenderedEvent) => {
    rendered.push(entry);
  };

  for (const item of events) {
    const event = item.event as SessionEvent;
    const ts = item.seq;

    switch (event.type) {
      case "status":
        pushRendered({
          id: makeEventId(item.seq, "status"),
          seq: item.seq,
          kind: event.status === "error" ? "error" : "status",
          text: event.status === "error" && event.error ? `Session error: ${event.error}` : `Session is ${event.status}`,
          ts,
        });
        break;
      case "turn_start":
        pushRendered({
          id: makeEventId(item.seq, "turn_start"),
          seq: item.seq,
          kind: "system",
          text: "—— turn start ——",
          ts,
        });
        break;
      case "turn_end":
        pushRendered({
          id: makeEventId(item.seq, "turn_end"),
          seq: item.seq,
          kind: "system",
          text: "—— turn end ——",
          ts,
        });
        break;
      case "message_start":
        pushRendered({
          id: makeEventId(item.seq, `message:${event.messageId}`),
          seq: item.seq,
          kind: "assistant_message",
          text: "Assistant:",
          ts,
        });
        break;
      case "message_delta": {
        const last = rendered[rendered.length - 1];
        if (last && last.kind === "assistant_message") {
          last.text += event.textDelta;
        } else {
          pushRendered({
            id: makeEventId(item.seq, `message:${event.messageId}:delta`),
            seq: item.seq,
            kind: "assistant_message",
            text: event.textDelta,
            ts,
          });
        }
        break;
      }
      case "message_end": {
        const fullText = event.message.text.trim();
        if (!fullText) {
          break;
        }
        const last = rendered[rendered.length - 1];
        if (last && last.kind === "assistant_message") {
          last.text = fullText;
        } else {
          pushRendered({
            id: makeEventId(item.seq, `message:${event.messageId}:end`),
            seq: item.seq,
            kind: "assistant_message",
            text: fullText,
            ts,
          });
        }
        break;
      }
      case "tool_start":
        pushRendered({
          id: makeEventId(item.seq, `tool:${event.toolCallId}:start`),
          seq: item.seq,
          kind: "tool",
          text: `→ ${event.toolName}`,
          ts,
        });
        break;
      case "tool_end":
        pushRendered({
          id: makeEventId(item.seq, `tool:${event.toolCallId}:end`),
          seq: item.seq,
          kind: "tool",
          text: `← ${event.toolName} ${event.isError ? "error" : "ok"}`,
          ts,
        });
        break;
      case "cost_update":
      case "queue_update":
      case "tool_update":
        break;
      case "error":
        pushRendered({
          id: makeEventId(item.seq, "error"),
          seq: item.seq,
          kind: "error",
          text: event.error,
          ts,
        });
        break;
      case "compaction_start":
        pushRendered({
          id: makeEventId(item.seq, "compaction_start"),
          seq: item.seq,
          kind: "system",
          text: `Compaction started: ${event.reason}`,
          ts,
        });
        break;
      case "compaction_end":
        pushRendered({
          id: makeEventId(item.seq, "compaction_end"),
          seq: item.seq,
          kind: "system",
          text: event.aborted ? "Compaction cancelled" : "Compaction finished",
          ts,
        });
        break;
    }
  }

  return rendered;
}
