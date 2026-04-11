import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Allowlist of trusted Tailscale node names that may connect to the remote
 * server. Tailscale `whois` already proves "this peer is on my tailnet under
 * my user account" — but the architecture review insisted on a *second* layer:
 * the human must explicitly trust each device on first connect, on the desktop
 * UI, before that device can do anything beyond saying hello.
 *
 * Without this layer, any tailnet device the user owns (or any device added
 * to the tailnet by mistake) automatically becomes a Pi Code remote. With it,
 * the answer to "I added a new laptop to my tailnet, can it suddenly drive
 * my coding agent?" is "no, you have to click Trust on the desktop first."
 *
 * Storage: a small JSON file at `~/.pi-code/mobile-devices.json`. Single-user,
 * no encryption needed beyond the OS file permissions on the home directory.
 */

export interface TrustedDevice {
  /** Tailscale node hostname (e.g. "iphone-15-pro.tailnet-xxxx.ts.net"). */
  hostname: string;
  /** Tailnet user identity, recorded for audit. */
  userLogin: string;
  /** Optional friendly label set by the user. */
  label?: string;
  /** ISO timestamp of first trust. */
  trustedAt: string;
  /** ISO timestamp of last successful connection. */
  lastSeenAt?: string;
}

interface RegistryFile {
  version: 1;
  devices: TrustedDevice[];
}

const REGISTRY_DIR = path.resolve(os.homedir(), ".pi-code");
const REGISTRY_PATH = path.join(REGISTRY_DIR, "mobile-devices.json");

export class DeviceRegistry {
  private cache: RegistryFile = { version: 1, devices: [] };
  private loaded = false;

  load(): void {
    try {
      if (!fs.existsSync(REGISTRY_PATH)) {
        this.cache = { version: 1, devices: [] };
        this.loaded = true;
        return;
      }
      const raw = fs.readFileSync(REGISTRY_PATH, "utf8");
      const parsed = JSON.parse(raw) as RegistryFile;
      if (parsed.version !== 1 || !Array.isArray(parsed.devices)) {
        throw new Error("Unrecognised registry shape");
      }
      this.cache = parsed;
      this.loaded = true;
    } catch (error) {
      console.error("[remote] device registry load failed, starting empty:", error);
      this.cache = { version: 1, devices: [] };
      this.loaded = true;
    }
  }

  private ensureLoaded(): void {
    if (!this.loaded) this.load();
  }

  private persist(): void {
    fs.mkdirSync(REGISTRY_DIR, { recursive: true });
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify(this.cache, null, 2), "utf8");
  }

  list(): TrustedDevice[] {
    this.ensureLoaded();
    return [...this.cache.devices];
  }

  isTrusted(hostname: string): boolean {
    this.ensureLoaded();
    return this.cache.devices.some((d) => d.hostname === hostname);
  }

  /**
   * Add a device to the trust list. The first-connect "Trust this device?"
   * prompt in the desktop UI calls this once the human clicks Yes.
   */
  trust(input: { hostname: string; userLogin: string; label?: string }): TrustedDevice {
    this.ensureLoaded();
    const existing = this.cache.devices.find((d) => d.hostname === input.hostname);
    if (existing) {
      existing.userLogin = input.userLogin;
      if (input.label) existing.label = input.label;
      this.persist();
      return existing;
    }
    const device: TrustedDevice = {
      hostname: input.hostname,
      userLogin: input.userLogin,
      label: input.label,
      trustedAt: new Date().toISOString(),
    };
    this.cache.devices.push(device);
    this.persist();
    return device;
  }

  /** Revoke trust for a device. Subsequent connects from this hostname will be denied. */
  revoke(hostname: string): boolean {
    this.ensureLoaded();
    const before = this.cache.devices.length;
    this.cache.devices = this.cache.devices.filter((d) => d.hostname !== hostname);
    if (this.cache.devices.length === before) return false;
    this.persist();
    return true;
  }

  /** Drop every trusted device — emergency kill switch. */
  revokeAll(): void {
    this.ensureLoaded();
    this.cache.devices = [];
    this.persist();
  }

  /** Update lastSeenAt for a successful connection. */
  touch(hostname: string): void {
    this.ensureLoaded();
    const device = this.cache.devices.find((d) => d.hostname === hostname);
    if (!device) return;
    device.lastSeenAt = new Date().toISOString();
    this.persist();
  }
}
