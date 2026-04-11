import type { TimelineNode } from "@picode/shared";

export type TimelineGroup =
  | { type: "user"; key: string; node: Extract<TimelineNode, { type: "user" }> }
  | { type: "response"; key: string; nodes: TimelineNode[]; userTimestamp?: string };

const ASSISTANT_CHARS_PER_LINE_FALLBACK = 72;
const USER_CHARS_PER_LINE_FALLBACK = 56;
const USER_LINE_HEIGHT_PX = 22;
const ASSISTANT_LINE_HEIGHT_PX = 22;
const ASSISTANT_BASE_HEIGHT_PX = 48;
const USER_BASE_HEIGHT_PX = 92;
const USER_BUBBLE_WIDTH_RATIO = 0.8;
const USER_BUBBLE_HORIZONTAL_PADDING_PX = 32;
const ASSISTANT_HORIZONTAL_PADDING_PX = 8;
const USER_AVG_CHAR_WIDTH_PX = 8.4;
const ASSISTANT_AVG_CHAR_WIDTH_PX = 7.2;

function estimateWrappedLineCount(text: string, charsPerLine: number): number {
  if (text.length === 0) return 1;

  let lines = 0;
  let currentLineLength = 0;

  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lines += Math.max(1, Math.ceil(currentLineLength / charsPerLine));
      currentLineLength = 0;
      continue;
    }
    currentLineLength += 1;
  }

  lines += Math.max(1, Math.ceil(currentLineLength / charsPerLine));
  return lines;
}

function estimateCharsPerLineForAssistant(timelineWidthPx: number | null): number {
  if (!timelineWidthPx || timelineWidthPx <= 0) {
    return ASSISTANT_CHARS_PER_LINE_FALLBACK;
  }

  const textWidthPx = Math.max(timelineWidthPx - ASSISTANT_HORIZONTAL_PADDING_PX, 0);
  return Math.max(20, Math.floor(textWidthPx / ASSISTANT_AVG_CHAR_WIDTH_PX));
}

function estimateCharsPerLineForUser(timelineWidthPx: number | null): number {
  if (!timelineWidthPx || timelineWidthPx <= 0) {
    return USER_CHARS_PER_LINE_FALLBACK;
  }

  const bubbleWidthPx = timelineWidthPx * USER_BUBBLE_WIDTH_RATIO;
  const textWidthPx = Math.max(bubbleWidthPx - USER_BUBBLE_HORIZONTAL_PADDING_PX, 0);
  return Math.max(4, Math.floor(textWidthPx / USER_AVG_CHAR_WIDTH_PX));
}

function estimateAssistantBlockHeight(text: string, thinking: string | undefined, timelineWidthPx: number | null): number {
  const charsPerLine = estimateCharsPerLineForAssistant(timelineWidthPx);
  const textLines = estimateWrappedLineCount(text, charsPerLine);
  const thinkingLines = thinking ? estimateWrappedLineCount(thinking, charsPerLine) : 0;
  return ASSISTANT_BASE_HEIGHT_PX + (textLines + thinkingLines) * ASSISTANT_LINE_HEIGHT_PX;
}

function estimateUserBlockHeight(text: string, imageCount: number, timelineWidthPx: number | null): number {
  const charsPerLine = estimateCharsPerLineForUser(timelineWidthPx);
  const textLines = estimateWrappedLineCount(text, charsPerLine);
  const imageRows = imageCount > 0 ? Math.ceil(imageCount / 2) : 0;
  return USER_BASE_HEIGHT_PX + textLines * USER_LINE_HEIGHT_PX + imageRows * 220;
}

export function deriveTimelineGroups(nodes: TimelineNode[]): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  let currentResponse: TimelineNode[] = [];
  let lastUserTimestamp: string | undefined;
  let responseIndex = 0;

  const flushResponse = () => {
    if (currentResponse.length > 0) {
      groups.push({
        type: "response",
        key: `resp-${responseIndex}`,
        nodes: currentResponse,
        userTimestamp: lastUserTimestamp,
      });
      responseIndex += 1;
    }
    currentResponse = [];
  };

  for (const node of nodes) {
    if (node.type === "user") {
      flushResponse();
      lastUserTimestamp = node.timestamp;
      groups.push({ type: "user", key: `user-${node.id}`, node });
      continue;
    }

    if (
      node.type === "assistant"
      || node.type === "thinking"
      || node.type === "system"
      || node.type === "tool_call"
      || node.type === "tool_result"
      || node.type === "turn_start"
      || node.type === "turn_end"
    ) {
      currentResponse.push(node);
      continue;
    }
  }

  flushResponse();
  return groups;
}

export function estimateTimelineGroupHeight(group: TimelineGroup, timelineWidthPx: number | null): number {
  if (group.type === "user") {
    return estimateUserBlockHeight(group.node.text, group.node.images?.length ?? 0, timelineWidthPx);
  }

  let height = 24;
  let toolCount = 0;

  for (const node of group.nodes) {
    if (node.type === "assistant") {
      height += estimateAssistantBlockHeight(node.text, node.thinking, timelineWidthPx);
      continue;
    }

    if (node.type === "thinking" || node.type === "system") {
      height += 52 + estimateWrappedLineCount(node.text, estimateCharsPerLineForAssistant(timelineWidthPx)) * 18;
      continue;
    }

    if (node.type === "tool_call" || node.type === "tool_result") {
      toolCount += 1;
    }
  }

  if (toolCount > 0) {
    height += 56 + toolCount * 28;
  }

  return Math.max(height, 96);
}
