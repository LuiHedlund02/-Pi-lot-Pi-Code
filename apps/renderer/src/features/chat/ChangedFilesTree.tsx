import { ChevronRight, FileText, Folder, FolderOpen } from "lucide-react";
import { memo, useCallback, useMemo, useState } from "react";
import {
  buildTurnDiffTree,
  type TurnDiffFileChange,
  type TurnDiffTreeNode,
} from "@picode/shared";
import { DiffStatLabel, hasNonZeroStat } from "./DiffStatLabel";

const EMPTY_OVERRIDES: Record<string, boolean> = {};

interface ChangedFilesTreeProps {
  files: ReadonlyArray<TurnDiffFileChange>;
  /** Whether all folders should start expanded. Flipped by the "Collapse all" button. */
  allDirectoriesExpanded: boolean;
  /**
   * Called when a file row is clicked. Receives the file's path and the
   * originating tool-call id (if the source tool call is still in state).
   */
  onFileClick?: (filePath: string, toolCallId: string | undefined) => void;
}

/**
 * Collapsible folder/file tree listing every file the current turn changed.
 *
 * Ported from the t3 reference (`apps/web/src/components/chat/ChangedFilesTree.tsx`)
 * with two simplifications for pi code:
 *   - Uses lucide-react icons instead of the VS Code icon manifest.
 *   - Emits a single `onFileClick(path, toolCallId)` callback instead of
 *     t3's `onOpenTurnDiff(turnId, path)` so the parent can decide whether
 *     to scroll-to / expand the matching ToolCard.
 */
export const ChangedFilesTree = memo(function ChangedFilesTree({
  files,
  allDirectoriesExpanded,
  onFileClick,
}: ChangedFilesTreeProps) {
  const treeNodes = useMemo(() => buildTurnDiffTree(files), [files]);

  // When the set of folders changes (e.g. a new turn) or when the "Collapse
  // all" default flips, we drop any per-folder overrides by keying them to
  // the current structure.
  const directoryPathsKey = useMemo(
    () => collectDirectoryPaths(treeNodes).join("\u0000"),
    [treeNodes],
  );
  const expansionStateKey = `${
    allDirectoriesExpanded ? "expanded" : "collapsed"
  }\u0000${directoryPathsKey}`;

  const [directoryExpansionState, setDirectoryExpansionState] = useState<{
    key: string;
    overrides: Record<string, boolean>;
  }>(() => ({ key: expansionStateKey, overrides: {} }));

  const expandedDirectories =
    directoryExpansionState.key === expansionStateKey
      ? directoryExpansionState.overrides
      : EMPTY_OVERRIDES;

  const toggleDirectory = useCallback(
    (pathValue: string) => {
      setDirectoryExpansionState((current) => {
        const nextOverrides = current.key === expansionStateKey ? current.overrides : {};
        return {
          key: expansionStateKey,
          overrides: {
            ...nextOverrides,
            [pathValue]: !(nextOverrides[pathValue] ?? allDirectoriesExpanded),
          },
        };
      });
    },
    [allDirectoriesExpanded, expansionStateKey],
  );

  const renderTreeNode = (node: TurnDiffTreeNode, depth: number) => {
    const leftPadding = 8 + depth * 14;

    if (node.kind === "directory") {
      const isExpanded = expandedDirectories[node.path] ?? allDirectoriesExpanded;
      return (
        <div key={`dir:${node.path}`}>
          <button
            type="button"
            className="group flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-background/80"
            style={{ paddingLeft: `${leftPadding}px` }}
            onClick={() => toggleDirectory(node.path)}
          >
            <ChevronRight
              aria-hidden="true"
              className={`size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:text-foreground/80 ${
                isExpanded ? "rotate-90" : ""
              }`}
            />
            {isExpanded ? (
              <FolderOpen className="size-3.5 shrink-0 text-muted-foreground/75" />
            ) : (
              <Folder className="size-3.5 shrink-0 text-muted-foreground/75" />
            )}
            <span className="truncate font-mono text-[11px] text-muted-foreground/90 group-hover:text-foreground/90">
              {node.name}
            </span>
            {hasNonZeroStat(node.stat) && (
              <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums">
                <DiffStatLabel additions={node.stat.additions} deletions={node.stat.deletions} />
              </span>
            )}
          </button>
          {isExpanded && (
            <div className="space-y-0.5">
              {node.children.map((childNode) => renderTreeNode(childNode, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    return (
      <button
        key={`file:${node.path}`}
        type="button"
        className="group flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-background/80"
        style={{ paddingLeft: `${leftPadding}px` }}
        onClick={() => onFileClick?.(node.path, node.toolCallId)}
        title={node.path}
      >
        {/* Invisible spacer so file names align with directory labels (which
            have a chevron in that slot). */}
        <span aria-hidden="true" className="size-3.5 shrink-0" />
        <FileText className="size-3.5 shrink-0 text-muted-foreground/70" />
        <span className="truncate font-mono text-[11px] text-muted-foreground/80 group-hover:text-foreground/90">
          {node.name}
        </span>
        {node.stat && (
          <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums">
            <DiffStatLabel additions={node.stat.additions} deletions={node.stat.deletions} />
          </span>
        )}
      </button>
    );
  };

  return <div className="space-y-0.5">{treeNodes.map((node) => renderTreeNode(node, 0))}</div>;
});

function collectDirectoryPaths(nodes: ReadonlyArray<TurnDiffTreeNode>): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.kind !== "directory") continue;
    paths.push(node.path);
    paths.push(...collectDirectoryPaths(node.children));
  }
  return paths;
}
