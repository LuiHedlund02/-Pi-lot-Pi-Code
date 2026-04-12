import { useEffect, useMemo, useRef, useState } from "react";
import type {
  NtfyConfig,
  NtfyNotificationCategory,
  NtfyPriority,
  PendingTrustRequest,
  RemoteServerStatus,
  TrustedDevice,
} from "@picode/shared";
import { formatTimeAgo } from "@picode/shared";
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import QRCode from "qrcode";
import { api } from "../../api";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

interface StatusPresentation {
  dot: string;
  text: string;
  message: string;
}

type NtfyPriorityDraft = Record<NtfyNotificationCategory, NtfyPriority>;

const NTFY_PRIORITY_FIELDS: Array<{
  key: NtfyNotificationCategory;
  label: string;
  description: string;
  defaultPriority: NtfyPriority;
}> = [
  { key: "approval", label: "Approval requests", description: "Prompts that need your decision.", defaultPriority: 4 },
  { key: "completed", label: "Completed tasks", description: "Sessions that finish successfully.", defaultPriority: 3 },
  { key: "error", label: "Errors", description: "Sessions that fail or hit an error.", defaultPriority: 4 },
];

function getNtfyPriorityDraft(priorities?: NtfyConfig["priorities"]): NtfyPriorityDraft {
  return {
    approval: priorities?.approval ?? 4,
    completed: priorities?.completed ?? 3,
    error: priorities?.error ?? 4,
  };
}

export function RemoteSection() {
  const [status, setStatus] = useState<RemoteServerStatus | null>(null);
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [pending, setPending] = useState<PendingTrustRequest[]>([]);
  const [busy, setBusy] = useState(false);

  // First-connect trust UX
  const [holdHostname, setHoldHostname] = useState<string | null>(null);
  const [exitingHostnames, setExitingHostnames] = useState<Set<string>>(new Set());
  const holdTimerRef = useRef<number | null>(null);

  // Mobile URL copy feedback
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Deep-link QR code (regenerated whenever the mobile URL changes).
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Ntfy.sh config
  const [ntfyConfig, setNtfyConfig] = useState<NtfyConfig | null>(null);
  const [ntfyDraft, setNtfyDraft] = useState<string>("");
  const [ntfyPrioritiesDraft, setNtfyPrioritiesDraft] = useState<NtfyPriorityDraft>(() => getNtfyPriorityDraft());
  const [ntfyBusy, setNtfyBusy] = useState(false);
  const [ntfyTestStatus, setNtfyTestStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const ntfyTestTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [nextStatus, nextDevices, nextPending, nextNtfy] = await Promise.all([
          api.remoteGetStatus(),
          api.remoteListDevices(),
          api.remoteListPendingTrust(),
          api.remoteGetNtfyConfig(),
        ]);

        if (cancelled) {
          return;
        }

        setStatus(nextStatus);
        setDevices(nextDevices);
        setPending(nextPending);
        setNtfyConfig(nextNtfy);
        setNtfyDraft(nextNtfy.topicUrl ?? "");
        setNtfyPrioritiesDraft(getNtfyPriorityDraft(nextNtfy.priorities));
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load remote settings", error);
        }
      }
    };

    const unsubscribeStatus = api.onRemoteStatusChanged((nextStatus) => {
      if (!cancelled) {
        setStatus(nextStatus);
      }
    });
    const unsubscribeDevices = api.onRemoteDevicesChanged((nextDevices) => {
      if (!cancelled) {
        setDevices(nextDevices);
      }
    });
    const unsubscribePending = api.onRemotePendingTrust((nextPending) => {
      if (!cancelled) {
        setPending(nextPending);
      }
    });

    void load();

    return () => {
      cancelled = true;
      unsubscribeStatus();
      unsubscribeDevices();
      unsubscribePending();
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      if (ntfyTestTimerRef.current !== null) {
        clearTimeout(ntfyTestTimerRef.current);
      }
    };
  }, []);

  // Regenerate the QR code any time the listening URL changes.
  // The deep link scheme is `picode://connect?url=<urlencoded>` — the mobile
  // app's handler parses this and auto-saves the URL into its settings.
  useEffect(() => {
    if (!status?.url) {
      setQrDataUrl(null);
      return;
    }
    const deepLink = `picode://connect?url=${encodeURIComponent(status.url)}`;
    let cancelled = false;
    QRCode.toDataURL(deepLink, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 192,
      color: {
        dark: "#f4f4f5", // text.primary on dark bg
        light: "#00000000", // transparent background
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn("QR generation failed", err);
          setQrDataUrl(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [status?.url]);

  // Garbage-collect "exiting" entries once the underlying pending list catches up.
  useEffect(() => {
    if (exitingHostnames.size === 0) {
      return;
    }
    const present = new Set(pending.map((request) => request.hostname));
    let changed = false;
    const next = new Set(exitingHostnames);
    for (const host of exitingHostnames) {
      if (!present.has(host)) {
        next.delete(host);
        changed = true;
      }
    }
    if (changed) {
      setExitingHostnames(next);
    }
  }, [pending, exitingHostnames]);

  const presentation = useMemo<StatusPresentation>(() => {
    if (!status) {
      return {
        dot: "bg-muted-foreground/40",
        text: "text-muted-foreground",
        message: "Loading mobile access status…",
      };
    }

    switch (status.reason) {
      case "ok":
        return {
          dot: "bg-green-500 shadow-[0_0_0_3px_rgba(34,197,94,0.18)]",
          text: "text-foreground",
          message: status.url ? "Listening" : "Listening (no URL yet)",
        };
      case "disabled_by_env":
        return {
          dot: "bg-amber-400",
          text: "text-amber-200",
          message: "Disabled by environment variable",
        };
      case "disabled_by_crash_loop":
        return {
          dot: "bg-red-500",
          text: "text-red-300",
          message: "Disabled after repeated crashes",
        };
      case "tailscale_unavailable":
        return {
          dot: "bg-red-500",
          text: "text-red-300",
          message: "Tailscale isn't running",
        };
      case "start_failed":
        return {
          dot: "bg-red-500",
          text: "text-red-300",
          message: "Failed to start",
        };
      case "disabled_by_user":
      default:
        return {
          dot: "bg-muted-foreground/50",
          text: "text-muted-foreground",
          message: "Disabled",
        };
    }
  }, [status]);

  const refreshLists = async () => {
    const [nextDevices, nextPending] = await Promise.all([api.remoteListDevices(), api.remoteListPendingTrust()]);
    setDevices(nextDevices);
    setPending(nextPending);
  };

  const toggleEnabled = async () => {
    if (!status) {
      return;
    }

    setBusy(true);
    try {
      const result = await api.remoteSetEnabled(!status.enabled);
      setStatus(result.status);
    } catch (error) {
      setStatus((current) => {
        if (!current) {
          return current;
        }

        return {
          ...current,
          reason: "start_failed",
          lastError: getErrorMessage(error),
        };
      });
    } finally {
      setBusy(false);
    }
  };

  const trustDevice = async (request: PendingTrustRequest) => {
    setBusy(true);
    try {
      await api.remoteTrustDevice({ hostname: request.hostname, userLogin: request.userLogin });
      await refreshLists();
    } catch (error) {
      console.error("Failed to trust remote device", error);
      // Roll back exit state on failure so the user can retry.
      setExitingHostnames((prev) => {
        const next = new Set(prev);
        next.delete(request.hostname);
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  const dismissPending = async (hostname: string) => {
    setBusy(true);
    try {
      await api.remoteDismissPendingTrust(hostname);
      await refreshLists();
    } catch (error) {
      console.error("Failed to dismiss remote device request", error);
      setExitingHostnames((prev) => {
        const next = new Set(prev);
        next.delete(hostname);
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  // ── Press-and-hold trust mechanism ───────────────────────────────────────
  // Trust requires a 1-second physical hold. The button visibly fills during
  // the hold; releasing early aborts. This makes accidental approval hard.
  const beginTrustHold = (request: PendingTrustRequest) => {
    if (busy || holdHostname !== null || exitingHostnames.has(request.hostname)) {
      return;
    }
    setHoldHostname(request.hostname);
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      setHoldHostname(null);
      // Mark exiting first; defer the API call so the fade animation has a
      // moment to start before the row is removed from `pending`.
      setExitingHostnames((prev) => new Set(prev).add(request.hostname));
      window.setTimeout(() => {
        void trustDevice(request);
      }, 200);
    }, 1000);
  };

  const cancelTrustHold = () => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdHostname !== null) {
      setHoldHostname(null);
    }
  };

  const completeDismiss = (hostname: string) => {
    if (busy) {
      return;
    }
    setExitingHostnames((prev) => new Set(prev).add(hostname));
    window.setTimeout(() => {
      void dismissPending(hostname);
    }, 200);
  };

  const revokeDevice = async (hostname: string) => {
    if (!window.confirm(`Revoke mobile access for ${hostname}?`)) {
      return;
    }

    setBusy(true);
    try {
      await api.remoteRevokeDevice(hostname);
      await refreshLists();
    } catch (error) {
      console.error("Failed to revoke remote device", error);
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async () => {
    if (!status?.url) {
      return;
    }
    try {
      await navigator.clipboard.writeText(status.url);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch (error) {
      console.error("Failed to copy mobile URL", error);
    }
  };

  const reEnableAfterCrash = async () => {
    setBusy(true);
    try {
      // Toggling off then on clears the crash-loop guard in main.
      const off = await api.remoteSetEnabled(false);
      setStatus(off.status);
      const on = await api.remoteSetEnabled(true);
      setStatus(on.status);
    } catch (error) {
      console.error("Failed to re-enable mobile access", error);
    } finally {
      setBusy(false);
    }
  };

  // ── Ntfy.sh actions ──────────────────────────────────────────────────────
  const ntfyTopicDirty = (ntfyConfig?.topicUrl ?? "") !== ntfyDraft.trim();
  const ntfyPrioritiesDirty = NTFY_PRIORITY_FIELDS.some(
    ({ key, defaultPriority }) => (ntfyConfig?.priorities?.[key] ?? defaultPriority) !== ntfyPrioritiesDraft[key],
  );
  const ntfyDirty = ntfyTopicDirty || ntfyPrioritiesDirty;
  const ntfyEnabled = ntfyConfig?.enabled ?? false;
  const ntfyHasSavedUrl = Boolean(ntfyConfig?.topicUrl && ntfyConfig.topicUrl.length > 0);
  const canTestNtfy = ntfyEnabled && ntfyHasSavedUrl && !ntfyBusy && !ntfyDirty;

  const buildNtfyConfigPayload = (enabled: boolean): NtfyConfig => {
    const trimmed = ntfyDraft.trim();
    return {
      enabled,
      topicUrl: trimmed.length > 0 ? trimmed : null,
      priorities: { ...ntfyPrioritiesDraft },
    };
  };

  const showTransientNtfyMessage = (ok: boolean, message: string) => {
    setNtfyTestStatus({ ok, message });
    if (ntfyTestTimerRef.current !== null) {
      clearTimeout(ntfyTestTimerRef.current);
    }
    ntfyTestTimerRef.current = window.setTimeout(() => {
      setNtfyTestStatus(null);
      ntfyTestTimerRef.current = null;
    }, 4000);
  };

  const toggleNtfyEnabled = async () => {
    if (!ntfyConfig || ntfyBusy) {
      return;
    }
    setNtfyBusy(true);
    try {
      // Persist any pending draft along with the toggle so the user gets
      // what-they-see-is-what-they-save behaviour.
      const result = await api.remoteSetNtfyConfig(buildNtfyConfigPayload(!ntfyConfig.enabled));
      if (result.ok) {
        setNtfyConfig(result.config);
        setNtfyDraft(result.config.topicUrl ?? "");
        setNtfyPrioritiesDraft(getNtfyPriorityDraft(result.config.priorities));
      } else if (result.message) {
        showTransientNtfyMessage(false, result.message);
      }
    } catch (error) {
      showTransientNtfyMessage(false, getErrorMessage(error));
    } finally {
      setNtfyBusy(false);
    }
  };

  const saveNtfyDraft = async () => {
    if (!ntfyConfig || ntfyBusy) {
      return;
    }
    setNtfyBusy(true);
    try {
      const result = await api.remoteSetNtfyConfig(buildNtfyConfigPayload(ntfyConfig.enabled));
      if (result.ok) {
        setNtfyConfig(result.config);
        setNtfyDraft(result.config.topicUrl ?? "");
        setNtfyPrioritiesDraft(getNtfyPriorityDraft(result.config.priorities));
        showTransientNtfyMessage(true, "Notification settings saved.");
      } else if (result.message) {
        showTransientNtfyMessage(false, result.message);
      }
    } catch (error) {
      showTransientNtfyMessage(false, getErrorMessage(error));
    } finally {
      setNtfyBusy(false);
    }
  };

  const sendTestNotification = async () => {
    if (!canTestNtfy) {
      return;
    }
    setNtfyBusy(true);
    try {
      const result = await api.remoteTestNtfy();
      showTransientNtfyMessage(
        result.ok,
        result.message ?? (result.ok ? "Test notification sent." : "Test notification failed."),
      );
    } catch (error) {
      showTransientNtfyMessage(false, getErrorMessage(error));
    } finally {
      setNtfyBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold tracking-tight">Mobile Access</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Connect a phone over your Tailscale network and approve who can drive this Pi Code window.
        </p>
      </div>

      <div className="min-h-[420px] space-y-4">
        {/* Pending trust prompts — jumps to the top when present. */}
        {pending.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-border border-l-4 border-l-amber-400 bg-background/60 p-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-300" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">
                  {pending.length === 1
                    ? "A device wants to connect"
                    : `${pending.length} devices want to connect`}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Trust a device only if you recognize the hostname and Tailscale user.
                </p>
              </div>
            </div>

            <ul className="mt-4 flex flex-col">
              {pending.map((request, idx) => {
                const exiting = exitingHostnames.has(request.hostname);
                const isHolding = holdHostname === request.hostname;
                return (
                  <li
                    className="overflow-hidden transition-all duration-200 ease-out"
                    key={request.hostname}
                    style={{
                      maxHeight: exiting ? 0 : 320,
                      opacity: exiting ? 0 : 1,
                      marginTop: exiting ? 0 : idx > 0 ? "0.75rem" : 0,
                    }}
                  >
                    <div className="rounded-lg border border-border bg-card/70 p-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-sm text-foreground">{request.hostname}</div>
                          <div className="mt-1 truncate text-xs text-muted-foreground">
                            <span className="text-muted-foreground/80">user </span>
                            <span className="font-mono">{request.userLogin}</span>
                          </div>
                          <div className="mt-2 text-[11px] uppercase tracking-wider text-muted-foreground/70">
                            first seen {formatTimeAgo(request.firstSeenAt)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            className="relative select-none overflow-hidden rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                            disabled={busy || exiting}
                            onKeyDown={(event) => {
                              if (event.key === " " || event.key === "Enter") {
                                event.preventDefault();
                                beginTrustHold(request);
                              }
                            }}
                            onKeyUp={(event) => {
                              if (event.key === " " || event.key === "Enter") {
                                event.preventDefault();
                                cancelTrustHold();
                              }
                            }}
                            onMouseDown={() => {
                              beginTrustHold(request);
                            }}
                            onMouseLeave={cancelTrustHold}
                            onMouseUp={cancelTrustHold}
                            onTouchCancel={cancelTrustHold}
                            onTouchEnd={cancelTrustHold}
                            onTouchStart={() => {
                              beginTrustHold(request);
                            }}
                            type="button"
                          >
                            <span
                              aria-hidden
                              className="absolute inset-y-0 left-0 bg-primary-foreground/25 transition-[width] ease-linear"
                              style={{
                                width: isHolding ? "100%" : "0%",
                                transitionDuration: isHolding ? "1000ms" : "180ms",
                              }}
                            />
                            <span className="relative inline-flex items-center gap-2">
                              <ShieldCheck className="size-4" />
                              {isHolding ? "Hold to confirm…" : "Hold to trust"}
                            </span>
                          </button>
                          <button
                            className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                            disabled={busy || exiting}
                            onClick={() => {
                              completeDismiss(request.hostname);
                            }}
                            type="button"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Connection card — toggle, mobile URL, status. */}
        <div className="rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Smartphone className="size-4 text-muted-foreground" />
                <span>Mobile Access</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Let phones on your tailnet open this Pi Code window remotely.
              </p>
            </div>
            <Switch
              ariaLabel="Enable mobile access"
              checked={status?.enabled ?? false}
              disabled={!status || busy}
              onChange={() => {
                void toggleEnabled();
              }}
            />
          </div>

          {status?.listening && status.url ? (
            <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-start">
              {/* Left column: URL block + copy button. Stays prominent on narrow screens. */}
              <div className="order-1 flex min-w-0 flex-1 items-stretch gap-2">
                <div className="min-w-0 flex-1 rounded-lg border border-border bg-card/70 px-3 py-2.5">
                  <div className="mb-0.5 text-[10px] uppercase tracking-wider text-muted-foreground/70">
                    Mobile URL
                  </div>
                  <div className="truncate font-mono text-sm text-foreground">{status.url}</div>
                </div>
                <button
                  className="inline-flex shrink-0 items-center gap-2 rounded-md border border-border px-3 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  onClick={() => {
                    void copyUrl();
                  }}
                  type="button"
                >
                  {copied ? <Check className="size-4 text-green-400" /> : <Copy className="size-4" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>

              {/* Right column: deep-link QR code. Fixed 192px image; stacks below on narrow. */}
              <div className="order-2 flex shrink-0 flex-col items-center self-center md:self-start">
                <div className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground/70">
                  Scan with phone
                </div>
                <div className="rounded-lg border border-border bg-card/70 p-3">
                  {qrDataUrl ? (
                    <img
                      alt="QR code linking to the Pi Code mobile deep link"
                      className="block h-[192px] w-[192px] [image-rendering:pixelated]"
                      height={192}
                      src={qrDataUrl}
                      width={192}
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="h-[192px] w-[192px] animate-pulse rounded-md bg-muted/40"
                    />
                  )}
                </div>
                <div className="mt-2 text-xs text-muted-foreground/70">Opens Pi Code mobile</div>
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex items-start gap-2.5">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${presentation.dot}`} />
            <div className={`min-w-0 flex-1 text-sm ${presentation.text}`}>
              <StatusBody
                busy={busy}
                onReEnable={() => {
                  void reEnableAfterCrash();
                }}
                presentation={presentation}
                status={status}
              />
            </div>
          </div>
        </div>

        {/* Trusted devices */}
        <div className="rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-muted-foreground" />
            <span>Trusted devices</span>
            {devices.length > 0 ? (
              <span className="ml-1 rounded-full border border-border bg-card/70 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                {devices.length}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Approved devices reconnect silently. Revoke any you no longer recognize.
          </p>

          {devices.length === 0 ? (
            <div className="mt-3 text-sm text-muted-foreground">
              No devices yet. They'll appear here after you trust them above.
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60">
              {devices.map((device) => (
                <li
                  className="group flex items-center gap-3 px-3 py-2.5 transition hover:bg-card/60"
                  key={device.hostname}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-sm text-foreground">{device.hostname}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="font-mono">{device.userLogin}</span>
                      <span>
                        {device.lastSeenAt ? `seen ${formatTimeAgo(device.lastSeenAt)}` : "never seen"}
                      </span>
                    </div>
                  </div>
                  <button
                    className="rounded-md border border-transparent px-2 py-1.5 text-xs text-muted-foreground transition hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={busy}
                    onClick={() => {
                      void revokeDevice(device.hostname);
                    }}
                    type="button"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Trash2 className="size-3.5" />
                      Revoke
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Push notifications (ntfy.sh) */}
        <div className="rounded-xl border border-border bg-background/60 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Bell className="size-4 text-muted-foreground" />
                <span>Push notifications</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Forward approval requests, completions, and errors to your phone via ntfy.sh.
              </p>
            </div>
            <Switch
              ariaLabel="Enable push notifications"
              checked={ntfyEnabled}
              disabled={ntfyConfig === null || ntfyBusy}
              onChange={() => {
                void toggleNtfyEnabled();
              }}
            />
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              autoComplete="off"
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 font-mono text-sm"
              onChange={(event) => {
                setNtfyDraft(event.target.value);
              }}
              placeholder="https://ntfy.sh/your-secret-topic-name"
              spellCheck={false}
              type="text"
              value={ntfyDraft}
            />
            <button
              className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!ntfyDirty || ntfyBusy || ntfyConfig === null}
              onClick={() => {
                void saveNtfyDraft();
              }}
              type="button"
            >
              Save
            </button>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Install the ntfy app on your phone, pick a topic name, paste the full URL here. Pi Code will push approval
            requests, completion alerts, and errors to your phone.
          </p>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {NTFY_PRIORITY_FIELDS.map(({ key, label, description, defaultPriority }) => (
              <label className="space-y-2 rounded-lg border border-border/60 bg-card/50 p-3" key={key}>
                <div>
                  <div className="text-sm font-medium text-foreground">{label}</div>
                  <p className="mt-1 text-xs text-muted-foreground">{description}</p>
                </div>
                <select
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={ntfyBusy || ntfyConfig === null}
                  onChange={(event) => {
                    const nextPriority = Number(event.target.value) as NtfyPriority;
                    setNtfyPrioritiesDraft((current) => ({
                      ...current,
                      [key]: nextPriority,
                    }));
                  }}
                  value={String(ntfyPrioritiesDraft[key])}
                >
                  {[1, 2, 3, 4, 5].map((priority) => (
                    <option key={priority} value={priority}>
                      Priority {priority}{priority === defaultPriority ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-muted-foreground">
            Higher ntfy priority means a more prominent alert in the ntfy app.
          </p>

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!canTestNtfy}
              onClick={() => {
                void sendTestNotification();
              }}
              type="button"
            >
              Send test notification
            </button>
            <a
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
              href="https://docs.ntfy.sh/"
              rel="noreferrer"
              target="_blank"
            >
              ntfy.sh docs
              <ExternalLink className="size-3" />
            </a>
          </div>

          {ntfyTestStatus ? (
            <div
              className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                ntfyTestStatus.ok
                  ? "border-green-500/30 bg-green-500/5 text-green-300"
                  : "border-red-500/30 bg-red-500/5 text-red-300"
              }`}
            >
              {ntfyTestStatus.message}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

interface SwitchProps {
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}

function Switch({ ariaLabel, checked, disabled, onChange }: SwitchProps) {
  return (
    <button
      aria-checked={checked}
      aria-label={ariaLabel}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "border-primary/40 bg-primary" : "border-border bg-muted"
      }`}
      disabled={disabled}
      onClick={onChange}
      role="switch"
      type="button"
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-foreground shadow transition ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

interface StatusBodyProps {
  busy: boolean;
  onReEnable: () => void;
  presentation: StatusPresentation;
  status: RemoteServerStatus | null;
}

function StatusBody({ busy, onReEnable, presentation, status }: StatusBodyProps) {
  if (!status) {
    return <span>{presentation.message}</span>;
  }

  if (status.reason === "ok") {
    return (
      <div>
        <div>{status.url ? "Listening" : presentation.message}</div>
        <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
          {status.activeConnections} {status.activeConnections === 1 ? "connection" : "connections"}
          <span className="px-1.5 text-muted-foreground/40">·</span>
          {formatBytes(status.bytesBuffered)} buffered
        </div>
      </div>
    );
  }

  if (status.reason === "disabled_by_env") {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>Disabled by environment variable</span>
        <code className="rounded border border-border bg-card/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
          PI_REMOTE=off
        </code>
      </div>
    );
  }

  if (status.reason === "disabled_by_crash_loop") {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span>Disabled after repeated crashes.</span>
        <button
          className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
          disabled={busy}
          onClick={onReEnable}
          type="button"
        >
          Re-enable
        </button>
      </div>
    );
  }

  if (status.reason === "tailscale_unavailable") {
    return (
      <div>
        <div>Tailscale isn't running.</div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Pi Code uses Tailscale to identify your phone. Start the Tailscale app, then toggle Mobile Access off and back
          on.
        </p>
      </div>
    );
  }

  if (status.reason === "start_failed") {
    return (
      <div>
        <div className="inline-flex items-center gap-1.5">
          <AlertTriangle className="size-3.5" />
          Failed to start
        </div>
        {status.lastError ? (
          <code className="mt-1 block whitespace-pre-wrap break-all rounded border border-border bg-card/80 px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
            {status.lastError}
          </code>
        ) : null}
      </div>
    );
  }

  return <span>{presentation.message}</span>;
}
