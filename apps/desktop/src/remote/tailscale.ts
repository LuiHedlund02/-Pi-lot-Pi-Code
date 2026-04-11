import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Cross-platform Tailscale wrapper.
 *
 * We deliberately shell out to the `tailscale` CLI rather than parse interface
 * names from `os.networkInterfaces()`. The architecture review explicitly
 * called out interface-name detection as fragile (Windows: `Tailscale`, macOS:
 * `utun*`, Linux: `tailscale0`), and the `tailscale` CLI is the supported
 * cross-platform way to ask "what is my tailnet identity, and who is this
 * peer connecting to me?"
 *
 * If Tailscale is not installed or not running, every function rejects with
 * a descriptive error. Callers should treat that as "remote server cannot
 * start" and surface it cleanly to the user, NOT fall back to binding 0.0.0.0.
 */

const TAILSCALE_BIN = process.platform === "win32" ? "tailscale.exe" : "tailscale";
const EXEC_TIMEOUT_MS = 5_000;

export interface TailscaleSelfStatus {
  /** Tailnet IPv4 address of *this* machine, e.g. "100.x.y.z". */
  ipv4: string;
  /** Stable Tailscale node name (FQDN inside the tailnet). */
  hostname: string;
  /** Tailnet user identity (e.g. "alice@github" or "alice@example.com"). */
  userLogin: string | null;
}

export interface TailscalePeerIdentity {
  /** Tailnet node name of the peer. */
  hostname: string;
  /** Tailnet user identity of the peer. */
  userLogin: string;
}

interface RawStatusJson {
  Self?: {
    TailscaleIPs?: string[];
    HostName?: string;
    UserID?: number;
    DNSName?: string;
  };
  User?: Record<string, { LoginName?: string }>;
  Peer?: Record<
    string,
    {
      TailscaleIPs?: string[];
      HostName?: string;
      DNSName?: string;
      UserID?: number;
    }
  >;
  BackendState?: string;
}

async function runTailscale(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync(TAILSCALE_BIN, args, {
      timeout: EXEC_TIMEOUT_MS,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to run \`${TAILSCALE_BIN} ${args.join(" ")}\`: ${reason}. ` +
        "Is Tailscale installed and running?",
    );
  }
}

let cachedRawStatus: { fetchedAt: number; raw: RawStatusJson } | null = null;
const STATUS_CACHE_TTL_MS = 2_000;

async function fetchRawStatus(force = false): Promise<RawStatusJson> {
  const now = Date.now();
  if (!force && cachedRawStatus && now - cachedRawStatus.fetchedAt < STATUS_CACHE_TTL_MS) {
    return cachedRawStatus.raw;
  }

  const json = await runTailscale(["status", "--json"]);
  let raw: RawStatusJson;
  try {
    raw = JSON.parse(json);
  } catch (error) {
    throw new Error(`tailscale status returned invalid JSON: ${(error as Error).message}`);
  }

  if (raw.BackendState && raw.BackendState !== "Running") {
    throw new Error(`Tailscale is not in Running state (current: ${raw.BackendState}).`);
  }

  cachedRawStatus = { fetchedAt: now, raw };
  return raw;
}

/**
 * Returns the local node's Tailscale identity. Throws if Tailscale isn't
 * installed, isn't running, or hasn't joined a tailnet yet.
 */
export async function getSelfStatus(): Promise<TailscaleSelfStatus> {
  const raw = await fetchRawStatus(true);
  const self = raw.Self;
  if (!self) {
    throw new Error("tailscale status did not include a Self entry. Is the daemon running?");
  }

  const ipv4 = (self.TailscaleIPs ?? []).find((ip) => ip.includes("."));
  if (!ipv4) {
    throw new Error("Tailscale Self has no IPv4 address. Cannot bind remote server.");
  }

  const hostname = self.DNSName ?? self.HostName ?? "unknown";
  const userLogin = self.UserID != null ? raw.User?.[String(self.UserID)]?.LoginName ?? null : null;

  return { ipv4, hostname, userLogin };
}

/**
 * Look up the tailnet identity of a peer by its tailnet IP.
 *
 * Used on every incoming connection to the remote server: we extract the
 * peer's IP from the socket, ask Tailscale "who is this?", and only let the
 * connection proceed if the peer's user identity matches our own. This is
 * the entire authentication story — no passwords, no tokens, no pairing.
 *
 * Returns `null` if the peer is not in our tailnet (e.g. localhost during
 * dev, or a stray packet that somehow reached the bound interface).
 */
export async function whoisPeer(peerIp: string): Promise<TailscalePeerIdentity | null> {
  const raw = await fetchRawStatus();
  const peers = raw.Peer ?? {};

  for (const peer of Object.values(peers)) {
    const ips = peer.TailscaleIPs ?? [];
    if (!ips.includes(peerIp)) continue;

    const hostname = peer.DNSName ?? peer.HostName ?? "unknown";
    const userLogin = peer.UserID != null ? raw.User?.[String(peer.UserID)]?.LoginName ?? null : null;
    if (!userLogin) {
      // Peer found but no user mapping — treat as untrusted.
      return null;
    }
    return { hostname, userLogin };
  }

  // Maybe the request came from Self (e.g. dev loopback over Tailscale IP).
  const self = raw.Self;
  if (self?.TailscaleIPs?.includes(peerIp)) {
    const hostname = self.DNSName ?? self.HostName ?? "unknown";
    const userLogin = self.UserID != null ? raw.User?.[String(self.UserID)]?.LoginName ?? null : null;
    if (userLogin) {
      return { hostname, userLogin };
    }
  }

  return null;
}

/**
 * Returns true if the peer's tailnet user matches the local user. This is
 * the trust check that gates every remote API call: same tailnet user means
 * "this is one of my devices", different (or unknown) means "reject".
 *
 * Even when this returns true, the desktop UI still must explicitly trust
 * each new device on first connect — see `device-registry.ts`.
 */
export async function isPeerSameUser(peerIp: string): Promise<{
  trusted: boolean;
  identity: TailscalePeerIdentity | null;
}> {
  const [self, peer] = await Promise.all([getSelfStatus(), whoisPeer(peerIp)]);
  if (!peer || !self.userLogin) {
    return { trusted: false, identity: peer };
  }
  return { trusted: peer.userLogin === self.userLogin, identity: peer };
}
