interface StreamingCursorProps {
  className?: string;
}

export function StreamingCursor({ className = "" }: StreamingCursorProps) {
  return (
    <span aria-hidden="true" className={`ml-0.5 inline-block align-middle text-primary animate-caret-blink ${className}`.trim()}>
      |
    </span>
  );
}
