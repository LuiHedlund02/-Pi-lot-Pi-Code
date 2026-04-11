import { useEffect, useRef } from "react";
import { useUiStore } from "../stores/ui-store";

interface KeyboardShortcutsOptions {
  onSend?: () => void;
  onAbort?: () => void;
  onNewSession?: () => void;
  onTogglePreview?: () => void;
  onToggleInspectMode?: () => void;
  onSettings?: () => void;
}

export function useKeyboardShortcuts(options: KeyboardShortcutsOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;

      if (modifier && event.key === "Enter") {
        event.preventDefault();
        optionsRef.current.onSend?.();
        return;
      }

      if (event.key === "Escape") {
        optionsRef.current.onAbort?.();
        return;
      }

      if (modifier && event.key.toLowerCase() === "n") {
        event.preventDefault();
        optionsRef.current.onNewSession?.();
        return;
      }

      if (modifier && event.key.toLowerCase() === "b") {
        event.preventDefault();
        useUiStore.getState().toggleSidebar();
        return;
      }

      if (modifier && event.key.toLowerCase() === "p") {
        event.preventDefault();
        optionsRef.current.onTogglePreview?.();
        return;
      }

      if (modifier && event.shiftKey && event.key.toLowerCase() === "i") {
        event.preventDefault();
        optionsRef.current.onToggleInspectMode?.();
        return;
      }

      if (modifier && event.key === ",") {
        event.preventDefault();
        optionsRef.current.onSettings?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);
}
