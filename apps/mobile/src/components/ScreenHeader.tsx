import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, iconSize, layout, spacing, type } from "../theme/tokens";

interface ScreenHeaderProps {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  /**
   * When true, shows a 1px hairline at the bottom edge. Default false — most
   * Pi Code screens prefer no separator and let typography do the work.
   */
  divider?: boolean;
  numberOfLines?: number;
}

/**
 * Compact, dense header used across every screen. The body height is exactly
 * 44pt and the bottom hairline (when shown) is the only horizontal rule on
 * the screen above the content.
 */
export function ScreenHeader({
  title,
  onBack,
  backLabel = "Back",
  leftSlot,
  rightSlot,
  divider = true,
  numberOfLines = 1,
}: ScreenHeaderProps) {
  const left = onBack ? (
    <Pressable
      accessibilityLabel={backLabel}
      accessibilityRole="button"
      hitSlop={spacing.sm}
      onPress={onBack}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Text style={styles.chevron}>‹</Text>
    </Pressable>
  ) : (
    leftSlot ?? <View style={styles.iconButton} />
  );

  const right = rightSlot ?? <View style={styles.rightPlaceholder} />;

  return (
    <View style={[styles.host, divider && styles.hostDivider]}>
      <View style={styles.row}>
        <View style={styles.side}>{left}</View>
        <View style={styles.titleWrap}>
          <Text numberOfLines={numberOfLines} style={styles.title}>
            {title}
          </Text>
        </View>
        <View style={[styles.side, styles.sideRight]}>{right}</View>
      </View>
    </View>
  );
}

const SIDE_MIN = 56;

const styles = StyleSheet.create({
  host: {
    backgroundColor: colors.background.primary,
    paddingHorizontal: spacing.sm,
  },
  hostDivider: {
    borderBottomWidth: layout.hairline,
    borderBottomColor: colors.border.subtle,
  },
  row: {
    height: layout.headerContentHeight,
    flexDirection: "row",
    alignItems: "center",
  },
  side: {
    minWidth: SIDE_MIN,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  sideRight: {
    alignItems: "flex-end",
  },
  titleWrap: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: spacing.sm,
  },
  title: {
    ...type.title,
    color: colors.text.primary,
    textAlign: "center",
  },
  iconButton: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  chevron: {
    color: colors.text.primary,
    fontSize: iconSize.xl,
    lineHeight: iconSize.xl,
    fontWeight: "300",
    marginTop: -2,
  },
  rightPlaceholder: {
    minWidth: 24,
    height: layout.minTapTarget,
  },
  pressed: {
    opacity: 0.6,
  },
});
