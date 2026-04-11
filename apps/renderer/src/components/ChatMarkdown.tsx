import { memo, useMemo } from "react";
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";

const SHORT_FENCE_MAX_CHARS = 60;
const COMPACT_FENCE_MAX_CHARS = 180;
const COMPACT_FENCE_MAX_LINES = 3;

interface ChatMarkdownProps {
  text: string;
  isStreaming?: boolean;
  className?: string;
}

export const ChatMarkdown = memo(function ChatMarkdown({
  text,
  isStreaming = false,
  className = "chat-prose space-y-4 text-sm leading-[1.9] text-foreground/[.88]",
}: ChatMarkdownProps) {
  const markdownComponents = useMemo<Components>(
    () => ({
      a: ({ children, href }) => (
        <a className="text-primary underline decoration-primary/30 underline-offset-[3px] transition-colors hover:decoration-primary/70" href={href} rel="noreferrer" target="_blank">
          {children}
        </a>
      ),
      blockquote: ({ children }) => (
        <blockquote className="border-l-2 border-muted-foreground/20 pl-4 text-foreground/60 italic [&>p]:before:content-none">
          {children}
        </blockquote>
      ),
      code: ({ children, className }) => (
        <code
          className={[
            "rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[0.9em] text-foreground/80 break-words",
            className,
          ].filter(Boolean).join(" ")}
        >
          {children}
        </code>
      ),
      h1: ({ children }) => (
        <h1 className="mt-2 text-base font-semibold tracking-tight text-foreground">{children}</h1>
      ),
      h2: ({ children }) => (
        <h2 className="mt-1.5 text-[0.94rem] font-semibold tracking-tight text-foreground">{children}</h2>
      ),
      h3: ({ children }) => (
        <h3 className="mt-1 text-sm font-semibold text-foreground/95">{children}</h3>
      ),
      h4: ({ children }) => (
        <h4 className="text-sm font-medium text-foreground/90">{children}</h4>
      ),
      hr: () => (
        <hr className="my-1 border-t border-border/40" />
      ),
      li: ({ children, ...props }) => (
        <li {...props}>
          <div className="space-y-1">{children}</div>
        </li>
      ),
      ol: ({ children, className, ...props }) => (
        <ol
          className={[
            "list-decimal space-y-2 pl-6 marker:text-muted-foreground/50 marker:text-[0.85em]",
            className,
          ].filter(Boolean).join(" ")}
          {...props}
        >
          {children}
        </ol>
      ),
      p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
      pre: ({ children }) => {
        const codeChild = Array.isArray(children) ? children[0] : children;
        const codeProps = typeof codeChild === "object" && codeChild && "props" in codeChild
          ? (codeChild as any).props
          : null;
        const codeClassName = codeProps?.className as string | undefined;
        const match = /language-([\w-]+)/.exec(codeClassName || "");
        const language = match?.[1];
        const value = String(codeProps?.children ?? "").replace(/\n$/, "");
        const lineCount = value.length > 0 ? value.split(/\r?\n/).length : 1;
        const isShortPlainFence = !language && lineCount === 1 && value.length <= SHORT_FENCE_MAX_CHARS;
        const isCompactPlainFence = !language
          && lineCount <= COMPACT_FENCE_MAX_LINES
          && value.length <= COMPACT_FENCE_MAX_CHARS;

        if (isShortPlainFence) {
          return (
            <code className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[0.925em] break-words">
              {value}
            </code>
          );
        }

        if (isCompactPlainFence) {
          return (
            <pre className="my-1 overflow-x-auto border-l-2 border-muted-foreground/15 bg-muted/12 pl-3 pr-2 py-1.5 rounded-r">
              <code className="whitespace-pre-wrap break-words font-mono text-[0.925em] leading-relaxed text-foreground/90">
                {value}
              </code>
            </pre>
          );
        }

        return <CodeBlock code={value} isStreaming={isStreaming} language={language} showLineNumbers />;
      },
      ul: ({ children, className, ...props }) => (
        <ul
          className={[
            "list-disc space-y-2 pl-6 marker:text-muted-foreground/40",
            className,
          ].filter(Boolean).join(" ")}
          {...props}
        >
          {children}
        </ul>
      ),
    }),
    [isStreaming],
  );

  return (
    <div className={className}>
      <ReactMarkdown components={markdownComponents} remarkPlugins={[remarkGfm]}>
        {text}
      </ReactMarkdown>
    </div>
  );
}, (prev, next) => (
  prev.text === next.text
  && prev.isStreaming === next.isStreaming
  && prev.className === next.className
));
