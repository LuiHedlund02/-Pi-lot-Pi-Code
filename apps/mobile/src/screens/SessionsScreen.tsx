import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList, useClient } from "../../App";
import { RestError, fetchSessions, fetchWorkspaces } from "../api/rest";
import type { SessionMeta, WorkspaceMeta } from "../api/types";
import { ScreenHeader } from "../components/ScreenHeader";
import { StatusPill } from "../components/StatusPill";
import { colors, fontSize, iconSize, layout, radii, spacing, type } from "../theme/tokens";

type Props = NativeStackScreenProps<RootStackParamList, "Sessions">;
type SessionSection = { title: string; workspaceId: string; data: SessionMeta[] };
type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : null;
}

function isWorkspaceMeta(value: unknown): value is WorkspaceMeta {
  const record = asRecord(value);
  return Boolean(
    record &&
      typeof record.id === "string" &&
      typeof record.cwd === "string" &&
      typeof record.name === "string" &&
      typeof record.sessionCount === "number" &&
      typeof record.lastOpened === "string" &&
      typeof record.created === "string",
  );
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

function relativeTime(value: string): string {
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) {
    return value;
  }
  const diff = Date.now() - then;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }
  return new Date(then).toLocaleDateString([], { month: "short", day: "numeric" });
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

export function SessionsScreen({ navigation }: Props) {
  const { baseUrl, wsState } = useClient();
  const [sections, setSections] = useState<SessionSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [awaitingTrust, setAwaitingTrust] = useState(false);

  const load = useCallback(
    async (mode: "initial" | "refresh" | "poll" = "initial") => {
      if (!baseUrl) {
        setSections([]);
        setAwaitingTrust(false);
        setError("Set your desktop URL in Settings first.");
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (mode === "initial") {
        setLoading(true);
      }
      if (mode === "refresh") {
        setRefreshing(true);
      }
      if (mode !== "poll") {
        setError(null);
      }

      try {
        const workspacePayload = await fetchWorkspaces(baseUrl);
        const workspaces = workspacePayload.filter(isWorkspaceMeta);
        const sessionPayloads = await Promise.all(
          workspaces.map(async (workspace) => ({
            workspace,
            sessions: (await fetchSessions(baseUrl, workspace.id)).filter(isSessionMeta),
          })),
        );

        setSections(
          sessionPayloads
            .map(({ workspace, sessions }) => ({
              title: workspace.name,
              workspaceId: workspace.id,
              data: sessions,
            }))
            .filter((section) => section.data.length > 0),
        );
        setAwaitingTrust(false);
      } catch (nextError) {
        if (
          nextError instanceof RestError &&
          nextError.status === 403 &&
          nextError.body?.code === "awaiting_trust"
        ) {
          setAwaitingTrust(true);
          setSections([]);
          setError(nextError.message);
        } else {
          setError(nextError instanceof Error ? nextError.message : "Failed to load sessions.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [baseUrl],
  );

  useEffect(() => {
    void load("initial");
  }, [load]);

  useEffect(() => {
    if (!awaitingTrust) {
      return;
    }
    const timer = setInterval(() => {
      void load("poll");
    }, 3000);
    return () => {
      clearInterval(timer);
    };
  }, [awaitingTrust, load]);

  const totalCount = useMemo(
    () => sections.reduce((sum, section) => sum + section.data.length, 0),
    [sections],
  );

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
      <ScreenHeader
        leftSlot={
          <Pressable
            accessibilityLabel="Open settings"
            accessibilityRole="button"
            hitSlop={spacing.sm}
            onPress={() => navigation.navigate("Settings")}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Text style={styles.gearGlyph}>⚙</Text>
          </Pressable>
        }
        rightSlot={<StatusPill state={wsState} />}
        title="Sessions"
      />

      {error && !awaitingTrust ? (
        <View style={styles.errorBanner}>
          <View style={styles.errorBorder} />
          <Text numberOfLines={2} style={styles.errorBannerText}>
            {error}
          </Text>
        </View>
      ) : null}

      {awaitingTrust ? (
        <View style={styles.awaitingState}>
          <Text style={styles.awaitingTitle}>Awaiting approval</Text>
          <Text style={styles.awaitingBody}>
            Open Pi Code on your desktop, go to Settings → Mobile, and trust this phone. We&apos;ll
            keep retrying every few seconds.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load("refresh")}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Retry now</Text>
          </Pressable>
        </View>
      ) : loading ? (
        <View style={styles.skeletonWrap}>
          {SKELETON_ROWS.map((index) => (
            <View key={index} style={styles.skeletonRow}>
              <View style={styles.skeletonLineLong} />
              <View style={styles.skeletonLineShort} />
            </View>
          ))}
        </View>
      ) : totalCount === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>No sessions yet</Text>
          <Text style={styles.emptyBody}>
            Create a session on your desktop and it will appear here.
          </Text>
        </View>
      ) : (
        <SectionList
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              onRefresh={() => void load("refresh")}
              refreshing={refreshing}
              tintColor={colors.text.secondary}
              colors={[colors.accent.primary]}
            />
          }
          renderItem={({ item, section }) => {
            const sectionMeta = section as SessionSection;
            return (
              <Pressable
                accessibilityLabel={`Open ${item.name ?? "Untitled"}`}
                accessibilityRole="button"
                onPress={() =>
                  navigation.navigate("Home", {
                    sessionPath: item.path,
                    sessionTitle: item.name ?? item.firstMessage ?? "Untitled",
                  })
                }
                style={({ pressed }) => [styles.sessionRow, pressed && styles.sessionRowPressed]}
              >
                <Text numberOfLines={1} style={styles.sessionTitle}>
                  {item.name ?? item.firstMessage ?? "Untitled session"}
                </Text>
                <Text numberOfLines={1} style={styles.sessionMeta}>
                  {sectionMeta.title} · {relativeTime(item.modified)}
                </Text>
              </Pressable>
            );
          }}
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>{section.title}</Text>
          )}
          renderSectionFooter={() => <View style={styles.sectionFooter} />}
          sections={sections}
          stickySectionHeadersEnabled={false}
          keyExtractor={(item) => item.path}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  iconButton: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  gearGlyph: {
    color: colors.text.primary,
    fontSize: iconSize.md,
    lineHeight: 24,
  },
  errorBanner: {
    flexDirection: "row",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  errorBorder: {
    width: 2,
    backgroundColor: colors.status.danger,
    marginRight: spacing.md,
  },
  errorBannerText: {
    ...type.subtle,
    color: colors.status.danger,
    flex: 1,
  },
  awaitingState: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
    paddingHorizontal: spacing.xxl,
    gap: spacing.md,
  },
  awaitingTitle: {
    ...type.title,
    color: colors.text.primary,
  },
  awaitingBody: {
    ...type.body,
    color: colors.text.secondary,
    maxWidth: 360,
  },
  primaryButton: {
    marginTop: spacing.md,
    minHeight: layout.minTapTarget,
    borderRadius: radii.md,
    backgroundColor: colors.accent.primary,
    paddingHorizontal: spacing.xxl,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#ffffff",
    fontFamily: type.body.fontFamily,
    fontSize: fontSize.body,
    fontWeight: "600",
  },
  skeletonWrap: {
    paddingTop: spacing.lg,
  },
  skeletonRow: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderBottomWidth: layout.hairline,
    borderBottomColor: colors.border.subtle,
    gap: spacing.sm,
  },
  skeletonLineLong: {
    height: 14,
    width: "70%",
    borderRadius: radii.sm,
    backgroundColor: colors.background.tertiary,
  },
  skeletonLineShort: {
    height: 10,
    width: "40%",
    borderRadius: radii.sm,
    backgroundColor: colors.border.subtle,
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xxl,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...type.title,
    color: colors.text.primary,
    textAlign: "center",
  },
  emptyBody: {
    ...type.subtle,
    color: colors.text.secondary,
    textAlign: "center",
    maxWidth: 320,
  },
  listContent: {
    paddingBottom: spacing.huge,
  },
  sectionHeader: {
    ...type.micro,
    color: colors.text.tertiary,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  sectionFooter: {
    height: spacing.sm,
  },
  sessionRow: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    minHeight: 64,
    justifyContent: "center",
    gap: 2,
  },
  sessionRowPressed: {
    backgroundColor: colors.background.secondary,
  },
  sessionTitle: {
    ...type.body,
    color: colors.text.primary,
  },
  sessionMeta: {
    ...type.subtle,
    color: colors.text.secondary,
  },
  separator: {
    height: layout.hairline,
    marginLeft: spacing.xl,
    backgroundColor: colors.border.subtle,
  },
  pressed: {
    opacity: 0.6,
  },
});
