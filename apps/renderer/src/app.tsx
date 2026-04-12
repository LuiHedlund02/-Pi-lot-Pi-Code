import type { AppSettings } from "@picode/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { EmptyState } from "./components/EmptyState";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoadingScreen } from "./components/LoadingScreen";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { ToastContainer } from "./components/ToastContainer";
import { TopBar } from "./components/TopBar";
import { ChatView } from "./features/chat/ChatView";
import { CommandPalette } from "./features/commands/CommandPalette";
import { ExtensionDialog } from "./features/extension-ui/ExtensionDialog";
import { PreviewPanel } from "./features/preview/PreviewPanel";
import { SettingsDialog } from "./features/settings/SettingsDialog";
import { WelcomeScreen } from "./features/welcome/WelcomeScreen";
import { useIpcEvents } from "./hooks/use-ipc-events";
import { useKeyboardShortcuts } from "./hooks/use-keyboard-shortcuts";
import { usePreviewStore } from "./stores/preview-store";
import { useSessionStore } from "./stores/session-store";
import { useSettingsStore } from "./stores/settings-store";
import { useUiStore } from "./stores/ui-store";
import { useWorkspaceStore } from "./stores/workspace-store";

function AppShell() {
  const [initializing, setInitializing] = useState(true);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const sidebarWidth = useUiStore((s) => s.sidebarWidth);
  const previewOpen = usePreviewStore((s) => s.isOpen);
  const previewUrl = usePreviewStore((s) => s.url);
  const previewUrlSource = usePreviewStore((s) => s.urlSource);
  const previewUrlWorkspaceId = usePreviewStore((s) => s.urlWorkspaceId);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const workspaceLoading = useWorkspaceStore((s) => s.loading);
  const previewAutoDetect = useSettingsStore((s) => s.settings.previewAutoDetect ?? true);
  const activeWorkspaceCwd = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.cwd ?? null,
    [activeWorkspaceId, workspaces],
  );

  useIpcEvents();

  // Stable callbacks using getState() — never cause re-renders
  const handleNewSession = useCallback(() => {
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;
    if (!workspaceId) {
      return;
    }

    void useSessionStore.getState().createSession(workspaceId);
  }, []);
  const handleSettings = useCallback(() => {
    useUiStore.getState().setSettingsOpen(true);
  }, []);
  const handleTogglePreview = useCallback(() => {
    usePreviewStore.getState().togglePreview();
  }, []);
  const handleToggleCommandPalette = useCallback(() => {
    const { extensionDialogOpen, settingsOpen } = useUiStore.getState();
    if (extensionDialogOpen || settingsOpen || workspaces.length === 0) {
      return;
    }

    useUiStore.getState().toggleCommandPalette();
  }, [workspaces.length]);

  useKeyboardShortcuts({
    onNewSession: handleNewSession,
    onTogglePreview: handleTogglePreview,
    onToggleCommandPalette: workspaces.length > 0 ? handleToggleCommandPalette : undefined,
    onSettings: handleSettings,
  });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const ss = useSettingsStore.getState();
        await Promise.all([ss.loadSettings(), ss.loadProviders(), ss.loadModels()]);

        const preloadPath = await api.getPreviewPreloadPath();
        usePreviewStore.getState().setPreloadPath(preloadPath);

        const { settings } = useSettingsStore.getState();
        usePreviewStore.setState({
          isOpen: settings.previewOpen ?? false,
          url: settings.previewUrl ?? "",
          urlSource: settings.previewUrlSource ?? null,
          urlWorkspaceId: settings.previewUrlWorkspaceId ?? null,
          previewStatus: settings.previewOpen
            ? (settings.previewUrl ? "loading" : "closed")
            : "closed",
          lastError: null,
        });

        await useWorkspaceStore.getState().loadWorkspaces();

        const { workspaces } = useWorkspaceStore.getState();
        const initialWorkspaceId = settings.lastWorkspaceId && workspaces.some((workspace) => workspace.id === settings.lastWorkspaceId)
          ? settings.lastWorkspaceId
          : workspaces[0]?.id ?? null;

        if (initialWorkspaceId) {
          useWorkspaceStore.getState().ensureExpanded(initialWorkspaceId);
          useWorkspaceStore.getState().setActiveWorkspace(initialWorkspaceId);
        }

        if (settings.lastSessionPath && initialWorkspaceId) {
          try {
            await useSessionStore.getState().openSession(initialWorkspaceId, settings.lastSessionPath);
          } catch (error) {
            console.error("Failed to restore last session:", error);
          }
        }

        if (initialWorkspaceId) {
          void useSessionStore.getState().ensureWorkspaceSessionsLoaded(initialWorkspaceId).catch((error) => {
            console.error("Failed to load workspace sessions:", error);
          });
        }
      } catch (err) {
        console.error("Init failed:", err);
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (initializing) {
      return;
    }

    const currentSettings = useSettingsStore.getState().settings;
    const patch: Partial<AppSettings> = {};

    if ((currentSettings.previewOpen ?? false) !== previewOpen) {
      patch.previewOpen = previewOpen;
    }

    if ((currentSettings.previewUrl ?? "") !== previewUrl) {
      patch.previewUrl = previewUrl || undefined;
    }

    if ((currentSettings.previewUrlSource ?? undefined) !== (previewUrlSource ?? undefined)) {
      patch.previewUrlSource = previewUrlSource ?? undefined;
    }

    if ((currentSettings.previewUrlWorkspaceId ?? undefined) !== (previewUrlWorkspaceId ?? undefined)) {
      patch.previewUrlWorkspaceId = previewUrlWorkspaceId ?? undefined;
    }

    if (Object.keys(patch).length === 0) {
      return;
    }

    void useSettingsStore.getState().updateSettings(patch).catch((error) => {
      console.error("Failed to persist preview settings:", error);
    });
  }, [initializing, previewOpen, previewUrl, previewUrlSource, previewUrlWorkspaceId]);

  useEffect(() => {
    if (initializing || !previewOpen || !previewAutoDetect || !activeWorkspaceCwd || !activeWorkspaceId) {
      return;
    }

    const shouldDetect = !previewUrl || (previewUrlSource === "detected" && previewUrlWorkspaceId !== activeWorkspaceId);
    if (!shouldDetect) {
      return;
    }

    void usePreviewStore.getState().detectServer(activeWorkspaceCwd, activeWorkspaceId);
  }, [
    activeWorkspaceCwd,
    activeWorkspaceId,
    initializing,
    previewAutoDetect,
    previewOpen,
    previewUrl,
    previewUrlSource,
    previewUrlWorkspaceId,
  ]);

  useEffect(() => {
    if (workspaces.length === 0) {
      useUiStore.getState().setCommandPaletteOpen(false);
    }
  }, [workspaces.length]);

  if (initializing || (workspaceLoading && workspaces.length === 0)) return <LoadingScreen />;

  if (workspaces.length === 0) {
    return (
      <div className="relative h-screen overflow-hidden bg-background text-foreground">
        <WelcomeScreen />
        <ToastContainer />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      {sidebarOpen ? (
        <Sidebar width={sidebarWidth} onResize={(width) => useUiStore.getState().setSidebarWidth(width)} />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex min-h-0 flex-1">
          <div className={`flex min-w-0 min-h-0 flex-col ${previewOpen ? "w-1/2" : "flex-1"}`}>
            {activeSessionPath ? <ChatView /> : <EmptyState />}
          </div>
          {previewOpen && <PreviewPanel />}
        </main>
        <StatusBar />
      </div>
      <CommandPalette />
      <SettingsDialog />
      <ExtensionDialog />
      <ToastContainer />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}

export default App;
