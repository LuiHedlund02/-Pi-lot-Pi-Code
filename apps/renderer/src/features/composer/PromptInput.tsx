import { useEffect, useRef, type KeyboardEventHandler, type TextareaHTMLAttributes } from "react";

interface PromptInputProps {
  value: string;
  disabled?: boolean;
  focusRequestKey?: number;
  onChange: (value: string) => void;
  onSend: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>;
  textareaProps?: Pick<
    TextareaHTMLAttributes<HTMLTextAreaElement>,
    "role" | "aria-expanded" | "aria-controls" | "aria-activedescendant" | "aria-autocomplete"
  >;
}

export function PromptInput({
  value,
  disabled,
  focusRequestKey,
  onChange,
  onSend,
  onKeyDown,
  textareaProps,
}: PromptInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }

    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    if (!focusRequestKey || disabled) {
      return;
    }

    textareaRef.current?.focus();
  }, [disabled, focusRequestKey]);

  return (
    <textarea
      ref={textareaRef}
      className="min-h-[40px] max-h-[200px] w-full resize-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
      disabled={disabled}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) {
          return;
        }

        const modifier = event.metaKey || event.ctrlKey;
        if (modifier && event.key === "Enter") {
          event.preventDefault();
          onSend();
        }
      }}
      placeholder="Type a message, or / for workflows…"
      rows={1}
      value={value}
      {...textareaProps}
    />
  );
}
