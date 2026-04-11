import { summarizeTurnDiffStats, type TurnDiffFileChange } from "@picode/shared";
import { useMemo, useState } from "react";
import { ChangedFilesTree } from "./ChangedFilesTree";
import { DiffStatLabel, hasNonZeroStat } from "./DiffStatLabel";

interface ChangedFilesCardProps {
  files: ReadonlyArray<TurnDiffFileChange>;
  /**
   * Called when the user clicks a file row or the "View diff" button. The
   * parent (`TurnGroup`) uses this to expand and scroll to the matching
   * ToolCard in the compact tool list below.
   */
  onOpenFile?: (filePath: string, toolCallId: string | undefined) => void;
}

/**
 * "Changed files (N) • +A / -D" summary card, rendered per-turn above the
 * compact tool list. Visual spec ported from t3 code
 * (`apps/web/src/components/chat/MessagesTimeline.tsx`, lines 458-511).
 *
 * Owns the `allDirectoriesExpanded` toggle locally — t3 lifts this state up
 * into a per-turn map, but in pi code each card belongs to exactly one turn
 * so that indirection isn't needed.
 */
export function ChangedFilesCard({ files, onOpenFile }: ChangedFilesCardProps) {
  const [allDirectoriesExpanded, setAllDirectoriesExpanded] = useState(true);

  const summaryStat = useMemo(() => summarizeTurnDiffStats(files), [files]);

  if (files.length === 0) return null;

  const changedFileCountLabel = String(files.length);
  const firstFile = files[0];

  return (
    <div className="mt-2 mb-3 rounded-lg border border-border/80 bg-card/60 p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="flex items-center text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
          <span>Changed Files ({changedFileCountLabel})</span>
          {hasNonZeroStat(summaryStat) && (
            <>
              <span className="mx-1.5 opacity-70">•</span>
              <DiffStatLabel
                additions={summaryStat.additions}
                deletions={summaryStat.deletions}
              />
            </>
          )}
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAllDirectoriesExpanded((prev) => !prev)}
            className="rounded-md border border-border/70 bg-background/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            {allDirectoriesExpanded ? "Collapse all" : "Expand all"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (firstFile) onOpenFile?.(firstFile.path, firstFile.toolCallId);
            }}
            className="rounded-md border border-border/70 bg-background/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            View diff
          </button>
        </div>
      </div>
      <ChangedFilesTree
        files={files}
        allDirectoriesExpanded={allDirectoriesExpanded}
        onFileClick={onOpenFile}
      />
    </div>
  );
}
