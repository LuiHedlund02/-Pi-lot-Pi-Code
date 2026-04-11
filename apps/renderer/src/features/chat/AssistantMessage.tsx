import { memo } from "react";
import { ChatMarkdown } from "../../components/ChatMarkdown";
import { ThinkingBlock } from "./ThinkingBlock";
import { StreamingCursor } from "./StreamingCursor";

interface AssistantMessageProps {
  id: string;
  text: string;
  thinking?: string;
  isStreaming: boolean;
  streamingText: string;
  streamingThinking: string;
  suppressStreamingText?: boolean;
}

export const AssistantMessage = memo(function AssistantMessage({
  id,
  text,
  thinking,
  isStreaming,
  streamingText,
  streamingThinking,
  suppressStreamingText = false,
}: AssistantMessageProps) {
  const displayText = isStreaming
    ? (suppressStreamingText && !text ? text : (streamingText || text))
    : text;
  const displayThinking = isStreaming ? streamingThinking || thinking : thinking;
  const hasText = displayText.trim().length > 0;

  return (
    <div className="space-y-3.5 text-sm leading-7 text-foreground">
      {displayThinking ? <ThinkingBlock isStreaming={isStreaming && !hasText} text={displayThinking} /> : null}

      {hasText ? (
        <div id={id} className="space-y-2.5">
          <ChatMarkdown isStreaming={isStreaming} text={displayText} />
          {isStreaming ? <StreamingCursor /> : null}
        </div>
      ) : isStreaming && !displayThinking ? (
        <div className="text-sm text-muted-foreground">
          Thinking…
          <StreamingCursor />
        </div>
      ) : (
        <div id={id} className="sr-only" />
      )}
    </div>
  );
});
