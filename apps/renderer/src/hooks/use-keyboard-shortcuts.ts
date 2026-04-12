import { useEffect, useRef } from "react";
import { useUiStore } from "../stores/ui-store";

interface KeyboardShortcutsOptions {
  onSend?: () => void;
  onAbort?: () => void;
  onNewSession?: () => void;
  onTogglePreview?: () => void;
  onToggleInspectMode?: () => void;
  onToggleCommandPalette?: () => void;
  onSettings?: () => void;
}

export function useKeyboardShortcuts(options: KeyboardShortcutsOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }

      const modifier = event.metaKey || event.ctrlKey;

      if (modifier && event.key === "Enter" && optionsRef.current.onSend) {
        const uiState = useUiStore.getState();
        if (uiState.commandPaletteOpen || uiState.settingsOpen || uiState.extensionDialogOpen) {
          return;
        }

        event.preventDefault();
        optionsRef.current.onSend();
        return;
      }

      if (event.key === "Escape") {
        const uiState = useUiStore.getState();
        if (uiState.commandPaletteOpen) {
          event.preventDefault();
          uiState.setCommandPaletteOpen(false);
          return;
        }

        if (uiState.settingsOpen || uiState.extensionDialogOpen) {
          return;
        }

        optionsRef.current.onAbort?.();
        return;
      }

      const uiState = useUiStore.getState();
      if (uiState.settingsOpen || uiState.extensionDialogOpen) {
        return;
      }

      if (uiState.commandPaletteOpen) {
        if (modifier && event.key.toLowerCase() === "k" && optionsRef.current.onToggleCommandPalette) {
          event.preventDefault();
          optionsRef.current.onToggleCommandPalette();
        }
        return;
      }

      if (modifier && event.key.toLowerCase() === "n" && optionsRef.current.onNewSession) {
        event.preventDefault();
        optionsRef.current.onNewSession();
        return;
      }

      if (modifier && event.key.toLowerCase() === "b") {
        event.preventDefault();
        useUiStore.getState().toggleSidebar();
        return;
      }

      if (modifier && event.key.toLowerCase() === "p" && optionsRef.current.onTogglePreview) {
        event.preventDefault();
        optionsRef.current.onTogglePreview();
        return;
      }

      if (modifier && event.key.toLowerCase() === "k" && optionsRef.current.onToggleCommandPalette) {
        event.preventDefault();
        optionsRef.current.onToggleCommandPalette();
        return;
      }

      if (modifier && event.shiftKey && event.key.toLowerCase() === "i" && optionsRef.current.onToggleInspectMode) {
        event.preventDefault();
        optionsRef.current.onToggleInspectMode();
        return;
      }

      if (modifier && event.key === "," && optionsRef.current.onSettings) {
        event.preventDefault();
        optionsRef.current.onSettings();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);
}
