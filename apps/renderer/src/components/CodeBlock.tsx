import { Check, Copy } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { type BundledLanguage, type BundledTheme } from "shiki";
import { LRUCache } from "../lib/lru-cache";

interface CodeBlockProps {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  isStreaming?: boolean;
}

const SHIKI_THEME: BundledTheme = "github-dark-default";
const MAX_HIGHLIGHT_CACHE_ENTRIES = 300;
const MAX_HIGHLIGHT_CACHE_MEMORY_BYTES = 30 * 1024 * 1024;
const MAX_HIGHLIGHT_CODE_CHARS = 40_000;
const MAX_HIGHLIGHT_LINE_COUNT = 800;
const highlightedCodeCache = new LRUCache<string>(
  MAX_HIGHLIGHT_CACHE_ENTRIES,
  MAX_HIGHLIGHT_CACHE_MEMORY_BYTES,
);

const LANG_ALIASES: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  jsx: "jsx",
  tsx: "tsx",
  py: "python",
  rb: "ruby",
  sh: "bash",
  shell: "bash",
  yml: "yaml",
  md: "markdown",
  rs: "rust",
  cs: "csharp",
  cpp: "cpp",
  cc: "cpp",
  h: "c",
  txt: "plaintext",
  text: "plaintext",
  plain: "plaintext",
};

let shikiModulePromise: Promise<typeof import("shiki")> | null = null;

function getShikiModule() {
  if (!shikiModulePromise) {
    shikiModulePromise = import("shiki");
  }

  return shikiModulePromise;
}

function normalizeLanguage(language?: string): string | null {
  if (!language) {
    return null;
  }

  const normalized = (LANG_ALIASES[language.toLowerCase().trim().replace(/^\./, "")] ??
    language.toLowerCase().trim().replace(/^\./, "")) as string;

  return normalized === "plaintext" ? null : normalized;
}

function countLines(text: string): number {
  if (text.length === 0) {
    return 1;
  }

  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lines += 1;
    }
  }
  return lines;
}

function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createHighlightCacheKey(code: string, language: string): string {
  return `${fnv1a32(code).toString(36)}:${code.length}:${language}:${SHIKI_THEME}`;
}

function estimateHighlightedSize(html: string, code: string): number {
  return Math.max(html.length * 2, code.length * 3);
}

function shouldHighlight(code: string, language: string | null, isStreaming: boolean): language is string {
  if (!language || isStreaming) {
    return false;
  }

  if (code.length > MAX_HIGHLIGHT_CODE_CHARS) {
    return false;
  }

  if (countLines(code) > MAX_HIGHLIGHT_LINE_COUNT) {
    return false;
  }

  return true;
}

export const CodeBlock = memo(function CodeBlock({
  code,
  language,
  showLineNumbers = false,
  isStreaming = false,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [highlightedHtml, setHighlightedHtml] = useState<string | null>(null);
  const lines = useMemo(() => (code.length > 0 ? code.split(/\r?\n/) : [""]), [code]);
  const normalizedLanguage = useMemo(() => normalizeLanguage(language), [language]);
  const canHighlight = shouldHighlight(code, normalizedLanguage, isStreaming);
  const cacheKey = useMemo(
    () => (canHighlight ? createHighlightCacheKey(code, normalizedLanguage) : null),
    [canHighlight, code, normalizedLanguage],
  );
  const cachedHighlightedHtml = useMemo(
    () => (cacheKey ? highlightedCodeCache.get(cacheKey) : null),
    [cacheKey],
  );
  const renderedHighlightedHtml = cachedHighlightedHtml ?? highlightedHtml;

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setCopied(false);
    }, 1500);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [copied]);

  useEffect(() => {
    if (!canHighlight || !cacheKey) {
      setHighlightedHtml(null);
      return;
    }

    if (cachedHighlightedHtml) {
      setHighlightedHtml(cachedHighlightedHtml);
      return;
    }

    setHighlightedHtml(null);
    let cancelled = false;

    void getShikiModule()
      .then(async ({ bundledLanguages, codeToHtml }) => {
        if (!(normalizedLanguage in bundledLanguages)) {
          return null;
        }

        return codeToHtml(code, {
          lang: normalizedLanguage as BundledLanguage,
          theme: SHIKI_THEME,
        });
      })
      .then((html) => {
        if (cancelled || !html) {
          return;
        }

        highlightedCodeCache.set(cacheKey, html, estimateHighlightedSize(html, code));
        setHighlightedHtml(html);
      })
      .catch(() => {
        if (!cancelled) {
          setHighlightedHtml(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, cachedHighlightedHtml, canHighlight, code, normalizedLanguage]);

  const handleCopy = async () => {
    if (!navigator.clipboard) {
      return;
    }

    await navigator.clipboard.writeText(code);
    setCopied(true);
  };

  return (
    <div className="group relative my-4 overflow-hidden rounded-lg border border-border/70 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-border/40 bg-[#161b22] px-3 py-1.5">
        <span className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground/70">{language ?? "text"}</span>
        <button
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus:opacity-100 group-hover:opacity-100"
          onClick={() => {
            void handleCopy();
          }}
          type="button"
        >
          {copied ? (
            <>
              <Check className="size-3" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3" />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="overflow-x-auto">
        {renderedHighlightedHtml ? (
          <div
            className="shiki-container text-sm leading-6"
            data-line-numbers={showLineNumbers ? "true" : undefined}
            dangerouslySetInnerHTML={{ __html: renderedHighlightedHtml }}
          />
        ) : (
          <div className="flex text-sm leading-6">
            {showLineNumbers ? (
              <div className="select-none border-r border-border/30 px-3 py-3 text-right text-muted-foreground/50">
                {lines.map((_, index) => (
                  <div key={`line-${index + 1}`}>{index + 1}</div>
                ))}
              </div>
            ) : null}
            <pre className="min-w-max flex-1 p-3 font-mono text-foreground">
              <code data-language={language}>{code || " "}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
});
