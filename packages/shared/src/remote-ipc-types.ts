/**
 * IPC contract between the Electron renderer and the main process for the
 * "Mobile" settings surface. Kept in `@picode/shared` so both sides reference
 * identical shapes.
 *
 * Naming: every channel is `pi:remote:*`. This keeps the existing `pi:*`
 * convention and makes it obvious which methods belong to the remote-server
 * feature.
 */

/**
 * A device (by Tailscale hostname) that has been explicitly trusted by the
 * user to connect to the desktop remote server. Mirrors the on-disk shape
 * stored in `~/.pi-code/mobile-devices.json`.
 */
export interface TrustedDevice {
  hostname: string;
  userLogin: string;
  label?: string;
  /** ISO timestamp of first trust. */
  trustedAt: string;
  /** ISO timestamp of last successful connection, if any. */
  lastSeenAt?: string;
}

/**
 * A device that attempted to connect while not in the trust list. Surfaced
 * to the renderer via `pi:remote:pending-trust` so the user can accept or
 * reject it from the Settings UI.
 */
export interface PendingTrustRequest {
  hostname: string;
  userLogin: string;
  /** ISO timestamp of the first time we saw this device attempt a connection. */
  firstSeenAt: string;
}

/** Why the remote server is (not) running. */
export type RemoteServerReason =
  | "ok"
  | "disabled_by_user"
  | "disabled_by_env"
  | "disabled_by_crash_loop"
  | "tailscale_unavailable"
  | "start_failed";

export interface RemoteServerStatus {
  /** The persisted user-facing enable flag. */
  enabled: boolean;
  /** Current high-level state. `ok` means enabled and listening. */
  reason: RemoteServerReason;
  /** True iff the server has actually bound and is accepting connections. */
  listening: boolean;
  /** Reachable URL for the mobile client, e.g. `http://100.x.y.z:43117`. */
  url: string | null;
  /** Current bytes held across replay buffers — diagnostic only. */
  bytesBuffered: number;
  /** Number of connected mobile WebSocket clients. */
  activeConnections: number;
  /** Last error surfaced during start/stop, if any. */
  lastError: string | null;
}

export interface RemoteSetEnabledResult {
  ok: boolean;
  /** Error message when `ok === false`. */
  message?: string;
  /** The status snapshot after the toggle attempt. */
  status: RemoteServerStatus;
}

export type NtfyNotificationCategory = "approval" | "completed" | "error";

export type NtfyPriority = 1 | 2 | 3 | 4 | 5;

export type NtfyPriorityConfig = Partial<Record<NtfyNotificationCategory, NtfyPriority>>;

export interface NtfyConfig {
  enabled: boolean;
  topicUrl: string | null;
  priorities?: NtfyPriorityConfig;
}

// ── IPC channel name constants ──────────────────────────────────────────────

export const PI_REMOTE_STATUS_CHANNEL = "pi:remote:status" as const;
export const PI_REMOTE_DEVICES_CHANNEL = "pi:remote:devices-changed" as const;
export const PI_REMOTE_PENDING_TRUST_CHANNEL = "pi:remote:pending-trust" as const;

// ── Renderer-side bridge surface ────────────────────────────────────────────

/**
 * The methods added to `PiCodeBridge` (and therefore to `window.piCode`) for
 * driving the remote server from the renderer Settings UI. These are wired
 * up as individual `ipcMain.handle("pi:remote:<method>", ...)` handlers in
 * main.ts.
 */
export interface PiCodeRemoteBridge {
  remoteGetStatus(): Promise<RemoteServerStatus>;
  remoteSetEnabled(enabled: boolean): Promise<RemoteSetEnabledResult>;
  remoteListDevices(): Promise<TrustedDevice[]>;
  remoteTrustDevice(input: {
    hostname: string;
    userLogin: string;
    label?: string;
  }): Promise<TrustedDevice>;
  remoteRevokeDevice(hostname: string): Promise<{ ok: boolean }>;
  remoteListPendingTrust(): Promise<PendingTrustRequest[]>;
  remoteDismissPendingTrust(hostname: string): Promise<void>;
  remoteGetNtfyConfig(): Promise<NtfyConfig>;
  remoteSetNtfyConfig(config: NtfyConfig): Promise<{ ok: boolean; message?: string; config: NtfyConfig }>;
  remoteTestNtfy(): Promise<{ ok: boolean; message?: string }>;

  onRemoteStatusChanged(callback: (status: RemoteServerStatus) => void): () => void;
  onRemoteDevicesChanged(callback: (devices: TrustedDevice[]) => void): () => void;
  onRemotePendingTrust(callback: (pending: PendingTrustRequest[]) => void): () => void;
}
