import { AlertTriangle, Loader2, MonitorPlay, RotateCw, Search } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { api } from "../../api";
import { usePreviewStore } from "../../stores/preview-store";
import { useWorkspaceStore } from "../../stores/workspace-store";
import { AnnotationOverlay } from "./AnnotationOverlay";
import { PreviewToolbar } from "./PreviewToolbar";

declare global {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        preload?: string;
        partition?: string;
        nodeintegration?: string;
        allowpopups?: string;
        disablewebsecurity?: string;
      };
    }
  }
}

// Pi Code's own dev server runs on 5173 in dev mode. If the user points the
// preview at this URL we would recursively load Pi Code into itself, which
// breaks because the inner instance has no `window.piCode` IPC bridge.
function isOwnDevServer(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      parsed.port === "5173"
    );
  } catch {
    return false;
  }
}

export function PreviewPanel() {
  const webviewRef = useRef<any>(null);

  const url = usePreviewStore((state) => state.url);
  const preloadPath = usePreviewStore((state) => state.preloadPath);
  const inspectMode = usePreviewStore((state) => state.inspectMode);
  const previewStatus = usePreviewStore((state) => state.previewStatus);
  const detecting = usePreviewStore((state) => state.detecting);
  const lastError = usePreviewStore((state) => state.lastError);
  const setPreviewStatus = usePreviewStore((state) => state.setPreviewStatus);
  const addAnnotation = usePreviewStore((state) => state.addAnnotation);
  const setHoveredElement = usePreviewStore((state) => state.setHoveredElement);
  const setInspectMode = usePreviewStore((state) => state.setInspectMode);
  const setUrl = usePreviewStore((state) => state.setUrl);
  const setDetecting = usePreviewStore((state) => state.setDetecting);
  const setLastError = usePreviewStore((state) => state.setLastError);

  const activeWorkspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  const workspaces = useWorkspaceStore((state) => state.workspaces);
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;

  const ownDevServer = isOwnDevServer(url);
  const showWebview = Boolean(url && preloadPath && !ownDevServer);

  const detectServer = useCallback(async () => {
    const cwd = activeWorkspace?.cwd ?? "";
    setDetecting(true);
    setLastError(null);
    try {
      const result = await api.detectDevServer(cwd);
      if (result?.url) {
        setUrl(result.url);
      } else {
        setLastError("No dev server detected. Try ports 3000, 5173, 8080… or enter a URL manually.");
      }
    } catch (error) {
      setLastError(error instanceof Error ? error.message : "Failed to detect dev server.");
    } finally {
      setDetecting(false);
    }
  }, [activeWorkspace, setDetecting, setLastError, setUrl]);

  const refresh = useCallback(() => {
    if (!webviewRef.current) {
      return;
    }

    setPreviewStatus("loading");
    webviewRef.current.reload();
  }, [setPreviewStatus]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    const handleDomReady = () => {
      setPreviewStatus("ready");

      try {
        webview.send("inspect-mode", usePreviewStore.getState().inspectMode);
      } catch {
        // Ignore initial send failures until the guest page is fully ready.
      }
    };

    const handleDidStartLoading = () => {
      setPreviewStatus("loading");
    };

    const handleCrashed = () => {
      setPreviewStatus("crashed");
    };

    const handleDidFailLoad = (event: any) => {
      // Ignore aborted loads (errorCode -3) which happen during navigation.
      if (event?.errorCode === -3) return;
      setPreviewStatus("crashed");
      setLastError(event?.errorDescription ?? "Failed to load page.");
    };

    const handleIpcMessage = (event: any) => {
      if (event.channel === "element-selected") {
        const element = event.args?.[0];
        if (element) {
          addAnnotation(element, "");
          setInspectMode(false);
        }
        return;
      }

      if (event.channel === "element-hovered") {
        setHoveredElement(event.args?.[0] ?? null);
      }
    };

    webview.addEventListener("dom-ready", handleDomReady);
    webview.addEventListener("did-start-loading", handleDidStartLoading);
    webview.addEventListener("crashed", handleCrashed);
    webview.addEventListener("did-fail-load", handleDidFailLoad);
    webview.addEventListener("ipc-message", handleIpcMessage);

    return () => {
      webview.removeEventListener("dom-ready", handleDomReady);
      webview.removeEventListener("did-start-loading", handleDidStartLoading);
      webview.removeEventListener("crashed", handleCrashed);
      webview.removeEventListener("did-fail-load", handleDidFailLoad);
      webview.removeEventListener("ipc-message", handleIpcMessage);
    };
  }, [addAnnotation, setHoveredElement, setInspectMode, setLastError, setPreviewStatus, showWebview]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    try {
      webview.send("inspect-mode", inspectMode);
    } catch {
      // Ignore sends before the webview guest is ready.
    }
  }, [inspectMode]);

  useEffect(() => {
    return () => {
      setHoveredElement(null);
    };
  }, [setHoveredElement]);

  return (
    <section className="flex h-full min-h-0 w-1/2 flex-col border-l border-border bg-background">
      <PreviewToolbar onRefresh={refresh} onDetect={detectServer} detecting={detecting} />

      <div className="relative flex-1 min-h-0 overflow-hidden bg-background">
        {showWebview ? (
          <webview
            ref={webviewRef}
            className="flex-1"
            partition="persist:preview"
            preload={preloadPath ?? undefined}
            src={url}
            style={{ height: "100%", width: "100%" }}
          />
        ) : (
          <EmptyPreviewState
            ownDevServer={ownDevServer}
            detecting={detecting}
            error={lastError}
            onDetect={detectServer}
            onClearUrl={() => setUrl("")}
          />
        )}

        {showWebview && <AnnotationOverlay />}

        {showWebview && previewStatus === "loading" ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background/75 backdrop-blur-sm">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
            <div className="text-sm text-muted-foreground">Loading preview…</div>
          </div>
        ) : null}

        {showWebview && previewStatus === "crashed" ? (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-background/95 backdrop-blur-sm">
            <AlertTriangle className="size-8 text-amber-500" />
            <div className="text-center">
              <div className="text-sm font-medium text-foreground">Preview failed to load</div>
              {lastError ? (
                <div className="mt-1 max-w-xs text-xs text-muted-foreground">{lastError}</div>
              ) : (
                <div className="mt-1 text-xs text-muted-foreground">The page crashed or could not be reached.</div>
              )}
            </div>

            <button
              className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground transition hover:bg-primary/90"
              onClick={refresh}
              type="button"
            >
              <RotateCw className="size-4" />
              Retry
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

interface EmptyPreviewStateProps {
  ownDevServer: boolean;
  detecting: boolean;
  error: string | null;
  onDetect: () => void;
  onClearUrl: () => void;
}

function EmptyPreviewState({ ownDevServer, detecting, error, onDetect, onClearUrl }: EmptyPreviewStateProps) {
  if (ownDevServer) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <AlertTriangle className="size-10 text-amber-500" />
        <div>
          <div className="text-sm font-medium text-foreground">That's Pi Code's own dev server</div>
          <div className="mt-1 max-w-sm text-xs text-muted-foreground">
            <code className="rounded bg-muted px-1 py-0.5 font-mono">localhost:5173</code> is the URL Pi Code itself
            runs on in development. Loading it here would create an infinite recursion.
          </div>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground transition hover:bg-muted"
          onClick={onClearUrl}
          type="button"
        >
          Clear URL
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-muted">
        <MonitorPlay className="size-7 text-muted-foreground" />
      </div>
      <div className="space-y-1">
        <div className="text-sm font-medium text-foreground">Preview your website</div>
        <div className="max-w-sm text-xs text-muted-foreground">
          Enter a URL in the toolbar above, or auto-detect a running dev server in your project.
        </div>
      </div>

      <button
        className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={detecting}
        onClick={onDetect}
        type="button"
      >
        {detecting ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
        {detecting ? "Detecting…" : "Detect dev server"}
      </button>

      {error ? (
        <div className="max-w-sm rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {error}
        </div>
      ) : (
        <div className="text-[11px] text-muted-foreground">
          Scans ports 3000, 3001, 5174, 4173, 8080
        </div>
      )}
    </div>
  );
}
