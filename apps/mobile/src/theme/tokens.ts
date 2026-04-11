import { Platform, type TextStyle } from "react-native";

/**
 * Pi Code mobile design tokens.
 *
 * The aesthetic is "command center on a phone": near-black backgrounds, a
 * single indigo accent, status colors used as pin-pricks rather than washes,
 * and a 4-based spatial rhythm. Everything that is consumed by a component
 * lives here so screens never reach for raw hex or magic numbers.
 */

export const colors = {
  background: {
    primary: "#0a0a0c",
    secondary: "#131316",
    tertiary: "#1c1c20",
  },
  border: {
    subtle: "#232328",
    default: "#2c2c33",
    strong: "#3a3a42",
  },
  text: {
    primary: "#f4f4f5",
    secondary: "#a1a1aa",
    tertiary: "#71717a",
    disabled: "#52525b",
  },
  accent: {
    primary: "#818cf8",
    primaryStrong: "#a5b4fc",
    primaryMuted: "#818cf81f", // 12% alpha
    primaryBorder: "#818cf866", // ~40% alpha
  },
  status: {
    success: "#4ade80",
    warning: "#fbbf24",
    danger: "#f87171",
    idle: "#71717a",
  },
  overlay: {
    scrim: "rgba(0,0,0,0.55)",
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radii = {
  none: 0,
  sm: 6,
  md: 10,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

export const fontSize = {
  micro: 11,
  subtle: 13,
  body: 15,
  mono: 14,
  title: 18,
  display: 22,
} as const;

export const fontWeight = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const satisfies Record<string, TextStyle["fontWeight"]>;

export const lineHeight = {
  micro: Math.round(11 * 1.4),
  subtle: Math.round(13 * 1.4),
  body: 22,
  mono: 20,
  title: Math.round(18 * 1.4),
  display: Math.round(22 * 1.4),
} as const;

const monoFamily = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
}) as string;

const systemFamily = Platform.select({
  ios: "System",
  android: "Roboto",
  default: "System",
}) as string;

/**
 * Type scale ready to spread into a `<Text style={...}>`. Always reach for
 * these — never call `fontSize: 14` directly in a component.
 */
export const type = {
  display: {
    fontFamily: systemFamily,
    fontSize: fontSize.display,
    lineHeight: lineHeight.display,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.4,
    color: colors.text.primary,
  },
  title: {
    fontFamily: systemFamily,
    fontSize: fontSize.title,
    lineHeight: lineHeight.title,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.2,
    color: colors.text.primary,
  },
  body: {
    fontFamily: systemFamily,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    fontWeight: fontWeight.regular,
    color: colors.text.primary,
  },
  subtle: {
    fontFamily: systemFamily,
    fontSize: fontSize.subtle,
    lineHeight: lineHeight.subtle,
    fontWeight: fontWeight.regular,
    color: colors.text.secondary,
  },
  micro: {
    fontFamily: systemFamily,
    fontSize: fontSize.micro,
    lineHeight: lineHeight.micro,
    fontWeight: fontWeight.medium,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.text.tertiary,
  },
  mono: {
    fontFamily: monoFamily,
    fontSize: fontSize.mono,
    lineHeight: lineHeight.mono,
    fontWeight: fontWeight.medium,
    color: colors.text.secondary,
  },
} as const satisfies Record<string, TextStyle>;

export const fonts = {
  system: systemFamily,
  mono: monoFamily,
} as const;

export const layout = {
  headerContentHeight: 44,
  minTapTarget: 44,
  composerSendSize: 32,
  grabHandleWidth: 40,
  grabHandleHeight: 4,
  hairline: 1,
} as const;

/**
 * Glyph sizes for Unicode icon characters (›, ‹, ⚙, ↑). These are not body
 * text — they are decorative shapes — but they live here so screens never
 * scatter raw font-size numbers.
 */
export const iconSize = {
  sm: 18,
  md: 22,
  lg: 26,
  xl: 32,
} as const;

export type ColorTokens = typeof colors;
export type SpacingTokens = typeof spacing;
export type TypeTokens = typeof type;
