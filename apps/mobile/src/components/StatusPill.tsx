import { StyleSheet, Text, View } from "react-native";
import type { WsConnectionState } from "../api/ws";
import { colors, spacing, type } from "../theme/tokens";

interface StatusPillProps {
  state: WsConnectionState;
}

interface Presentation {
  label: string;
  color: string;
}

const PRESENTATION: Record<WsConnectionState, Presentation> = {
  idle: { label: "Disconnected", color: colors.status.idle },
  connecting: { label: "Connecting…", color: colors.status.warning },
  handshaking: { label: "Connecting…", color: colors.status.warning },
  ready: { label: "Connected", color: colors.status.success },
  reconnecting: { label: "Reconnecting…", color: colors.status.warning },
  fatal: { label: "Failed", color: colors.status.danger },
};

export function StatusPill({ state }: StatusPillProps) {
  const presentation = PRESENTATION[state];

  return (
    <View
      accessibilityLabel={`Connection ${presentation.label}`}
      accessibilityRole="text"
      style={styles.container}
    >
      <View style={[styles.dot, { backgroundColor: presentation.color }]} />
      <Text style={styles.label}>{presentation.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    ...type.subtle,
    color: colors.text.secondary,
  },
});
