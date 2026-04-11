import type { SessionEvent, TimelineMessage, ToolDetails } from "@picode/shared";

function generateId(): string {
  return `id_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function extractMessageId(message: unknown): string {
  const record = asRecord(message);
  return typeof record?.id === "string" && record.id ? record.id : generateId();
}

function extractMessageRole(message: unknown): "user" | "assistant" | "system" | "toolResult" {
  const record = asRecord(message);
  if (
    record?.role === "user"
    || record?.role === "assistant"
    || record?.role === "system"
    || record?.role === "toolResult"
  ) {
    return record.role;
  }

  return "assistant";
}

function extractTextParts(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => extractTextParts(item));
  }

  const record = asRecord(value);
  if (!record) {
    return [];
  }

  const parts: string[] = [];
  if (typeof record.text === "string") {
    parts.push(record.text);
  }

  if (typeof record.content === "string") {
    parts.push(record.content);
  } else if (Array.isArray(record.content)) {
    parts.push(...record.content.flatMap((item) => extractTextParts(item)));
  }

  if (record.type === "text" && typeof record.value === "string") {
    parts.push(record.value);
  }

  return parts;
}

function extractThinkingParts(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => extractThinkingParts(item));
  }

  const record = asRecord(value);
  if (!record) {
    return [];
  }

  const parts: string[] = [];
  if (typeof record.thinking === "string") {
    parts.push(record.thinking);
  }

  if (typeof record.reasoning === "string") {
    parts.push(record.reasoning);
  }

  if (record.type === "thinking" && typeof record.text === "string") {
    parts.push(record.text);
  }

  if (Array.isArray(record.content)) {
    for (const item of record.content) {
      const itemRecord = asRecord(item);
      if (itemRecord?.type === "thinking" && typeof itemRecord.text === "string") {
        parts.push(itemRecord.text);
      }
    }
  }

  return parts;
}

function extractImages(message: unknown): string[] | undefined {
  const record = asRecord(message);
  const content = record?.content;
  if (!Array.isArray(content)) {
    return undefined;
  }

  const images = content.flatMap((part) => {
    const partRecord = asRecord(part);
    if (!partRecord || partRecord.type !== "image") {
      return [];
    }

    if (typeof partRecord.url === "string") {
      return [partRecord.url];
    }

    if (typeof partRecord.data === "string") {
      return [partRecord.data];
    }

    return [];
  });

  return images.length > 0 ? images : undefined;
}

function toTimelineMessage(message: unknown): TimelineMessage {
  const role = extractMessageRole(message);
  return {
    id: extractMessageId(message),
    role: role === "toolResult" ? "assistant" : role,
    text: extractTextParts(message).join(""),
    thinking: extractThinkingParts(message).join("" ) || undefined,
    images: extractImages(message),
    timestamp: typeof asRecord(message)?.timestamp === "string" ? (asRecord(message)?.timestamp as string) : undefined,
  };
}

function extractDelta(event: unknown): { textDelta: string; thinkingDelta?: string } {
  const record = asRecord(event);
  const textCandidates = [
    record?.delta,
    record?.text,
    record?.textDelta,
    asRecord(record?.delta)?.text,
    asRecord(record?.content)?.text,
    asRecord(record?.contentDelta)?.text,
  ];
  const thinkingCandidates = [
    record?.thinking,
    record?.thinkingDelta,
    record?.reasoning,
    asRecord(record?.delta)?.thinking,
    asRecord(record?.delta)?.reasoning,
  ];

  const textDelta = textCandidates.flatMap((value) => extractTextParts(value)).join("");
  const thinkingDelta = thinkingCandidates.flatMap((value) => extractThinkingParts(value)).join("");

  return {
    textDelta,
    thinkingDelta: thinkingDelta || undefined,
  };
}

function extractToolDetails(result: unknown): ToolDetails | undefined {
  const record = asRecord(result);
  const detailsRecord = asRecord(record?.details);
  if (detailsRecord && Object.keys(detailsRecord).length > 0) {
    return detailsRecord as ToolDetails;
  }

  const bareRecord = asRecord(result);
  if (bareRecord && Object.keys(bareRecord).length > 0) {
    return bareRecord as ToolDetails;
  }

  return undefined;
}

/**
 * Trim messages arrays inside subagent partialResult/result to prevent IPC payload bloat.
 * Keeps last N messages per result item.
 */
function trimSubagentPayload(value: unknown, maxMessages = 5): unknown {
  const record = asRecord(value);
  if (!record) return value;

  const details = asRecord(record.details);
  const resultsSource = details ?? record;
  if (!Array.isArray(resultsSource?.results)) return value;

  // Clone and trim messages in each result
  const trimmedResults = (resultsSource.results as unknown[]).map((item) => {
    const r = asRecord(item);
    if (!r) return item;
    if (!Array.isArray(r.messages) || r.messages.length <= maxMessages) return item;
    return { ...r, messages: r.messages.slice(-maxMessages) };
  });

  if (details) {
    return { ...record, details: { ...details, results: trimmedResults } };
  }
  return { ...record, results: trimmedResults };
}

export function normalizeEvent(event: any, sessionPath: string): SessionEvent | null {
  if (!event || typeof event !== "object" || typeof event.type !== "string") {
    return null;
  }

  switch (event.type) {
    case "agent_start":
      return { type: "status", sessionPath, status: "running" };

    case "agent_end":
      return { type: "status", sessionPath, status: "idle" };

    case "turn_start":
      return { type: "turn_start", sessionPath };

    case "turn_end":
      return { type: "turn_end", sessionPath };

    case "message_start": {
      const role = extractMessageRole(event.message);
      if (role === "user" || role === "toolResult") {
        return null;
      }

      return {
        type: "message_start",
        sessionPath,
        messageId: extractMessageId(event.message),
        role: "assistant",
      };
    }

    case "message_update": {
      const role = extractMessageRole(event.message);
      if (role === "toolResult") {
        return null;
      }

      const assistantEvent = asRecord(event.assistantMessageEvent);
      if (!assistantEvent || typeof assistantEvent.type !== "string") {
        // Fallback: no assistantMessageEvent, try old-style delta extraction
        // but only if there's actual text content
        const delta = extractDelta(event);
        if (!delta.textDelta && !delta.thinkingDelta) return null;
        return {
          type: "message_delta",
          sessionPath,
          messageId: extractMessageId(event.message),
          textDelta: delta.textDelta,
          thinkingDelta: delta.thinkingDelta,
        };
      }

      const messageId = extractMessageId(event.message);

      switch (assistantEvent.type) {
        case "text_delta": {
          const delta = typeof assistantEvent.delta === "string" ? assistantEvent.delta : "";
          if (!delta) return null;
          return {
            type: "message_delta",
            sessionPath,
            messageId,
            textDelta: delta,
          };
        }

        case "thinking_delta": {
          const delta = typeof assistantEvent.delta === "string" ? assistantEvent.delta : "";
          if (!delta) return null;
          return {
            type: "message_delta",
            sessionPath,
            messageId,
            textDelta: "",
            thinkingDelta: delta,
          };
        }

        // Tool call events — suppress, do NOT emit as text
        case "toolcall_start":
        case "toolcall_delta":
        case "toolcall_end":
        // Lifecycle markers — suppress
        case "start":
        case "text_start":
        case "text_end":
        case "thinking_start":
        case "thinking_end":
        case "done":
        case "error":
          return null;

        default:
          return null;
      }
    }

    case "message_end": {
      const role = extractMessageRole(event.message);
      if (role === "user" || role === "toolResult") {
        return null;
      }

      return {
        type: "message_end",
        sessionPath,
        messageId: extractMessageId(event.message),
        message: toTimelineMessage(event.message),
      };
    }

    case "tool_execution_start":
      return {
        type: "tool_start",
        sessionPath,
        toolCallId: typeof event.toolCallId === "string" ? event.toolCallId : generateId(),
        toolName: typeof event.toolName === "string" ? event.toolName : "unknown",
        args: event.args,
      };

    case "tool_execution_update": {
      // tool_execution_update does NOT have toolName — detect subagent from partialResult shape
      const pr = event.partialResult;
      const prRecord = asRecord(pr);
      const prDetails = asRecord(prRecord?.details);
      const hasSubagentShape = Array.isArray(prDetails?.results) || Array.isArray(prRecord?.results);
      const trimmed = hasSubagentShape ? trimSubagentPayload(pr) : pr;


      return {
        type: "tool_update",
        sessionPath,
        toolCallId: typeof event.toolCallId === "string" ? event.toolCallId : generateId(),
        partialResult: trimmed,
      };
    }

    case "tool_execution_end": {
      const isSubagent = typeof event.toolName === "string" && event.toolName.toLowerCase() === "subagent";
      const trimmedResult = isSubagent ? trimSubagentPayload(event.result) : event.result;
      const details = extractToolDetails(trimmedResult);


      return {
        type: "tool_end",
        sessionPath,
        toolCallId: typeof event.toolCallId === "string" ? event.toolCallId : generateId(),
        toolName: typeof event.toolName === "string" ? event.toolName : "unknown",
        result: trimmedResult,
        isError: Boolean(event.isError),
        details,
      };
    }

    case "queue_update":
      return {
        type: "queue_update",
        sessionPath,
        steering: Array.isArray(event.steering) ? event.steering.filter((item: unknown): item is string => typeof item === "string") : [],
        followUp: Array.isArray(event.followUp) ? event.followUp.filter((item: unknown): item is string => typeof item === "string") : [],
      };

    case "compaction_start":
      return {
        type: "compaction_start",
        sessionPath,
        reason: typeof event.reason === "string" ? event.reason : "manual",
      };

    case "compaction_end":
      return {
        type: "compaction_end",
        sessionPath,
        aborted: Boolean(event.aborted),
      };

    default:
      return null;
  }
}
