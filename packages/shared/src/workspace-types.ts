export interface WorkspaceMeta {
  id: string;
  cwd: string;
  name: string;
  sessionCount: number;
  lastOpened: string;
  created: string;
  tags?: string[];
}
