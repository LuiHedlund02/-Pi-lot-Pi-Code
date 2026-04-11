import { spawn, type ChildProcess } from "node:child_process";

export interface ClaudeCodeUpdate {
  stdout: string;
  stderr: string;
  combinedText: string;
}

export interface ClaudeCodeRunResult extends ClaudeCodeUpdate {
  exitCode: number;
  signal: NodeJS.Signals | null;
  aborted: boolean;
}

export class ClaudeCodeHost {
  private proc: ChildProcess | null = null;
  private stdout = "";
  private stderr = "";
  private aborted = false;

  get isRunning(): boolean {
    return this.proc !== null;
  }

  async run({
    cwd,
    task,
    onUpdate,
  }: {
    cwd: string;
    task: string;
    onUpdate?: (update: ClaudeCodeUpdate) => void;
  }): Promise<ClaudeCodeRunResult> {
    if (this.proc) {
      throw new Error("Claude Code is already running.");
    }

    this.stdout = "";
    this.stderr = "";
    this.aborted = false;

    const isWin = process.platform === "win32";
    const cmd = isWin ? (process.env.ComSpec || "cmd.exe") : "claude";
    const claudeArgs = ["-p", task];
    const args = isWin ? ["/c", "claude", ...claudeArgs] : claudeArgs;

    return new Promise<ClaudeCodeRunResult>((resolve, reject) => {
      let settled = false;
      const finish = (value: ClaudeCodeRunResult | Error, isError = false) => {
        if (settled) {
          return;
        }
        settled = true;
        this.proc = null;
        if (isError) {
          reject(value);
        } else {
          resolve(value as ClaudeCodeRunResult);
        }
      };

      const proc = spawn(cmd, args, {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
        windowsHide: true,
      });
      this.proc = proc;
      let exitCode = this.aborted ? 130 : 1;
      let exitSignal: NodeJS.Signals | null = null;

      const emitUpdate = () => {
        onUpdate?.({
          stdout: this.stdout,
          stderr: this.stderr,
          combinedText: this.buildCombinedText(),
        });
      };

      proc.on("error", (error: NodeJS.ErrnoException) => {
        const message = error.code === "ENOENT"
          ? "Claude Code CLI not found. Install the official `claude` CLI and make sure it is on PATH."
          : `Failed to start Claude Code: ${error.message}`;
        finish(new Error(message), true);
      });

      proc.stdout?.on("data", (chunk: Buffer) => {
        this.stdout += chunk.toString();
        emitUpdate();
      });

      proc.stderr?.on("data", (chunk: Buffer) => {
        this.stderr += chunk.toString();
        emitUpdate();
      });

      proc.on("exit", (code, signal) => {
        exitCode = code ?? (this.aborted ? 130 : 1);
        exitSignal = signal;
      });

      proc.on("close", () => {
        finish({
          stdout: this.stdout,
          stderr: this.stderr,
          combinedText: this.buildCombinedText(),
          exitCode,
          signal: exitSignal,
          aborted: this.aborted,
        });
      });
    });
  }

  abort(): void {
    this.aborted = true;

    if (!this.proc) {
      return;
    }

    try {
      if (process.platform === "win32" && typeof this.proc.pid === "number") {
        const killer = spawn("taskkill", ["/pid", String(this.proc.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("error", () => {
          try {
            this.proc?.kill();
          } catch {
            // Ignore kill failures for already-exited processes.
          }
        });
        return;
      }

      this.proc.kill();
    } catch {
      // Ignore kill failures for already-exited processes.
    }
  }

  private buildCombinedText(): string {
    const stdout = this.stdout.trimEnd();
    const stderr = this.stderr.trimEnd();
    if (stdout && stderr) {
      return `${stdout}\n${stderr}`;
    }
    return stdout || stderr;
  }
}
