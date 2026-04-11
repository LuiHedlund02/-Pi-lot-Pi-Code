/**
 * Pi agent RPC client.
 * Spawns `pi --mode rpc` as a child process and communicates via JSON lines over stdin/stdout.
 * This gives us the FULL Pi experience: extensions, subagents, skills, AGENTS.md, etc.
 */

import { spawn, type ChildProcess } from "node:child_process";
import type { ModelInfo } from "@picode/shared";

type RpcCallback = (data: any) => void;

export class PiRpcClient {
  private proc: ChildProcess | null = null;
  private buffer = "";
  private requestId = 0;
  private pendingRequests = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private eventListeners = new Set<(event: any) => void>();
  private extensionUIListeners = new Set<(request: any) => void>();
  private sessionPath: string | null = null;
  private _isStreaming = false;

  get isStreaming() { return this._isStreaming; }

  /**
   * Spawn pi --mode rpc for a given session.
   */
  async start(cwd: string, sessionPath?: string): Promise<void> {
    if (this.proc) this.stop();

    this.sessionPath = sessionPath ?? null;
    const isWin = process.platform === "win32";
    const cmd = isWin ? (process.env.ComSpec || "cmd.exe") : "pi";
    const piArgs = ["--mode", "rpc"];
    if (sessionPath) {
      piArgs.push("--session", sessionPath);
    } else {
      piArgs.push("--no-session");
    }
    const args = isWin ? ["/c", "pi", ...piArgs] : piArgs;

    this.proc = spawn(cmd, args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
      windowsHide: true,
    });

    this.proc.on("error", (err) => {
      console.error("[pi-rpc] spawn error:", err.message);
    });

    this.proc.on("exit", (code) => {
      console.log("[pi-rpc] process exited with code", code);
      this.proc = null;
      // Reject all pending requests
      for (const [, pending] of this.pendingRequests) {
        pending.reject(new Error("Pi process exited"));
      }
      this.pendingRequests.clear();
    });

    this.proc.stdout?.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString();
      this.processBuffer();
    });

    this.proc.stderr?.on("data", (chunk: Buffer) => {
      // Pi stderr is informational, log it
      const text = chunk.toString().trim();
      if (text) console.log("[pi-rpc-stderr]", text);
    });
  }

  stop(): void {
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
    this.buffer = "";
    this._isStreaming = false;
  }

  /**
   * Subscribe to agent events (streaming updates, tool executions, etc.)
   */
  onEvent(listener: (event: any) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /**
   * Subscribe to extension UI requests (select, confirm, input dialogs).
   */
  onExtensionUI(listener: (request: any) => void): () => void {
    this.extensionUIListeners.add(listener);
    return () => this.extensionUIListeners.delete(listener);
  }

  // ── Commands ──

  async prompt(message: string, images?: any[]): Promise<void> {
    const cmd: any = { type: "prompt", message };
    if (images?.length) cmd.images = images;
    if (this._isStreaming) cmd.streamingBehavior = "followUp";
    await this.sendCommand(cmd);
  }

  async abort(): Promise<void> {
    await this.sendCommand({ type: "abort" });
  }

  async steer(message: string): Promise<void> {
    await this.sendCommand({ type: "steer", message });
  }

  async followUp(message: string): Promise<void> {
    await this.sendCommand({ type: "follow_up", message });
  }

  async getState(): Promise<any> {
    const resp = await this.sendCommand({ type: "get_state" });
    return resp.data;
  }

  async getAvailableModels(): Promise<ModelInfo[]> {
    const resp = await this.sendCommand({ type: "get_available_models" });
    const models = resp.data?.models ?? [];
    return models.map((m: any): ModelInfo => ({
      provider: typeof m.provider === "string" ? m.provider : m.provider?.name ?? "unknown",
      modelId: m.id,
      name: m.name || m.id,
      reasoning: m.reasoning ?? false,
      contextWindow: m.contextWindow ?? 0,
      cost: { input: m.cost?.input ?? 0, output: m.cost?.output ?? 0 },
      available: true,
    }));
  }

  async setModel(provider: string, modelId: string): Promise<any> {
    const resp = await this.sendCommand({ type: "set_model", provider, modelId });
    return resp.data;
  }

  async setThinkingLevel(level: string): Promise<void> {
    await this.sendCommand({ type: "set_thinking_level", level });
  }

  async compact(customInstructions?: string): Promise<void> {
    const cmd: any = { type: "compact" };
    if (customInstructions) cmd.customInstructions = customInstructions;
    await this.sendCommand(cmd);
  }

  async getSessionStats(): Promise<any> {
    const resp = await this.sendCommand({ type: "get_session_stats" });
    return resp.data;
  }

  async newSession(parentSession?: string): Promise<void> {
    const cmd: any = { type: "new_session" };
    if (parentSession) cmd.parentSession = parentSession;
    await this.sendCommand(cmd);
  }

  async switchSession(sessionPath: string): Promise<void> {
    await this.sendCommand({ type: "switch_session", sessionPath });
    this.sessionPath = sessionPath;
  }

  async setSessionName(name: string): Promise<void> {
    await this.sendCommand({ type: "set_session_name", name });
  }

  async getCommands(): Promise<any[]> {
    const resp = await this.sendCommand({ type: "get_commands" });
    return resp.data?.commands ?? [];
  }

  async getMessages(): Promise<any[]> {
    const resp = await this.sendCommand({ type: "get_messages" });
    return resp.data?.messages ?? [];
  }

  /**
   * Respond to an extension UI dialog request.
   */
  respondToExtensionUI(id: string, response: any): void {
    const msg: any = { type: "extension_ui_response", id };
    if (response === null || response === undefined) {
      msg.cancelled = true;
    } else if (typeof response === "boolean") {
      msg.confirmed = response;
    } else {
      msg.value = response;
    }
    this.send(msg);
  }

  // ── Internal ──

  private nextId(): string {
    return `req-${++this.requestId}`;
  }

  private send(obj: any): void {
    if (!this.proc?.stdin?.writable) {
      throw new Error("Pi process is not running");
    }
    this.proc.stdin.write(JSON.stringify(obj) + "\n");
  }

  private sendCommand(cmd: any): Promise<any> {
    const id = this.nextId();
    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });
      this.send({ ...cmd, id });
      // Timeout after 5 minutes
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error(`Pi RPC command timed out: ${cmd.type}`));
        }
      }, 5 * 60 * 1000);
    });
  }

  private processBuffer(): void {
    while (true) {
      const nl = this.buffer.indexOf("\n");
      if (nl === -1) break;
      let line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (!line) continue;

      try {
        const msg = JSON.parse(line);
        this.handleMessage(msg);
      } catch {
        console.warn("[pi-rpc] non-JSON line:", line.substring(0, 200));
      }
    }
  }

  private handleMessage(msg: any): void {
    // Command response
    if (msg.type === "response" && msg.id) {
      const pending = this.pendingRequests.get(msg.id);
      if (pending) {
        this.pendingRequests.delete(msg.id);
        if (msg.success) {
          pending.resolve(msg);
        } else {
          pending.reject(new Error(msg.error || `Command failed: ${msg.command}`));
        }
      }
      return;
    }

    // Extension UI request
    if (msg.type === "extension_ui_request") {
      for (const listener of this.extensionUIListeners) {
        listener(msg);
      }
      return;
    }

    // Track streaming state
    if (msg.type === "agent_start") this._isStreaming = true;
    if (msg.type === "agent_end") this._isStreaming = false;

    // Agent event — forward to listeners
    for (const listener of this.eventListeners) {
      listener(msg);
    }
  }
}
