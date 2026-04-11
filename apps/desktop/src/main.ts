import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import http from "node:http";
import path from "node:path";
import {
  PI_CHANNEL_PREFIX,
  PI_EXTENSION_UI_REQUEST_CHANNEL,
  PI_PREVIEW_DETECT_SERVER_CHANNEL,
  PI_PREVIEW_PRELOAD_PATH_CHANNEL,
  PI_REMOTE_DEVICES_CHANNEL,
  PI_REMOTE_PENDING_TRUST_CHANNEL,
  PI_REMOTE_STATUS_CHANNEL,
  PI_SESSION_EVENT_CHANNEL,
  PI_SESSION_LIST_CHANGED_CHANNEL,
  PI_UTILITY_STATUS_CHANNEL,
  PI_WORKSPACE_LIST_CHANGED_CHANNEL,
} from "@picode/shared";
import type {
  NtfyConfig,
  PendingTrustRequest,
  RemoteServerReason,
  RemoteServerStatus,
  RemoteSetEnabledResult,
  TrustedDevice,
} from "@picode/shared";
import { DeviceRegistry } from "./remote/device-registry";
import { RemoteFeatureFlag } from "./remote/feature-flag";
import { NtfyDispatcher } from "./remote/ntfy-dispatcher";
import { RemoteServer } from "./remote/server";
import { syncShellEnvironment } from "./shell-env";
import { UtilityGateway } from "./utility-gateway";

const utilityEntry = path.join(__dirname, "utility.js");
const isDev = !app.isPackaged;

let mainWindow: BrowserWindow | null = null;
let gateway: UtilityGateway | null = null;
let remoteServer: RemoteServer | null = null;
const deviceRegistry = new DeviceRegistry();
const remoteFlag = new RemoteFeatureFlag();
const ntfyDispatcher = new NtfyDispatcher();
let lastRemoteError: string | null = null;
let lastRemoteReason: RemoteServerReason = "disabled_by_user";
const pendingTrust = new Map<string, PendingTrustRequest>();
const sessionRunState = new Map<string, "idle" | "running" | "error">();

/**
 * Methods auto-bound to `pi:<method>` IPC channels. Each handler simply
 * forwards the call into the gateway, which routes it to the utility process.
 *
 * Methods that need main-process side effects (pickFolder, openExternal,
 * preview detection, extension UI coordination) are registered explicitly below.
 */
const proxyMethods = [
  "listWorkspaces",
  "addWorkspace",
  "removeWorkspace",
  "renameWorkspace",
  "setWorkspaceTags",
  "getWorkspace",
  "listSessions",
  "createSession",
  "openSession",
  "getHistoricalToolPayload",
  "getSubagentResultDetails",
  "deleteSession",
  "renameSession",
  "prompt",
  "runClaudeCode",
  "getCommands",
  "abort",
  "steer",
  "followUp",
  "compact",
  "setModel",
  "setThinkingLevel",
  "getAvailableModels",
  "getConfiguredProviders",
  "setApiKey",
  "removeApiKey",
  "getSettings",
  "updateSettings",
] as const;

function sendToRenderer(channel: string, ...args: unknown[]): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send(channel, ...args);
}

async function loadRenderer(window: BrowserWindow): Promise<void> {
  const devUrl = process.env.VITE_DEV_SERVER_URL ?? process.env.ELECTRON_RENDERER_URL ?? "http://localhost:5173";

  if (isDev) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await window.loadURL(devUrl);
        return;
      } catch {
        if (attempt < 19) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
    }

    throw new Error(`Failed to load renderer from ${devUrl}`);
  }

  await window.loadFile(path.join(process.resourcesPath, "renderer", "index.html"));
}

const previewPorts = [3000, 3001, 5173, 5174, 4173, 8080] as const;

function probeHttpServer(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: boolean) => {
      if (settled) {
        return;
      }

      settled = true;
      resolve(result);
    };

    const request = http.get(
      {
        host: "127.0.0.1",
        port,
        path: "/",
      },
      (response) => {
        response.resume();
        finish(true);
      },
    );

    request.setTimeout(500, () => {
      request.destroy();
      finish(false);
    });

    request.on("error", () => {
      finish(false);
    });
  });
}

async function detectPreviewServer(_workspaceCwd: string): Promise<{ url: string } | null> {
  for (const port of previewPorts) {
    if (await probeHttpServer(port)) {
      return { url: `http://127.0.0.1:${port}` };
    }
  }

  return null;
}

function buildStatusSnapshot(): RemoteServerStatus {
  const enabled = remoteFlag.getEnabled();
  const serverStatus = remoteServer?.getStatus();
  return {
    enabled,
    reason: lastRemoteReason,
    listening: serverStatus?.listening ?? false,
    url: serverStatus?.url ?? null,
    bytesBuffered: serverStatus?.bytesBuffered ?? 0,
    activeConnections: serverStatus?.activeConnections ?? 0,
    lastError: lastRemoteError,
  };
}

function broadcastStatus(): void {
  sendToRenderer(PI_REMOTE_STATUS_CHANNEL, buildStatusSnapshot());
}

function getNtfyPriority(category: "approval" | "completed" | "error", fallback: 1 | 2 | 3 | 4 | 5): 1 | 2 | 3 | 4 | 5 {
  return ntfyDispatcher.getConfig().priorities?.[category] ?? fallback;
}

async function startRemoteServer(): Promise<{ ok: boolean; error?: string }> {
  if (!gateway) {
    lastRemoteReason = "start_failed";
    lastRemoteError = "Utility gateway is not initialised";
    broadcastStatus();
    return { ok: false, error: lastRemoteError };
  }
  if (remoteServer) {
    return { ok: true };
  }

  try {
    remoteFlag.markStarting();
    const server = new RemoteServer({
      gateway,
      registry: deviceRegistry,
      flag: remoteFlag,
      serverName: "pi-code-desktop",
      serverVersion: app.getVersion(),
      port: remoteFlag.getPreferredPort() ?? undefined,
      onPendingTrust: (input) => {
        pendingTrust.set(input.hostname, input);
        sendToRenderer(PI_REMOTE_PENDING_TRUST_CHANNEL, [...pendingTrust.values()]);
      },
      onListening: (info) => {
        lastRemoteReason = "ok";
        lastRemoteError = null;
        remoteFlag.setPreferredPort(info.port);
        broadcastStatus();
      },
    });
    await server.start();
    remoteServer = server;
    remoteFlag.markRunning();
    lastRemoteReason = "ok";
    lastRemoteError = null;
    broadcastStatus();
    return { ok: true };
  } catch (error) {
    remoteServer = null;
    remoteFlag.markStopped();
    const message = error instanceof Error ? error.message : String(error);
    if (message.toLowerCase().includes("tailscale")) {
      lastRemoteReason = "tailscale_unavailable";
    } else {
      lastRemoteReason = "start_failed";
    }
    lastRemoteError = message;
    broadcastStatus();
    return { ok: false, error: message };
  }
}

async function stopRemoteServer(): Promise<void> {
  if (!remoteServer) {
    lastRemoteReason = remoteFlag.getEnabled() ? lastRemoteReason : "disabled_by_user";
    remoteFlag.markStopped();
    broadcastStatus();
    return;
  }
  try {
    await remoteServer.stop();
  } catch (error) {
    console.error("[remote] stop failed:", error);
  }
  remoteServer = null;
  remoteFlag.markStopped();
  lastRemoteReason = remoteFlag.getEnabled() ? lastRemoteReason : "disabled_by_user";
  broadcastStatus();
}

async function createWindow(): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#09090b",
    title: "Pi Code",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

  mainWindow = window;
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  await loadRenderer(window);
  // Replay the most recent utility status to the freshly-loaded renderer so
  // it doesn't sit in an unknown state if the gateway has already settled.
  const status = gateway?.status;
  if (status) {
    window.webContents.send(PI_UTILITY_STATUS_CHANNEL, status);
  }
  return window;
}

function registerHandlers(): void {
  for (const method of proxyMethods) {
    ipcMain.handle(`${PI_CHANNEL_PREFIX}${method}`, async (_event, ...params: unknown[]) => {
      if (!gateway) {
        throw new Error("Utility gateway is not initialised.");
      }
      return gateway.call(method, ...params);
    });
  }

  ipcMain.handle(`${PI_CHANNEL_PREFIX}respondToExtensionUI`, async (_event, requestId: string, response: unknown) => {
    if (!gateway) {
      throw new Error("Utility gateway is not initialised.");
    }

    if (remoteServer) {
      const outcome = remoteServer.tryResolveFromLocal(requestId, response);
      if (!outcome.ok) {
        return undefined;
      }
    }

    return gateway.call("respondToExtensionUI", requestId, response);
  });

  ipcMain.handle(`${PI_CHANNEL_PREFIX}pickFolder`, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
    });

    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle(`${PI_CHANNEL_PREFIX}openExternal`, async (_event, url: string) => {
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle(`${PI_CHANNEL_PREFIX}getAppVersion`, () => app.getVersion());
  ipcMain.handle(PI_PREVIEW_PRELOAD_PATH_CHANNEL, () => path.join(__dirname, "preload-preview.js"));
  ipcMain.handle(PI_PREVIEW_DETECT_SERVER_CHANNEL, async (_event, workspaceCwd: string) => detectPreviewServer(workspaceCwd));

  ipcMain.handle("pi:remote:getStatus", async (): Promise<RemoteServerStatus> => {
    return buildStatusSnapshot();
  });

  ipcMain.handle("pi:remote:setEnabled", async (_event, enabled: boolean): Promise<RemoteSetEnabledResult> => {
    remoteFlag.setEnabled(enabled);
    if (enabled) {
      const result = await startRemoteServer();
      return { ok: result.ok, message: result.error, status: buildStatusSnapshot() };
    }

    await stopRemoteServer();
    return { ok: true, status: buildStatusSnapshot() };
  });

  ipcMain.handle("pi:remote:listDevices", async (): Promise<TrustedDevice[]> => {
    return deviceRegistry.list();
  });

  ipcMain.handle(
    "pi:remote:trustDevice",
    async (_event, input: { hostname: string; userLogin: string; label?: string }): Promise<TrustedDevice> => {
      const device = deviceRegistry.trust(input);
      pendingTrust.delete(input.hostname);
      sendToRenderer(PI_REMOTE_DEVICES_CHANNEL, deviceRegistry.list());
      sendToRenderer(PI_REMOTE_PENDING_TRUST_CHANNEL, [...pendingTrust.values()]);
      return device;
    },
  );

  ipcMain.handle("pi:remote:revokeDevice", async (_event, hostname: string): Promise<{ ok: boolean }> => {
    const ok = deviceRegistry.revoke(hostname);
    sendToRenderer(PI_REMOTE_DEVICES_CHANNEL, deviceRegistry.list());
    return { ok };
  });

  ipcMain.handle("pi:remote:listPendingTrust", async (): Promise<PendingTrustRequest[]> => {
    return [...pendingTrust.values()];
  });

  ipcMain.handle("pi:remote:dismissPendingTrust", async (_event, hostname: string): Promise<void> => {
    pendingTrust.delete(hostname);
    sendToRenderer(PI_REMOTE_PENDING_TRUST_CHANNEL, [...pendingTrust.values()]);
  });

  ipcMain.handle("pi:remote:getNtfyConfig", async () => ntfyDispatcher.getConfig());

  ipcMain.handle("pi:remote:setNtfyConfig", async (_event, config: NtfyConfig) => {
    try {
      ntfyDispatcher.setConfig(config);
      return { ok: true, config: ntfyDispatcher.getConfig() };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
        config: ntfyDispatcher.getConfig(),
      };
    }
  });

  ipcMain.handle("pi:remote:testNtfy", async () => {
    return new Promise<{ ok: boolean; message?: string }>((resolve) => {
      if (!ntfyDispatcher.enabled()) {
        resolve({ ok: false, message: "Ntfy is not configured. Set a topic URL first." });
        return;
      }
      ntfyDispatcher.send({
        title: "Pi Code test",
        body: "If you see this on your phone, ntfy is wired up correctly.",
        priority: 3,
        tags: ["hammer_and_wrench"],
      });
      resolve({ ok: true });
    });
  });
}

function createGateway(): UtilityGateway {
  return new UtilityGateway(utilityEntry, {
    onSessionEvent: (event) => {
      sendToRenderer(PI_SESSION_EVENT_CHANNEL, event);
      remoteServer?.publishSessionEvent(event);

      if (event.type === "status") {
        const previous = sessionRunState.get(event.sessionPath);
        sessionRunState.set(event.sessionPath, event.status);

        if (
          ntfyDispatcher.enabled() &&
          previous === "running" &&
          event.status === "idle" &&
          !ntfyDispatcher.isThrottled(event.sessionPath)
        ) {
          ntfyDispatcher.send({
            title: "Pi Code: task complete",
            body: "Your agent finished its work.",
            priority: getNtfyPriority("completed", 3),
            tags: ["white_check_mark"],
          });
        }

        if (
          ntfyDispatcher.enabled() &&
          event.status === "error" &&
          !ntfyDispatcher.isThrottled(event.sessionPath)
        ) {
          ntfyDispatcher.send({
            title: "Pi Code: session error",
            body: event.error ?? "An error occurred.",
            priority: getNtfyPriority("error", 4),
            tags: ["x"],
          });
        }

        return;
      }

      if (
        event.type === "error" &&
        ntfyDispatcher.enabled() &&
        !ntfyDispatcher.isThrottled(event.sessionPath)
      ) {
        sessionRunState.set(event.sessionPath, "error");
        ntfyDispatcher.send({
          title: "Pi Code: session error",
          body: event.error,
          priority: getNtfyPriority("error", 4),
          tags: ["x"],
        });
      }
    },
    onSessionListChanged: (workspaceId, sessions) => {
      sendToRenderer(PI_SESSION_LIST_CHANGED_CHANNEL, workspaceId, sessions);
      remoteServer?.publishSessionListChanged(workspaceId, sessions);
    },
    onWorkspaceListChanged: (workspaces) => {
      sendToRenderer(PI_WORKSPACE_LIST_CHANGED_CHANNEL, workspaces);
    },
    onExtensionUIRequest: (request) => {
      sendToRenderer(PI_EXTENSION_UI_REQUEST_CHANNEL, request);
      remoteServer?.publishExtensionUIRequest(request);
      if (ntfyDispatcher.enabled() && !ntfyDispatcher.isThrottled(request.sessionPath)) {
        ntfyDispatcher.send({
          title: "Pi Code: approval needed",
          body: `Session is waiting for your decision (${request.type}).`,
          priority: getNtfyPriority("approval", 4),
          tags: ["warning"],
        });
      }
    },
    onStatus: (status) => sendToRenderer(PI_UTILITY_STATUS_CHANNEL, status),
  });
}

async function bootstrap(): Promise<void> {
  syncShellEnvironment();
  registerHandlers();
  gateway = createGateway();
  gateway.start();

  deviceRegistry.load();
  remoteFlag.load();
  ntfyDispatcher.load();
  const decision = remoteFlag.evaluateAtBoot();
  lastRemoteReason = decision.reason;
  if (decision.enabled) {
    await startRemoteServer();
  }

  await createWindow();
}

app.whenReady().then(() => {
  void bootstrap().catch((error) => {
    console.error(error);
    app.quit();
  });
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});

app.on("before-quit", async (event) => {
  if (remoteServer) {
    event.preventDefault();
    await stopRemoteServer();
    gateway?.shutdown();
    app.quit();
    return;
  }
  gateway?.shutdown();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
