import type { SessionMeta, WorkspaceMeta } from "@picode/shared";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ChevronRight, FolderClosed, FolderOpen, MessageSquare, PanelLeftClose, Pencil, Plus, Tag, Trash2, X } from "lucide-react";
import { api } from "../api";
import { formatTimeAgo } from "../lib/format";
import { selectWorkspaceActivityByPrefix, useSessionActivityStore } from "../stores/session-activity-store";
import { useSessionStore } from "../stores/session-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useToastStore } from "../stores/toast-store";
import { useUiStore } from "../stores/ui-store";
import { useWorkspaceStore } from "../stores/workspace-store";
import { CostMeter } from "./CostMeter";
import { ContextMeter } from "./ContextMeter";
import { useShallow } from "zustand/react/shallow";

type SessionStatus = "idle" | "running" | "error";

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 24;
const VISIBLE_WORKSPACE_TAGS = 2;

type SessionContextMenuState = {
  x: number;
  y: number;
  session: SessionMeta;
  workspaceId: string;
};

type RenameDialogState = {
  session: SessionMeta;
  workspaceId: string;
  name: string;
};

type TagDialogState = {
  workspaceId: string;
  workspaceName: string;
  tags: string[];
  draft: string;
  saving: boolean;
};

function normalizeTagInput(value: string): string | null {
  const normalized = value.trim().toLowerCase().slice(0, MAX_TAG_LENGTH);
  return normalized.length > 0 ? normalized : null;
}

function normalizeTagList(tags: string[]): string[] {
  return [...new Set(tags.flatMap((tag) => {
    const normalized = normalizeTagInput(tag);
    return normalized ? [normalized] : [];
  }))]
    .sort((left, right) => left.localeCompare(right))
    .slice(0, MAX_TAGS);
}

function getStatusInfo(
  status: SessionStatus,
  hasUnread: boolean,
  completionState: "completed" | "finished" | "review_needed" | "needs_input" | "error" | null,
) {
  switch (status) {
    case "running":
      return { color: "bg-amber-400", label: "Working", animate: true };
    case "error":
      return { color: "bg-red-400", label: "Error", animate: false };
    case "idle":
    default:
      return {
        color: completionState === "error"
          ? "bg-red-400"
          : completionState === "review_needed"
            ? "bg-amber-400"
            : completionState === "needs_input"
              ? "bg-sky-400"
              : hasUnread
                ? "bg-blue-400"
                : "bg-emerald-400",
        label: completionState === "error"
          ? "Error"
          : completionState === "review_needed"
            ? "Review needed"
            : completionState === "needs_input"
              ? "Needs input"
              : completionState === "finished" || completionState === "completed"
                ? "Finished"
                : hasUnread
                  ? "New activity"
                  : "Ready",
        animate: false,
      };
  }
}

interface SessionItemProps {
  session: SessionMeta;
  workspaceId: string;
  activeSessionPath: string | null;
  onOpenContextMenu: (event: ReactMouseEvent<HTMLButtonElement>, session: SessionMeta, workspaceId: string) => void;
}

function SessionItem({ session, workspaceId, activeSessionPath, onOpenContextMenu }: SessionItemProps) {
  const isActive = session.path === activeSessionPath;

  // Only the active session subscribes to the timeline store for real-time status.
  // Non-active sessions read from the lightweight activity store.
  const timelineStatus = useTimelineStore((s) => (isActive ? s.status : "idle"));
  const timelineCompletionState = useTimelineStore((s) => (isActive ? s.threadCompletion?.state ?? null : null));
  const activity = useSessionActivityStore((s) => (isActive ? undefined : s.activities[session.path]));

  const status: SessionStatus = isActive
    ? timelineStatus
    : (activity?.status ?? "idle");
  const hasUnread = !isActive && (activity?.hasUnread ?? false);
  const completionState = isActive ? timelineCompletionState : (activity?.completionState ?? null);
  const statusInfo = getStatusInfo(status, hasUnread, completionState);

  return (
    <button
      aria-current={isActive ? "true" : undefined}
      aria-level={2}
      role="treeitem"
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors ${
        isActive
          ? "bg-accent text-accent-foreground"
          : hasUnread
            ? "text-sidebar-foreground hover:bg-sidebar-accent/30"
            : "text-muted-foreground hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
      }`}
      onClick={() => {
        void useSessionStore.getState().openSession(workspaceId, session.path);
      }}
      onContextMenu={(event) => {
        onOpenContextMenu(event, session, workspaceId);
      }}
      type="button"
    >
      <div
        className={`size-2 shrink-0 rounded-full ${statusInfo.color} ${statusInfo.animate ? "animate-pulse" : ""}`}
        title={statusInfo.label}
      />
      <MessageSquare className={`size-3.5 shrink-0 ${isActive ? "text-accent-foreground/75" : "text-muted-foreground/70"}`} />
      <span className="min-w-0 flex-1 truncate text-left">{session.name || session.firstMessage || "New session"}</span>
      <span className={`shrink-0 text-[10px] ${isActive ? "text-accent-foreground/70" : "text-muted-foreground"}`}>
        {formatTimeAgo(session.modified)}
      </span>
    </button>
  );
}

interface SessionListProps {
  sessions: SessionMeta[];
  workspaceId: string;
  activeSessionPath: string | null;
  onOpenSessionContextMenu: (event: ReactMouseEvent<HTMLButtonElement>, session: SessionMeta, workspaceId: string) => void;
}

function SessionList({ sessions, workspaceId, activeSessionPath, onOpenSessionContextMenu }: SessionListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shouldVirtualize = sessions.length > 40;
  const rowVirtualizer = useVirtualizer({
    count: sessions.length + 1,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (index === sessions.length ? 30 : 34),
    overscan: 8,
    enabled: shouldVirtualize,
  });

  if (!shouldVirtualize) {
    return (
      <>
        {sessions.map((session) => (
          <SessionItem
            key={session.path}
            activeSessionPath={activeSessionPath}
            onOpenContextMenu={onOpenSessionContextMenu}
            session={session}
            workspaceId={workspaceId}
          />
        ))}

        <button
          className="mt-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
          onClick={() => {
            void useSessionStore.getState().createSession(workspaceId);
          }}
          type="button"
        >
          <Plus className="size-3 shrink-0" />
          <span>New</span>
        </button>
      </>
    );
  }

  const items = rowVirtualizer.getVirtualItems();

  return (
    <div ref={scrollRef} className="max-h-80 overflow-y-auto pr-1">
      <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
        {items.map((item) => {
          const isNewRow = item.index === sessions.length;
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={rowVirtualizer.measureElement}
              style={{
                left: 0,
                position: "absolute",
                top: 0,
                transform: `translateY(${item.start}px)`,
                width: "100%",
              }}
            >
              {isNewRow ? (
                <button
                  className="mt-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  onClick={() => {
                    void useSessionStore.getState().createSession(workspaceId);
                  }}
                  type="button"
                >
                  <Plus className="size-3 shrink-0" />
                  <span>New</span>
                </button>
              ) : (
                <SessionItem
                  activeSessionPath={activeSessionPath}
                  onOpenContextMenu={onOpenSessionContextMenu}
                  session={sessions[item.index]!}
                  workspaceId={workspaceId}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface WorkspaceNodeProps {
  workspace: WorkspaceMeta;
  expanded: boolean;
  isActive: boolean;
  sessions: SessionMeta[];
  loading: boolean;
  loaded: boolean;
  activeSessionPath: string | null;
  selectedTags: ReadonlySet<string>;
  onEditTags: (workspace: WorkspaceMeta) => void;
  onOpenSessionContextMenu: (event: ReactMouseEvent<HTMLButtonElement>, session: SessionMeta, workspaceId: string) => void;
}

function WorkspaceNode({
  workspace,
  expanded,
  isActive,
  sessions,
  loading,
  loaded,
  activeSessionPath,
  selectedTags,
  onEditTags,
  onOpenSessionContextMenu,
}: WorkspaceNodeProps) {
  const sessionPathPrefixes = useMemo(() => {
    const normalized = workspace.cwd.replace(/[\\/]+$/, "");
    return [`${normalized}/.pi/sessions/`, `${normalized}\\.pi\\sessions\\`];
  }, [workspace.cwd]);
  const { runningCount, errorCount, unreadCount } = useSessionActivityStore(
    useShallow(selectWorkspaceActivityByPrefix(sessionPathPrefixes)),
  );
  const hasActivity = !expanded && (runningCount > 0 || errorCount > 0 || unreadCount > 0);
  const workspaceTags = workspace.tags ?? [];
  const visibleTags = workspaceTags.slice(0, VISIBLE_WORKSPACE_TAGS);
  const hiddenTagCount = Math.max(0, workspaceTags.length - visibleTags.length);

  return (
    <div aria-expanded={expanded} aria-level={1} className="mb-1" role="treeitem">
      <div className="flex items-start gap-1">
        <button
          className={`flex min-w-0 flex-1 items-start gap-1.5 rounded-md px-2 py-1.5 text-sm transition-colors ${
            isActive
              ? "bg-accent/50 text-accent-foreground"
              : "text-sidebar-foreground hover:bg-sidebar-accent/30"
          }`}
          onClick={() => {
            useWorkspaceStore.getState().setActiveWorkspace(workspace.id);
            const nextExpanded = !expanded;
            useWorkspaceStore.getState().toggleExpanded(workspace.id);
            if (nextExpanded) {
              void useSessionStore.getState().ensureWorkspaceSessionsLoaded(workspace.id);
            }
          }}
          type="button"
        >
          <ChevronRight className={`mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-90" : ""}`} />
          {expanded ? <FolderOpen className="mt-0.5 size-4 shrink-0 text-primary" /> : <FolderClosed className="mt-0.5 size-4 shrink-0 text-primary" />}

          <div className="min-w-0 flex-1">
            <div className="truncate text-left font-medium">{workspace.name}</div>
            {visibleTags.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {visibleTags.map((tag) => (
                  <span
                    key={tag}
                    className={`inline-flex max-w-full items-center rounded-full border px-1.5 py-0.5 text-[10px] leading-none ${
                      selectedTags.has(tag)
                        ? "border-primary/40 bg-primary/15 text-primary"
                        : "border-sidebar-border text-muted-foreground"
                    }`}
                    title={tag}
                  >
                    <span className="truncate">{tag}</span>
                  </span>
                ))}
                {hiddenTagCount > 0 ? (
                  <span
                    className="inline-flex items-center rounded-full border border-sidebar-border px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground"
                    title={workspaceTags.join(", ")}
                  >
                    +{hiddenTagCount}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {hasActivity ? (
            <span className="mt-0.5 flex shrink-0 items-center gap-1.5 text-[10px]">
              {runningCount > 0 && (
                <span className="flex items-center gap-0.5 text-amber-400">
                  <span className="inline-block size-1.5 animate-pulse rounded-full bg-amber-400" />
                  {runningCount}
                </span>
              )}
              {errorCount > 0 && (
                <span className="text-red-400">{errorCount} err</span>
              )}
              {unreadCount > 0 && (
                <span className="text-blue-400">{unreadCount} new</span>
              )}
            </span>
          ) : (
            <span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground">{loading ? "…" : loaded ? sessions.length : workspace.sessionCount}</span>
          )}
        </button>

        <button
          aria-label={`Edit tags for ${workspace.name}`}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-transparent text-muted-foreground transition hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
          onClick={(event) => {
            event.stopPropagation();
            onEditTags(workspace);
          }}
          title={`Edit tags for ${workspace.name}`}
          type="button"
        >
          <Tag className="size-3.5" />
        </button>
      </div>

      {expanded ? (
        <div className="ml-3 mt-0.5 border-l border-sidebar-border pl-2" role="group">
          {loading || !loaded ? <div className="px-2 py-1 text-xs text-muted-foreground">Loading sessions…</div> : null}

          {!loading && loaded && sessions.length === 0 ? (
            <div className="px-2 py-1 text-xs text-muted-foreground">No sessions yet.</div>
          ) : null}

          {!loading && loaded ? (
            <SessionList
              activeSessionPath={activeSessionPath}
              onOpenSessionContextMenu={onOpenSessionContextMenu}
              sessions={sessions}
              workspaceId={workspace.id}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface SidebarProps {
  width?: number;
  onResize?: (width: number) => void;
}

export function Sidebar({ width = 280, onResize }: SidebarProps) {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const expandedIds = useWorkspaceStore((s) => s.expandedIds);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const workspaceLoading = useWorkspaceStore((s) => s.loading);

  const sessionsByWorkspace = useSessionStore((s) => s.sessionsByWorkspace);
  const activeSessionPath = useSessionStore((s) => s.activeSessionPath);
  const loadingWorkspaces = useSessionStore((s) => s.loadingWorkspaces);
  const loadedWorkspaces = useSessionStore((s) => s.loadedWorkspaces);

  const [contextMenu, setContextMenu] = useState<SessionContextMenuState | null>(null);
  const [renameDialog, setRenameDialog] = useState<RenameDialogState | null>(null);
  const [tagDialog, setTagDialog] = useState<TagDialogState | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const availableTags = useMemo(
    () => [...new Set(workspaces.flatMap((workspace) => workspace.tags ?? []))].sort((left, right) => left.localeCompare(right)),
    [workspaces],
  );
  const selectedTagSet = useMemo(() => new Set(selectedTags), [selectedTags]);
  const filteredWorkspaces = useMemo(
    () => selectedTags.length === 0
      ? workspaces
      : workspaces.filter((workspace) => (workspace.tags ?? []).some((tag) => selectedTagSet.has(tag))),
    [selectedTagSet, selectedTags.length, workspaces],
  );
  const suggestedTags = useMemo(
    () => tagDialog
      ? availableTags.filter((tag) => !tagDialog.tags.includes(tag)).slice(0, 8)
      : [],
    [availableTags, tagDialog],
  );

  useEffect(() => {
    setSelectedTags((current) => current.filter((tag) => availableTags.includes(tag)));
  }, [availableTags]);

  useEffect(() => {
    if (!contextMenu && !renameDialog && !tagDialog) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      setContextMenu(null);
      setRenameDialog(null);
      if (!tagDialog?.saving) {
        setTagDialog(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu, renameDialog, tagDialog]);

  const handleOpenSessionContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    session: SessionMeta,
    workspaceId: string,
  ) => {
    event.preventDefault();

    const menuWidth = 180;
    const menuHeight = 88;
    setContextMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      session,
      workspaceId,
    });
  };

  const handleRenameSave = async () => {
    if (!renameDialog) {
      return;
    }

    const name = renameDialog.name.trim();
    if (!name) {
      return;
    }

    await api.renameSession(renameDialog.session.path, name);
    await useSessionStore.getState().loadWorkspaceSessions(renameDialog.workspaceId);
    setRenameDialog(null);
  };

  const handleDeleteSession = async (workspaceId: string, session: SessionMeta) => {
    const confirmed = window.confirm("Delete this session?");
    if (!confirmed) {
      setContextMenu(null);
      return;
    }

    await useSessionStore.getState().deleteSession(workspaceId, session.path);
    setContextMenu(null);
  };

  const handleOpenTagDialog = (workspace: WorkspaceMeta) => {
    setContextMenu(null);
    setTagDialog({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      tags: [...(workspace.tags ?? [])],
      draft: "",
      saving: false,
    });
  };

  const handleAddDraftTag = () => {
    setTagDialog((current) => {
      if (!current) {
        return current;
      }

      const normalized = normalizeTagInput(current.draft);
      if (!normalized) {
        return { ...current, draft: "" };
      }

      if (current.tags.includes(normalized) || current.tags.length >= MAX_TAGS) {
        return { ...current, draft: "" };
      }

      return {
        ...current,
        draft: "",
        tags: normalizeTagList([...current.tags, normalized]),
      };
    });
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTagDialog((current) => (
      current
        ? {
            ...current,
            tags: current.tags.filter((tag) => tag !== tagToRemove),
          }
        : current
    ));
  };

  const handleTagSave = async () => {
    if (!tagDialog || tagDialog.saving) {
      return;
    }

    const nextTags = normalizeTagList([
      ...tagDialog.tags,
      ...(tagDialog.draft && tagDialog.tags.length < MAX_TAGS ? [tagDialog.draft] : []),
    ]);
    const dialogState = { ...tagDialog, draft: "", tags: nextTags };
    setTagDialog((current) => (current ? { ...current, draft: "", tags: nextTags, saving: true } : current));

    try {
      await useWorkspaceStore.getState().setWorkspaceTags(dialogState.workspaceId, dialogState.tags);
      setTagDialog(null);
    } catch (error) {
      console.error("Failed to update workspace tags", error);
      useToastStore.getState().addToast("Failed to save project tags", "error");
      setTagDialog((current) => (current ? { ...current, saving: false } : current));
    }
  };

  return (
    <>
      <aside
        className="relative flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
        style={{ width }}
      >
        <div className="px-3 pb-1 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Workspaces</span>
            <div className="flex items-center gap-1">
              {workspaceLoading ? <span className="text-[11px] text-muted-foreground">Loading…</span> : null}
              <button
                aria-label="Collapse sidebar"
                className="inline-flex size-7 items-center justify-center rounded-md border border-transparent text-muted-foreground transition hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                onClick={() => {
                  useUiStore.getState().toggleSidebar();
                }}
                title="Collapse sidebar (⌘/Ctrl+B)"
                type="button"
              >
                <PanelLeftClose className="size-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {availableTags.length > 0 ? (
            <div className="px-2 pb-2">
              <div className="flex flex-wrap gap-1">
                <button
                  aria-pressed={selectedTags.length === 0}
                  className={`inline-flex items-center rounded-full border px-2 py-1 text-xs transition-colors ${
                    selectedTags.length === 0
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : "border-sidebar-border text-muted-foreground hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                  }`}
                  onClick={() => {
                    setSelectedTags([]);
                  }}
                  type="button"
                >
                  All
                </button>
                {availableTags.map((tag) => {
                  const selected = selectedTagSet.has(tag);
                  return (
                    <button
                      key={tag}
                      aria-pressed={selected}
                      className={`inline-flex items-center rounded-full border px-2 py-1 text-xs transition-colors ${
                        selected
                          ? "border-primary/50 bg-primary/15 text-primary"
                          : "border-sidebar-border text-muted-foreground hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                      }`}
                      onClick={() => {
                        setSelectedTags((current) => (
                          current.includes(tag)
                            ? current.filter((item) => item !== tag)
                            : [...current, tag].sort((left, right) => left.localeCompare(right))
                        ));
                      }}
                      type="button"
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div aria-label="Workspaces" className="px-2" role="tree">
            {workspaces.length === 0 ? (
              <div className="rounded-md border border-dashed border-sidebar-border px-3 py-4 text-sm text-muted-foreground">
                No projects yet.
              </div>
            ) : filteredWorkspaces.length > 0 ? (
              filteredWorkspaces.map((workspace) => (
                <WorkspaceNode
                  key={workspace.id}
                  activeSessionPath={activeSessionPath}
                  expanded={expandedIds[workspace.id] ?? false}
                  isActive={workspace.id === activeWorkspaceId}
                  loaded={loadedWorkspaces[workspace.id] ?? false}
                  loading={loadingWorkspaces[workspace.id] ?? false}
                  onEditTags={handleOpenTagDialog}
                  onOpenSessionContextMenu={handleOpenSessionContextMenu}
                  selectedTags={selectedTagSet}
                  sessions={sessionsByWorkspace[workspace.id] ?? []}
                  workspace={workspace}
                />
              ))
            ) : (
              <div className="rounded-md border border-dashed border-sidebar-border px-3 py-4 text-sm text-muted-foreground">
                <div>No projects match this filter.</div>
                <button
                  className="mt-3 inline-flex rounded-md border border-sidebar-border px-2.5 py-1 text-xs text-sidebar-foreground transition-colors hover:bg-sidebar-accent/30"
                  onClick={() => {
                    setSelectedTags([]);
                  }}
                  type="button"
                >
                  Clear filter
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="px-3 py-2">
          <button
            className="flex w-full items-center justify-center gap-2 rounded-md border border-sidebar-border bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-sidebar-accent/30"
            onClick={() => {
              void useWorkspaceStore.getState().addWorkspace();
            }}
            type="button"
          >
            <Plus className="size-4" />
            Add Project
          </button>
        </div>

        <div className="border-t border-sidebar-border p-3">
          <div className="space-y-3">
            <ContextMeter />
            <CostMeter />
          </div>
        </div>

        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 z-10 w-1 cursor-col-resize transition-colors hover:bg-primary/30 active:bg-primary/50"
          onMouseDown={(event) => {
            event.preventDefault();

            const startX = event.clientX;
            const startWidth = width;

            const handleMouseMove = (moveEvent: MouseEvent) => {
              onResize?.(startWidth + moveEvent.clientX - startX);
            };

            const handleMouseUp = () => {
              document.removeEventListener("mousemove", handleMouseMove);
              document.removeEventListener("mouseup", handleMouseUp);
            };

            document.addEventListener("mousemove", handleMouseMove);
            document.addEventListener("mouseup", handleMouseUp);
          }}
        />
      </aside>

      {contextMenu ? (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => {
              setContextMenu(null);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextMenu(null);
            }}
            role="presentation"
          />
          <div
            className="fixed z-50 min-w-[160px] rounded-lg border border-border bg-popover py-1 shadow-xl"
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
              onClick={() => {
                setRenameDialog({
                  session: contextMenu.session,
                  workspaceId: contextMenu.workspaceId,
                  name: contextMenu.session.name || contextMenu.session.firstMessage || "",
                });
                setContextMenu(null);
              }}
              role="menuitem"
              type="button"
            >
              <Pencil className="size-3.5" />
              Rename
            </button>
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-sm text-red-400 transition-colors hover:bg-accent"
              onClick={() => {
                void handleDeleteSession(contextMenu.workspaceId, contextMenu.session);
              }}
              role="menuitem"
              type="button"
            >
              <Trash2 className="size-3.5" />
              Delete
            </button>
          </div>
        </>
      ) : null}

      {renameDialog ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            setRenameDialog(null);
          }}
          role="presentation"
        >
          <div
            aria-modal="true"
            className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl"
            onClick={(event) => {
              event.stopPropagation();
            }}
            role="dialog"
          >
            <h3 className="text-sm font-semibold text-foreground">Rename Session</h3>
            <p className="mt-1 text-sm text-muted-foreground">Choose a clearer name for this conversation.</p>
            <input
              autoFocus
              className="mt-4 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary"
              onChange={(event) => {
                setRenameDialog({ ...renameDialog, name: event.target.value });
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleRenameSave();
                }
              }}
              type="text"
              value={renameDialog.name}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => {
                  setRenameDialog(null);
                }}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!renameDialog.name.trim()}
                onClick={() => {
                  void handleRenameSave();
                }}
                type="button"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {tagDialog ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            if (!tagDialog.saving) {
              setTagDialog(null);
            }
          }}
          role="presentation"
        >
          <div
            aria-modal="true"
            className="w-full max-w-md rounded-xl border border-border bg-card p-4 shadow-xl"
            onClick={(event) => {
              event.stopPropagation();
            }}
            role="dialog"
          >
            <h3 className="text-sm font-semibold text-foreground">Edit Project Tags</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Tag <span className="font-medium text-foreground">{tagDialog.workspaceName}</span> so you can filter projects like work or hobby.
            </p>

            <div className="mt-4 rounded-lg border border-border bg-background p-3">
              <div className="flex flex-wrap gap-2">
                {tagDialog.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-2 py-1 text-xs text-primary"
                  >
                    <span>{tag}</span>
                    <button
                      aria-label={`Remove ${tag}`}
                      className="inline-flex items-center justify-center rounded-full text-primary/80 transition-colors hover:text-primary"
                      onClick={() => {
                        if (!tagDialog.saving) {
                          handleRemoveTag(tag);
                        }
                      }}
                      type="button"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}

                <input
                  autoFocus
                  className="min-w-[120px] flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  disabled={tagDialog.saving || tagDialog.tags.length >= MAX_TAGS}
                  onChange={(event) => {
                    setTagDialog({ ...tagDialog, draft: event.target.value });
                  }}
                  onKeyDown={(event) => {
                    if (tagDialog.saving) {
                      return;
                    }

                    if (event.key === "Enter" || event.key === ",") {
                      event.preventDefault();
                      handleAddDraftTag();
                    } else if (event.key === "Backspace" && !tagDialog.draft && tagDialog.tags.length > 0) {
                      event.preventDefault();
                      handleRemoveTag(tagDialog.tags[tagDialog.tags.length - 1]!);
                    }
                  }}
                  placeholder={tagDialog.tags.length >= MAX_TAGS ? "Tag limit reached" : "Type a tag and press Enter"}
                  type="text"
                  value={tagDialog.draft}
                />
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>{tagDialog.tags.length}/{MAX_TAGS} tags</span>
              <span>Max {MAX_TAG_LENGTH} chars each</span>
            </div>

            {suggestedTags.length > 0 ? (
              <div className="mt-4">
                <div className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Suggested existing tags</div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedTags.map((tag) => (
                    <button
                      key={tag}
                      className="inline-flex items-center rounded-full border border-sidebar-border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                      onClick={() => {
                        setTagDialog((current) => (
                          current && !current.saving && current.tags.length < MAX_TAGS
                            ? {
                                ...current,
                                draft: current.tags.length + 1 >= MAX_TAGS ? "" : current.draft,
                                tags: normalizeTagList([...current.tags, tag]),
                              }
                            : current
                        ));
                      }}
                      type="button"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                disabled={tagDialog.saving}
                onClick={() => {
                  setTagDialog(null);
                }}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={tagDialog.saving}
                onClick={() => {
                  void handleTagSave();
                }}
                type="button"
              >
                {tagDialog.saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
