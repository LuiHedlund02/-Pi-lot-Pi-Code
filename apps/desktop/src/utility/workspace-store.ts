import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WorkspaceMeta } from "@picode/shared";

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 24;

function generateId(): string {
  return `id_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export class WorkspaceStore {
  private readonly configDir: string;
  private readonly filePath: string;
  private workspaces: WorkspaceMeta[] = [];

  constructor() {
    this.configDir = path.join(os.homedir(), ".pi-code");
    this.filePath = path.join(this.configDir, "workspaces.json");
    this.load();
  }

  load(): WorkspaceMeta[] {
    this.ensureConfigDir();

    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      this.workspaces = Array.isArray(parsed)
        ? parsed.flatMap((item) => this.normalizeWorkspace(item))
        : [];
    } catch {
      this.workspaces = [];
    }

    this.refreshSessionCounts();
    this.save();
    return this.workspaces.map((workspace) => this.cloneWorkspace(workspace));
  }

  save(): void {
    this.ensureConfigDir();
    this.workspaces = this.workspaces.flatMap((workspace) => this.normalizeWorkspace(workspace));

    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.workspaces, null, 2), "utf8");
    } catch {
      // Ignore persistence failures in the mock backend.
    }
  }

  list(): WorkspaceMeta[] {
    this.refreshSessionCounts();
    this.save();
    return this.workspaces.map((workspace) => this.cloneWorkspace(workspace));
  }

  add(cwd: string, name?: string): WorkspaceMeta {
    const normalizedCwd = path.resolve(cwd);
    const existing = this.workspaces.find((workspace) => path.resolve(workspace.cwd) === normalizedCwd);
    if (existing) {
      existing.name = this.normalizeName(name) ?? existing.name;
      existing.lastOpened = new Date().toISOString();
      existing.sessionCount = this.countSessionFiles(existing.cwd);
      this.save();
      return this.cloneWorkspace(this.requireWorkspace((workspace) => workspace.id === existing.id, existing.id));
    }

    const now = new Date().toISOString();
    const workspace: WorkspaceMeta = {
      id: generateId(),
      cwd: normalizedCwd,
      name: this.normalizeName(name) ?? (path.basename(normalizedCwd) || normalizedCwd),
      sessionCount: this.countSessionFiles(normalizedCwd),
      lastOpened: now,
      created: now,
    };

    this.workspaces.push(workspace);
    this.save();
    return this.cloneWorkspace(this.requireWorkspace((item) => item.id === workspace.id, workspace.id));
  }

  remove(id: string): void {
    this.workspaces = this.workspaces.filter((workspace) => workspace.id !== id);
    this.save();
  }

  rename(id: string, name: string): WorkspaceMeta {
    const workspace = this.requireWorkspace((item) => item.id === id, id);
    workspace.name = this.normalizeName(name) ?? workspace.name;
    this.save();
    return this.cloneWorkspace(this.requireWorkspace((item) => item.id === id, id));
  }

  setTags(id: string, tags: string[]): WorkspaceMeta {
    const workspace = this.requireWorkspace((item) => item.id === id, id);
    workspace.tags = this.normalizeTags(tags);
    this.save();
    return this.cloneWorkspace(this.requireWorkspace((item) => item.id === id, id));
  }

  get(id: string): WorkspaceMeta {
    const workspace = this.requireWorkspace((item) => item.id === id, id);
    workspace.sessionCount = this.countSessionFiles(workspace.cwd);
    this.save();
    return this.cloneWorkspace(this.requireWorkspace((item) => item.id === id, id));
  }

  updateLastOpened(id: string): void {
    const workspace = this.requireWorkspace((item) => item.id === id, id);
    workspace.lastOpened = new Date().toISOString();
    workspace.sessionCount = this.countSessionFiles(workspace.cwd);
    this.save();
  }

  findByCwd(cwd: string): WorkspaceMeta | undefined {
    const normalizedCwd = path.resolve(cwd);
    const workspace = this.workspaces.find((item) => path.resolve(item.cwd) === normalizedCwd);
    if (!workspace) {
      return undefined;
    }

    workspace.sessionCount = this.countSessionFiles(workspace.cwd);
    this.save();
    return this.cloneWorkspace(this.requireWorkspace((item) => item.id === workspace.id, workspace.id));
  }

  private ensureConfigDir(): void {
    try {
      fs.mkdirSync(this.configDir, { recursive: true });
    } catch {
      // Ignore directory creation failures in the mock backend.
    }
  }

  private refreshSessionCounts(): void {
    this.workspaces = this.workspaces.map((workspace) => ({
      ...workspace,
      sessionCount: this.countSessionFiles(workspace.cwd),
    }));
  }

  private countSessionFiles(cwd: string): number {
    const sessionsDir = path.join(cwd, ".pi", "sessions");

    try {
      return fs
        .readdirSync(sessionsDir)
        .filter((entry) => entry.endsWith(".jsonl"))
        .filter((entry) => {
          try {
            return fs.statSync(path.join(sessionsDir, entry)).isFile();
          } catch {
            return false;
          }
        }).length;
    } catch {
      return 0;
    }
  }

  private normalizeWorkspace(value: unknown): WorkspaceMeta[] {
    if (!value || typeof value !== "object") {
      return [];
    }

    const record = value as Partial<WorkspaceMeta>;
    if (typeof record.cwd !== "string" || typeof record.name !== "string") {
      return [];
    }

    const normalizedCwd = path.resolve(record.cwd);
    return [
      {
        id: typeof record.id === "string" && record.id ? record.id : generateId(),
        cwd: normalizedCwd,
        name: record.name.trim() || path.basename(normalizedCwd) || normalizedCwd,
        sessionCount: this.countSessionFiles(normalizedCwd),
        lastOpened:
          typeof record.lastOpened === "string" && record.lastOpened
            ? record.lastOpened
            : new Date().toISOString(),
        created: typeof record.created === "string" && record.created ? record.created : new Date().toISOString(),
        tags: this.normalizeTags(record.tags),
      },
    ];
  }

  private normalizeName(name: string | undefined): string | undefined {
    if (typeof name !== "string") {
      return undefined;
    }

    const trimmed = name.trim();
    return trimmed || undefined;
  }

  private normalizeTags(tags: unknown): string[] | undefined {
    if (!Array.isArray(tags)) {
      return undefined;
    }

    const normalized = [...new Set(
      tags
        .flatMap((tag) => (typeof tag === "string" ? [tag.trim().toLowerCase().slice(0, MAX_TAG_LENGTH)] : []))
        .filter((tag) => tag.length > 0),
    )]
      .sort((left, right) => left.localeCompare(right))
      .slice(0, MAX_TAGS);

    return normalized.length > 0 ? normalized : undefined;
  }

  private cloneWorkspace(workspace: WorkspaceMeta): WorkspaceMeta {
    return {
      ...workspace,
      tags: workspace.tags ? [...workspace.tags] : undefined,
    };
  }

  private requireWorkspace(predicate: (workspace: WorkspaceMeta) => boolean, id: string): WorkspaceMeta {
    const workspace = this.workspaces.find(predicate);
    if (!workspace) {
      throw new Error(`Workspace not found: ${id}`);
    }

    return workspace;
  }
}
