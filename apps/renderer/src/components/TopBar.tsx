import { AppWindow, PanelLeftClose, PanelLeftOpen, Search, Settings, Zap } from "lucide-react";
import { usePreviewStore } from "../stores/preview-store";
import { useUiStore } from "../stores/ui-store";
import { useWorkspaceStore } from "../stores/workspace-store";

export function TopBar() {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);

  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const commandPaletteOpen = useUiStore((s) => s.commandPaletteOpen);
  const previewOpen = usePreviewStore((s) => s.isOpen);

  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  return (
    <header className="flex h-12 items-center border-b border-border px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          aria-label={sidebarOpen ? "Collapse sidebar" : "Open sidebar"}
          className="inline-flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition hover:bg-muted hover:text-foreground"
          onClick={() => {
            useUiStore.getState().toggleSidebar();
          }}
          title={`${sidebarOpen ? "Collapse" : "Open"} sidebar (⌘/Ctrl+B)`}
          type="button"
        >
          {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
        </button>
        <Zap className="size-4 text-primary" />
        <span className="text-sm font-semibold tracking-tight">Pi Code</span>
      </div>

      <div className="min-w-0 flex-1 text-center text-sm text-muted-foreground">
        <span className="inline-block max-w-full truncate">{activeWorkspace?.name ?? "No project selected"}</span>
      </div>

      <div className="flex min-w-0 flex-1 justify-end gap-1">
        <button
          aria-label="Open command palette"
          className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition hover:bg-muted hover:text-foreground ${commandPaletteOpen ? "border-primary/40 text-primary" : "border-border/60 text-muted-foreground"}`}
          onClick={() => {
            useUiStore.getState().toggleCommandPalette();
          }}
          title="Open command palette (⌘/Ctrl+K)"
          type="button"
        >
          <Search className="size-3.5" />
          <span className="hidden sm:inline">Command</span>
          <span className="hidden rounded border border-border/70 px-1 py-0.5 text-[10px] text-muted-foreground md:inline">⌘K</span>
        </button>
        <button
          aria-label="Toggle preview (⌘/Ctrl+P)"
          className={`inline-flex size-8 items-center justify-center rounded-md border border-transparent transition hover:bg-muted hover:text-foreground ${previewOpen ? "text-primary" : "text-muted-foreground"}`}
          onClick={() => {
            usePreviewStore.getState().togglePreview();
          }}
          title="Toggle preview (⌘/Ctrl+P)"
          type="button"
        >
          <AppWindow className="size-4" />
        </button>
        <button
          aria-label="Open settings"
          className="inline-flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition hover:bg-muted hover:text-foreground"
          onClick={() => {
            useUiStore.getState().setSettingsOpen(true);
          }}
          title="Open settings (⌘/Ctrl+,)"
          type="button"
        >
          <Settings className="size-4" />
        </button>
      </div>
    </header>
  );
}
