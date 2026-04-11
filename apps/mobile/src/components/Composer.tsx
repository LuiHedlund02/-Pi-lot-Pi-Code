import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { requireBiometricConfirm } from "./BiometricGate";
import { colors, fontSize, iconSize, layout, lineHeight, spacing, type } from "../theme/tokens";

interface ComposerProps {
  onSend(text: string): void;
  onAbort(): void;
  disabled: boolean;
  canAbort: boolean;
}

const MAX_INPUT_HEIGHT = fontSize.body * 1.6 * 4 + spacing.sm * 2;
const MIN_INPUT_HEIGHT = fontSize.body * 1.6 + spacing.sm;

export function Composer({ onSend, onAbort, disabled, canAbort }: ComposerProps) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const insets = useSafeAreaInsets();

  const trimmed = text.trim();
  const canSend = trimmed.length > 0 && !disabled;

  const send = async () => {
    if (!canSend) {
      return;
    }
    const confirmed = await requireBiometricConfirm("Send prompt");
    if (!confirmed) {
      return;
    }
    onSend(trimmed);
    setText("");
  };

  const abort = async () => {
    if (disabled || !canAbort) {
      return;
    }
    const confirmed = await requireBiometricConfirm("Abort current run");
    if (!confirmed) {
      return;
    }
    onAbort();
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
    >
      <View
        style={[
          styles.container,
          { paddingBottom: spacing.md + Math.max(0, insets.bottom - spacing.xs) },
        ]}
      >
        <View style={styles.divider} />
        <View style={[styles.inputRow, focused && styles.inputRowFocused]}>
          <Text style={styles.chevron} accessible={false}>
            ›
          </Text>
          <TextInput
            accessibilityLabel="Prompt input"
            editable={!disabled}
            multiline
            onBlur={() => setFocused(false)}
            onChangeText={setText}
            onFocus={() => setFocused(true)}
            placeholder="Send a prompt to your desktop…"
            placeholderTextColor={colors.text.tertiary}
            scrollEnabled
            style={[styles.input, disabled && styles.inputDisabled]}
            value={text}
          />
          {canAbort ? (
            <Pressable
              accessibilityLabel="Abort current run"
              accessibilityRole="button"
              hitSlop={spacing.sm}
              onPress={() => void abort()}
              style={({ pressed }) => [styles.stopButton, pressed && styles.pressed]}
            >
              <Text style={styles.stopText}>Stop</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel="Send prompt"
            accessibilityRole="button"
            disabled={!canSend}
            hitSlop={spacing.sm}
            onPress={() => void send()}
            style={({ pressed }) => [
              styles.sendButton,
              !canSend && styles.sendButtonDisabled,
              pressed && canSend && styles.pressed,
            ]}
          >
            <Text style={styles.sendGlyph}>↑</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.background.primary,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  divider: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: layout.hairline,
    backgroundColor: colors.border.subtle,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    minHeight: layout.minTapTarget,
  },
  inputRowFocused: {
    // visually subtle: the chevron brightens via styles.chevron color callback
  },
  chevron: {
    ...type.subtle,
    color: colors.text.tertiary,
    fontSize: iconSize.sm,
    lineHeight: 28,
    paddingBottom: 6,
  },
  input: {
    flex: 1,
    minHeight: MIN_INPUT_HEIGHT,
    maxHeight: MAX_INPUT_HEIGHT,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    paddingHorizontal: 0,
    color: colors.text.primary,
    fontFamily: type.body.fontFamily,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    textAlignVertical: "top",
  },
  inputDisabled: {
    color: colors.text.disabled,
  },
  stopButton: {
    height: layout.composerSendSize,
    paddingHorizontal: spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  stopText: {
    ...type.subtle,
    color: colors.status.danger,
    fontWeight: "600",
  },
  sendButton: {
    width: layout.composerSendSize,
    height: layout.composerSendSize,
    borderRadius: layout.composerSendSize / 2,
    backgroundColor: colors.accent.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  sendGlyph: {
    color: "#ffffff",
    fontSize: iconSize.sm,
    lineHeight: 20,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.6,
  },
});
