import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Constants from "expo-constants";
import { SafeAreaView } from "react-native-safe-area-context";
import { type RouteProp, useRoute } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList, useClient } from "../../App";
import { clearDesktopUrl, getDesktopUrl, setDesktopUrl } from "../api/client-url";
import { fetchHealth } from "../api/rest";
import { ScreenHeader } from "../components/ScreenHeader";
import { colors, fontSize, layout, lineHeight, radii, spacing, type } from "../theme/tokens";

type Props = NativeStackScreenProps<RootStackParamList, "Settings">;
type SettingsRouteProp = RouteProp<RootStackParamList, "Settings">;

type Notice = { type: "success" | "error"; message: string } | null;

const STATUS_LABEL: Record<string, string> = {
  idle: "Disconnected",
  connecting: "Connecting…",
  handshaking: "Connecting…",
  ready: "Connected",
  reconnecting: "Reconnecting…",
  fatal: "Failed",
};

const STATUS_COLOR: Record<string, string> = {
  idle: colors.status.idle,
  connecting: colors.status.warning,
  handshaking: colors.status.warning,
  ready: colors.status.success,
  reconnecting: colors.status.warning,
  fatal: colors.status.danger,
};

export function SettingsScreen({ navigation }: Props) {
  const route = useRoute<SettingsRouteProp>();
  const { setBaseUrl, baseUrl, wsError, wsState, protocolVersion } = useClient();
  const [url, setUrl] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const handledAutoConnectUrlRef = useRef<string | null>(null);
  const skipStoredUrlHydrationRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    void (async () => {
      const storedUrl = await getDesktopUrl();
      if (mounted && !skipStoredUrlHydrationRef.current) {
        setUrl(storedUrl ?? "");
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const appVersion = useMemo(() => Constants.expoConfig?.version ?? "0.0.1", []);
  const buildHint = useMemo(
    () => Constants.expoConfig?.sdkVersion ?? Constants.nativeBuildVersion ?? "Expo Go",
    [],
  );

  const save = useCallback(
    async (
      nextUrl = url,
      options: { resetToSessions?: boolean; triggeredByDeepLink?: boolean } = {},
    ) => {
      setNotice(null);
      setSaving(true);
      setAutoConnecting(options.triggeredByDeepLink === true);
      try {
        await setDesktopUrl(nextUrl);
        const normalizedUrl = (await getDesktopUrl()) ?? nextUrl.trim();
        const health = await fetchHealth(normalizedUrl);
        setBaseUrl(normalizedUrl);
        setNotice({
          type: "success",
          message: `Connected to desktop ${health.serverVersion} (protocol ${health.protocolVersion}).`,
        });
        if (options.resetToSessions) {
          navigation.reset({ index: 0, routes: [{ name: "Sessions" }] });
        } else {
          navigation.navigate("Sessions");
        }
      } catch (error) {
        setNotice({
          type: "error",
          message: error instanceof Error ? error.message : "Failed to save desktop URL.",
        });
      } finally {
        setSaving(false);
        setAutoConnecting(false);
      }
    },
    [navigation, setBaseUrl, url],
  );

  useEffect(() => {
    const autoConnectUrl = route.params?.autoConnectUrl;
    if (!autoConnectUrl) {
      handledAutoConnectUrlRef.current = null;
      return;
    }

    if (handledAutoConnectUrlRef.current === autoConnectUrl) {
      return;
    }

    handledAutoConnectUrlRef.current = autoConnectUrl;
    skipStoredUrlHydrationRef.current = true;
    setUrl(autoConnectUrl);
    navigation.setParams({ autoConnectUrl: undefined });
    void save(autoConnectUrl, { resetToSessions: true, triggeredByDeepLink: true });
  }, [navigation, route.params?.autoConnectUrl, save]);

  const clear = () => {
    Alert.alert(
      "Clear desktop URL?",
      "You'll need to enter the desktop URL again before reconnecting.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            void (async () => {
              await clearDesktopUrl();
              setBaseUrl(null);
              setUrl("");
              setNotice({ type: "success", message: "Desktop URL cleared." });
              navigation.reset({ index: 0, routes: [{ name: "Settings" }] });
            })();
          },
        },
      ],
    );
  };

  const statusColor = STATUS_COLOR[wsState] ?? colors.status.idle;
  const statusLabel = STATUS_LABEL[wsState] ?? "Unknown";
  const canGoBack = navigation.canGoBack();

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
      <ScreenHeader
        onBack={canGoBack ? () => navigation.goBack() : undefined}
        title="Settings"
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {autoConnecting ? <Text style={styles.autoConnectBanner}>Connecting via QR code…</Text> : null}

          <Section title="Connection">
            <Text style={styles.fieldLabel}>Desktop URL</Text>
            <TextInput
              accessibilityLabel="Desktop URL"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onChangeText={(nextUrl) => {
                skipStoredUrlHydrationRef.current = true;
                setUrl(nextUrl);
              }}
              placeholder="http://100.x.y.z:3210"
              placeholderTextColor={colors.text.tertiary}
              style={styles.input}
              value={url}
            />

            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void save()}
              style={({ pressed }) => [
                styles.saveButton,
                saving && styles.disabled,
                pressed && !saving && styles.pressed,
              ]}
            >
              <Text style={styles.saveButtonText}>
                {saving ? "Saving…" : "Save"}
              </Text>
            </Pressable>

            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={styles.statusText}>{statusLabel}</Text>
              {baseUrl ? (
                <Text numberOfLines={1} style={styles.statusUrl}>
                  · {baseUrl}
                </Text>
              ) : null}
            </View>
            {wsError ? <Text style={styles.helpText}>{wsError}</Text> : null}
            {notice ? (
              <Text
                style={[
                  styles.notice,
                  notice.type === "error" ? styles.noticeError : styles.noticeSuccess,
                ]}
              >
                {notice.message}
              </Text>
            ) : null}
          </Section>

          <Section title="About">
            <InfoRow label="Protocol version" value={String(protocolVersion)} />
            <View style={styles.divider} />
            <InfoRow label="App version" value={appVersion} />
            <View style={styles.divider} />
            <InfoRow label="Build hint" value={buildHint} />
          </Section>

          <Section title="Reset">
            <Pressable
              accessibilityRole="button"
              onPress={clear}
              style={({ pressed }) => [styles.resetRow, pressed && styles.pressed]}
            >
              <Text style={styles.resetText}>Clear desktop URL</Text>
            </Pressable>
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

interface SectionProps {
  title: string;
  children: React.ReactNode;
}

function Section({ title, children }: SectionProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

interface InfoRowProps {
  label: string;
  value: string;
}

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.infoValue}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingBottom: spacing.huge,
    paddingTop: spacing.sm,
  },
  section: {
    marginTop: spacing.md,
  },
  autoConnectBanner: {
    ...type.subtle,
    color: colors.text.tertiary,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
  },
  sectionHeader: {
    ...type.micro,
    color: colors.text.tertiary,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionBody: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.background.secondary,
    borderWidth: layout.hairline,
    borderColor: colors.border.subtle,
    borderRadius: radii.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  fieldLabel: {
    ...type.subtle,
    color: colors.text.tertiary,
  },
  input: {
    minHeight: 48,
    borderWidth: layout.hairline,
    borderColor: colors.border.default,
    borderRadius: radii.md,
    backgroundColor: colors.background.tertiary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    color: colors.text.primary,
    fontFamily: type.body.fontFamily,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
  },
  saveButton: {
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: colors.accent.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  saveButtonText: {
    color: "#ffffff",
    fontFamily: type.body.fontFamily,
    fontSize: fontSize.body,
    fontWeight: "600",
  },
  disabled: {
    opacity: 0.5,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    ...type.subtle,
    color: colors.text.secondary,
  },
  statusUrl: {
    ...type.subtle,
    color: colors.text.tertiary,
    flexShrink: 1,
  },
  helpText: {
    ...type.subtle,
    color: colors.text.tertiary,
  },
  notice: {
    ...type.subtle,
  },
  noticeSuccess: {
    color: colors.status.success,
  },
  noticeError: {
    color: colors.status.danger,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.lg,
    minHeight: 28,
  },
  infoLabel: {
    ...type.subtle,
    color: colors.text.tertiary,
  },
  infoValue: {
    ...type.body,
    color: colors.text.primary,
    flexShrink: 1,
    textAlign: "right",
  },
  divider: {
    height: layout.hairline,
    backgroundColor: colors.border.subtle,
  },
  resetRow: {
    minHeight: layout.minTapTarget,
    justifyContent: "center",
  },
  resetText: {
    ...type.body,
    color: colors.status.danger,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.6,
  },
});
