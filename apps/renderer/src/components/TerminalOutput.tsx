import { memo, useMemo } from "react";
import { parseAnsi } from "../lib/ansi";

interface TerminalOutputProps {
  text: string;
}

export const TerminalOutput = memo(function TerminalOutput({ text }: TerminalOutputProps) {
  const segments = useMemo(() => parseAnsi(text), [text]);

  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950">
      <pre className="min-w-max p-3 font-mono text-sm leading-6 text-zinc-100">
        {segments.length > 0 ? (
          segments.map((segment, index) => (
            <span key={`${index}-${segment.text.slice(0, 12)}`} className={segment.style}>
              {segment.text}
            </span>
          ))
        ) : (
          <span className="text-zinc-500">(no output)</span>
        )}
      </pre>
    </div>
  );
});
