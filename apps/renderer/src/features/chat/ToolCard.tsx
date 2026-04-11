import type { ToolDetails } from "@picode/shared";
import { BashCard } from "./cards/BashCard";
import { EditCard } from "./cards/EditCard";
import { FindGrepCard } from "./cards/FindGrepCard";
import { GenericCard } from "./cards/GenericCard";
import { ReadCard } from "./cards/ReadCard";
import { SubagentCard } from "./cards/SubagentCard";
import { WriteCard } from "./cards/WriteCard";

interface ToolCardProps {
  toolCallId: string;
  toolName: string;
  args: unknown;
  partialResult?: unknown;
  result?: unknown;
  isError?: boolean;
  details?: ToolDetails;
}

export function ToolCard({ toolCallId, toolName, args, partialResult, result, isError = false, details }: ToolCardProps) {
  const normalizedToolName = toolName.toLowerCase();

  if (normalizedToolName === "edit") {
    return <EditCard toolCallId={toolCallId} args={args} details={details} isError={isError} result={result} />;
  }

  if (normalizedToolName === "write") {
    return <WriteCard toolCallId={toolCallId} args={args} details={details} isError={isError} result={result} />;
  }

  if (normalizedToolName === "bash") {
    return (
      <BashCard
        toolCallId={toolCallId}
        args={args}
        details={details}
        isError={isError}
        partialResult={partialResult}
        result={result}
      />
    );
  }

  if (normalizedToolName === "read") {
    return <ReadCard toolCallId={toolCallId} args={args} details={details} result={result} />;
  }

  if (["find", "grep", "ls"].includes(normalizedToolName)) {
    return <FindGrepCard toolCallId={toolCallId} toolName={toolName} args={args} details={details} result={result} />;
  }

  if (normalizedToolName === "subagent") {
    return (
      <SubagentCard
        toolCallId={toolCallId}
        args={args}
        partialResult={partialResult}
        result={result}
        details={details}
        isError={isError}
      />
    );
  }

  return <GenericCard toolCallId={toolCallId} args={args} details={details} isError={isError} result={result} toolName={toolName} />;
}
