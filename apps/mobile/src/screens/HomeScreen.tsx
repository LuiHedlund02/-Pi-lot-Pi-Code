import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList, useClient } from "../../App";
import {
  fetchSessionSnapshot,
  postAbort,
  postExtensionResponse,
  postPrompt,
} from "../api/rest";
import type { SessionMeta, SessionSnapshot, TimelineNode } from "../api/types";
import { ApprovalModal } from "../components/ApprovalModal";
import { Composer } from "../components/Composer";
import { EventList } from "../components/EventList";
import { ScreenHeader } from "../components/ScreenHeader";
import { StatusPill } from "../components/StatusPill";
import { reduceEvents, type RenderedEvent } from "../state/session-state";
import { colors, layout, radii, spacing, type } from "../theme/tokens";

type Props = NativeStackScreenProps<RootStackParamList, "Home">;
type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : null;
}

function isSessionMeta(value: unknown): value is SessionMeta {
  const record = asRecord(value);
  return Boolean(
    record &&
      typeof record.path === "string" &&
      typeof record.id === "string" &&
      typeof record.workspaceId === "string" &&
      typeof record.cwd === "string" &&
      typeof record.created === "string" &&
      typeof record.modified === "string" &&
      typeof record.messageCount === "number" &&
      typeof record.firstMessage === "string",
  );
}

function isTimelineNodeArray(value: unknown): value is TimelineNode[] {
  return Array.isArray(value);
}

function isSessionSnapshot(value: unknown): value is SessionSnapshot {
  const record = asRecord(value);
  return Boolean(record && isSessionMeta(record.meta) && isTimelineNodeArray(record.timeline));
}

function timelineToRenderedEvents(timeline: TimelineNode[]): RenderedEvent[] {
  return timeline.map((node, index) => {
    const seq = -(timeline.length - index);
    const ts = Date.now() + seq;

    switch (node.type) {
      case "assistant":
        return { id: `snapshot:${node.id}`, seq, kind: "assistant_message", text: node.text, ts };
      case "tool_call":
        return { id: `snapshot:${node.id}`, seq, kind: "tool", text: `→ ${node.toolName}`, ts };
      case "tool_result":
        return {
          id: `snapshot:${node.id}`,
          seq,
          kind: node.isError ? "error" : "tool",
          text: `← ${node.toolName} ${node.isError ? "error" : "ok"}`,
          ts,
        };
      case "system":
        return { id: `snapshot:${node.id}`, seq, kind: "system", text: node.text, ts };
      case "thinking":
        return { id: `snapshot:${node.id}`, seq, kind: "system", text: node.text, ts };
      case "turn_start":
        return { id: `snapshot:${node.id}`, seq, kind: "system", text: "—— turn start ——", ts };
      case "turn_end":
        return { id: `snapshot:${node.id}`, seq, kind: "system", text: "—— turn end ——", ts };
      case "user":
        return { id: `snapshot:${node.id}`, seq, kind: "system", text: `You: ${node.text}`, ts };
    }
  });
}

function makeIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizeExtensionResponse(response: unknown): unknown {
  const record = asRecord(response);
  if (!record) {
    return response;
  }
  if (record.cancelled === true || record.canceled === true) {
    return null;
  }
  if (typeof record.confirmed === "boolean") {
    return record.confirmed;
  }
  if (typeof record.selected === "string") {
    return record.selected;
  }
  if (typeof record.value === "string") {
    return record.value;
  }
  return response;
}

export function HomeScreen({ navigation, route }: Props) {
  const { sessionPath, sessionTitle: initialTitle } = route.params;
  const {
    baseUrl,
    dismissPendingApproval,
    latestApprovalResolution,
    pendingApproval,
    wsClient,
    wsState,
  } = useClient();

  const [snapshotEvents, setSnapshotEvents] = useState<RenderedEvent[]>([]);
  const [streamEvents, setStreamEvents] = useState<Array<{ seq: number; event: unknown }>>([]);
  const [status, setStatus] = useState<"idle" | "running" | "error">("idle");
  const [title, setTitle] = useState(initialTitle ?? "Session");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [snapshotLoaded, setSnapshotLoaded] = useState(false);

  const renderedEvents = useMemo(
    () => [...snapshotEvents, ...reduceEvents(streamEvents)],
    [snapshotEvents, streamEvents],
  );
  const approvalForScreen =
    pendingApproval?.sessionPath === sessionPath ? pendingApproval : null;

  const loadSnapshot = useMemo(() => {
    return async () => {
      if (!baseUrl) {
        setError("Set your desktop URL in Settings first.");
        setSnapshotLoaded(true);
        return;
      }
      try {
        const payload = await fetchSessionSnapshot(baseUrl, sessionPath);
        if (!isSessionSnapshot(payload)) {
          setError("Desktop returned an invalid session snapshot.");
          setSnapshotLoaded(true);
          return;
        }
        setTitle(payload.meta.name ?? payload.meta.firstMessage ?? initialTitle ?? "Session");
        setSnapshotEvents(timelineToRenderedEvents(payload.timeline));
        setError(null);
        setSnapshotLoaded(true);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : "Failed to load session snapshot.");
        setSnapshotLoaded(true);
      }
    };
  }, [baseUrl, initialTitle, sessionPath]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      await loadSnapshot();
      if (!mounted) {
        return;
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadSnapshot]);

  useEffect(() => {
    setStreamEvents([]);
    setStatus("idle");
    if (!baseUrl) {
      return;
    }

    const offEvents = wsClient.onSessionEvent((nextSessionPath, seq, event) => {
      if (nextSessionPath !== sessionPath) {
        return;
      }
      const typedEvent = event as { type?: string; status?: "idle" | "running" | "error"; error?: string };
      if (typedEvent.type === "status" && typedEvent.status) {
        setStatus(typedEvent.status);
      }
      if (typedEvent.type === "error" && typeof typedEvent.error === "string") {
        setStatus("error");
      }
      setStreamEvents((current) => {
        const existingIndex = current.findIndex((entry) => entry.seq === seq);
        if (existingIndex >= 0) {
          const next = [...current];
          next[existingIndex] = { seq, event };
          return next;
        }
        return [...current, { seq, event }].sort((left, right) => left.seq - right.seq);
      });
    });

    const offResync = wsClient.onResyncRequired((nextSessionPath) => {
      if (nextSessionPath !== sessionPath || !baseUrl) {
        return;
      }
      setStreamEvents([]);
      void fetchSessionSnapshot(baseUrl, sessionPath)
        .then((payload) => {
          if (isSessionSnapshot(payload)) {
            setSnapshotEvents(timelineToRenderedEvents(payload.timeline));
            wsClient.subscribe(sessionPath, 0);
          }
        })
        .catch((nextError) => {
          setError(nextError instanceof Error ? nextError.message : "Failed to resync session.");
        });
    });

    wsClient.subscribe(sessionPath, 0);

    return () => {
      offEvents();
      offResync();
      wsClient.unsubscribe(sessionPath);
    };
  }, [baseUrl, sessionPath, wsClient]);

  useEffect(() => {
    if (approvalForScreen && latestApprovalResolution?.requestId === approvalForScreen.requestId) {
      dismissPendingApproval(approvalForScreen.requestId);
    }
  }, [approvalForScreen, dismissPendingApproval, latestApprovalResolution]);

  const sendPrompt = (text: string) => {
    if (!baseUrl) {
      setError("Set your desktop URL in Settings first.");
      return;
    }
    setBusy(true);
    setError(null);
    void postPrompt(baseUrl, sessionPath, text, makeIdempotencyKey())
      .catch((nextError) => {
        setError(nextError instanceof Error ? nextError.message : "Failed to send prompt.");
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const abort = () => {
    if (!baseUrl) {
      setError("Set your desktop URL in Settings first.");
      return;
    }
    setBusy(true);
    setError(null);
    void postAbort(baseUrl, sessionPath, makeIdempotencyKey())
      .catch((nextError) => {
        setError(nextError instanceof Error ? nextError.message : "Failed to abort session.");
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const respondToApproval = async (requestId: string, response: unknown) => {
    if (!baseUrl) {
      throw new Error("Set your desktop URL in Settings first.");
    }
    setBusy(true);
    setError(null);
    try {
      await postExtensionResponse(baseUrl, requestId, normalizeExtensionResponse(response), makeIdempotencyKey());
      dismissPendingApproval(requestId);
    } catch (nextError) {
      const message = nextError instanceof Error ? nextError.message : "Failed to respond to approval.";
      setError(message);
      throw nextError instanceof Error ? nextError : new Error(message);
    } finally {
      setBusy(false);
    }
  };

  const showSkeleton = !snapshotLoaded && renderedEvents.length === 0 && !error;
  const showRetry =
    snapshotLoaded && renderedEvents.length === 0 && error !== null && !!baseUrl;

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <ScreenHeader
        onBack={() => navigation.goBack()}
        rightSlot={<StatusPill state={wsState} />}
        title={title}
      />

      {error && renderedEvents.length > 0 ? (
        <View style={styles.errorBanner}>
          <View style={styles.errorBorder} />
          <Text numberOfLines={2} style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}

      <View style={styles.body}>
        {showSkeleton ? (
          <View style={styles.loadingState}>
            <Text style={styles.loadingText}>Loading session…</Text>
          </View>
        ) : showRetry ? (
          <View style={styles.errorState}>
            <Text style={styles.errorTitle}>Couldn&apos;t load session</Text>
            <Text style={styles.errorBody}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setSnapshotLoaded(false);
                void loadSnapshot();
              }}
              style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <EventList events={renderedEvents} />
        )}
      </View>

      <Composer
        canAbort={status === "running"}
        disabled={!baseUrl || busy}
        onAbort={abort}
        onSend={sendPrompt}
      />

      <ApprovalModal
        onDismiss={() => {
          if (approvalForScreen) {
            dismissPendingApproval(approvalForScreen.requestId);
          }
        }}
        onRespond={respondToApproval}
        request={approvalForScreen}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  body: {
    flex: 1,
  },
  errorBanner: {
    flexDirection: "row",
    backgroundColor: colors.background.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  errorBorder: {
    width: 2,
    backgroundColor: colors.status.danger,
    marginRight: spacing.md,
  },
  errorText: {
    ...type.subtle,
    color: colors.status.danger,
    flex: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    ...type.subtle,
    color: colors.text.tertiary,
  },
  errorState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xxl,
    gap: spacing.md,
  },
  errorTitle: {
    ...type.title,
    color: colors.text.primary,
    textAlign: "center",
  },
  errorBody: {
    ...type.subtle,
    color: colors.text.secondary,
    textAlign: "center",
  },
  retryButton: {
    marginTop: spacing.md,
    minHeight: layout.minTapTarget,
    borderRadius: radii.md,
    borderWidth: layout.hairline,
    borderColor: colors.border.strong,
    paddingHorizontal: spacing.xxl,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    ...type.body,
    color: colors.text.primary,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.6,
  },
});
