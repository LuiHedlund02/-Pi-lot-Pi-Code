// Electron utility process entry point.
// In Electron's utilityProcess, communication happens through process.parentPort
// (not worker_threads parentPort).

import type { UtilityRequest, UtilityResponse } from "@picode/shared";
import { AgentHost } from "./utility/agent-host";

// process.parentPort is available in Electron utility processes
const port = (process as any).parentPort;

if (!port) {
  // eslint-disable-next-line no-console
  console.error("Utility: parentPort is not available. Are we running inside Electron utilityProcess?");
  process.exit(1);
}

const agentHost = new AgentHost({
  onEvent: (event) => {
    port.postMessage({ type: "event", event });
  },
  onSessionListChanged: (workspaceId, sessions) => {
    port.postMessage({ type: "session_list_changed", workspaceId, sessions });
  },
  onWorkspaceListChanged: (workspaces) => {
    port.postMessage({ type: "workspace_list_changed", workspaces });
  },
  onExtensionUIRequest: (request) => {
    port.postMessage({ type: "extension_ui_request", request });
  },
});

port.on("message", async (messageEvent: any) => {
  // Electron's utilityProcess wraps messages in a MessageEvent-like object
  const message = messageEvent?.data ?? messageEvent;

  if (!message || typeof message !== "object") {
    return;
  }

  const request = message as Partial<UtilityRequest>;
  if (typeof request.id !== "string" || typeof request.method !== "string" || !Array.isArray(request.params)) {
    return;
  }

  try {
    const result = await agentHost.handleRequest(request.method, request.params);
    const response: UtilityResponse = {
      id: request.id,
      ok: true,
      result,
    };
    port.postMessage(response);
  } catch (error) {
    const response: UtilityResponse = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : "Unknown utility error",
    };
    port.postMessage(response);
  }
});

// Signal readiness
port.postMessage({ type: "ready" });
