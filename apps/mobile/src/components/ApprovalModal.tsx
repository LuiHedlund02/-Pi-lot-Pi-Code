import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { requireBiometricConfirm } from "./BiometricGate";
import { colors, fontSize, layout, lineHeight, radii, spacing, type } from "../theme/tokens";

interface ApprovalModalProps {
  request: { requestId: string; sessionPath: string; request: unknown } | null;
  onRespond: (requestId: string, response: unknown) => Promise<void>;
  onDismiss: () => void;
}

type ParsedSelectOption = { label: string; value: string };

type ParsedRequest =
  | {
      method: "confirm";
      title: string;
      message: string;
      confirmLabel: string;
      cancelLabel: string;
    }
  | {
      method: "select";
      title: string;
      message: string;
      options: ParsedSelectOption[];
      defaultValue: string;
    }
  | {
      method: "input";
      title: string;
      message: string;
      placeholder: string;
      defaultValue: string;
    }
  | { method: "unknown"; title: string; message: string };

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : null;
}

function getString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseRequestShape(value: unknown): ParsedRequest {
  const record = asRecord(value);
  const config = asRecord(record?.config) ?? record;
  const method = getString(record?.method) || getString(record?.type);

  if (method === "confirm") {
    return {
      method,
      title: getString(config?.title, "Confirmation required"),
      message: getString(
        config?.message,
        getString(config?.label, "Please confirm this action."),
      ),
      confirmLabel: getString(config?.confirmLabel, "Approve"),
      cancelLabel: getString(config?.cancelLabel, "Deny"),
    };
  }

  if (method === "select") {
    const options = (Array.isArray(config?.options) ? config.options : [])
      .map((option) => {
        if (typeof option === "string") {
          return { label: option, value: option };
        }
        const optionRecord = asRecord(option);
        const optionValue = getString(optionRecord?.value);
        if (!optionValue) {
          return null;
        }
        return {
          label: getString(optionRecord?.label, optionValue),
          value: optionValue,
        };
      })
      .filter((option): option is ParsedSelectOption => Boolean(option));

    return {
      method,
      title: getString(config?.title, "Select an option"),
      message: getString(config?.message, getString(config?.label)),
      options,
      defaultValue: getString(config?.defaultValue, options[0]?.value ?? ""),
    };
  }

  if (method === "input") {
    return {
      method,
      title: getString(config?.title, "Input required"),
      message: getString(config?.message, getString(config?.label)),
      placeholder: getString(config?.placeholder),
      defaultValue: getString(config?.defaultValue),
    };
  }

  return {
    method: "unknown",
    title: "Extension request",
    message: "Unknown request — respond on desktop.",
  };
}

export function ApprovalModal({ request, onRespond, onDismiss }: ApprovalModalProps) {
  const parsed = useMemo(
    () => (request ? parseRequestShape(request.request) : null),
    [request],
  );
  const [submitting, setSubmitting] = useState(false);
  const [selectValue, setSelectValue] = useState("");
  const [inputValue, setInputValue] = useState("");
  const insets = useSafeAreaInsets();

  const fade = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(Dimensions.get("window").height)).current;

  useEffect(() => {
    if (parsed?.method === "select") {
      setSelectValue(parsed.defaultValue);
    }
    if (parsed?.method === "input") {
      setInputValue(parsed.defaultValue);
    }
  }, [parsed]);

  useEffect(() => {
    if (request) {
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.spring(slide, {
          toValue: 0,
          damping: 22,
          stiffness: 220,
          mass: 0.9,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      fade.setValue(0);
      slide.setValue(Dimensions.get("window").height);
    }
  }, [fade, request, slide]);

  const submit = async (response: unknown, reason: string) => {
    if (!request) {
      return;
    }
    const confirmed = await requireBiometricConfirm(reason);
    if (!confirmed) {
      return;
    }
    setSubmitting(true);
    try {
      await onRespond(request.requestId, response);
      onDismiss();
    } finally {
      setSubmitting(false);
    }
  };

  if (!request || !parsed) {
    return null;
  }

  const sheetMaxHeight = Dimensions.get("window").height * 0.8;

  return (
    <Modal
      animationType="none"
      transparent
      visible
      onRequestClose={onDismiss}
      presentationStyle="overFullScreen"
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: fade }]}>
          <Pressable
            accessibilityLabel="Dismiss approval"
            accessibilityRole="button"
            onPress={() => {
              if (!submitting) {
                onDismiss();
              }
            }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          pointerEvents="box-none"
          style={styles.kbWrap}
        >
          <Animated.View
            style={[
              styles.sheet,
              {
                maxHeight: sheetMaxHeight,
                paddingBottom: spacing.xxl + insets.bottom,
                transform: [{ translateY: slide }],
              },
            ]}
          >
            <View style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <ScrollView
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.eyebrow}>Approval required</Text>
              <Text style={styles.title}>{parsed.title}</Text>
              {parsed.message ? <Text style={styles.message}>{parsed.message}</Text> : null}

              {parsed.method === "select" ? (
                <View style={styles.optionList}>
                  {parsed.options.map((option) => {
                    const selected = option.value === selectValue;
                    return (
                      <Pressable
                        accessibilityLabel={option.label}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        key={option.value}
                        onPress={() => setSelectValue(option.value)}
                        style={({ pressed }) => [
                          styles.optionRow,
                          selected && styles.optionRowSelected,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View
                          style={[
                            styles.optionDot,
                            selected && styles.optionDotSelected,
                          ]}
                        />
                        <Text style={styles.optionText}>{option.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {parsed.method === "input" ? (
                <TextInput
                  accessibilityLabel="Approval input"
                  editable={!submitting}
                  onChangeText={setInputValue}
                  placeholder={parsed.placeholder || "Enter a response"}
                  placeholderTextColor={colors.text.tertiary}
                  style={styles.input}
                  value={inputValue}
                />
              ) : null}
            </ScrollView>

            <View style={styles.actions}>
              {parsed.method === "confirm" ? (
                <>
                  <ActionButton
                    label={parsed.cancelLabel}
                    onPress={() =>
                      void submit({ confirmed: false }, "Deny extension request")
                    }
                    submitting={submitting}
                    variant="secondary"
                  />
                  <ActionButton
                    label={parsed.confirmLabel}
                    onPress={() =>
                      void submit({ confirmed: true }, "Approve extension request")
                    }
                    submitting={submitting}
                    variant="primary"
                  />
                </>
              ) : parsed.method === "select" ? (
                <>
                  <ActionButton
                    label="Dismiss"
                    onPress={() =>
                      void submit({ cancelled: true }, "Cancel extension request")
                    }
                    submitting={submitting}
                    variant="secondary"
                  />
                  <ActionButton
                    disabled={!selectValue}
                    label="Approve"
                    onPress={() =>
                      void submit(
                        { selected: selectValue },
                        "Approve extension request",
                      )
                    }
                    submitting={submitting}
                    variant="primary"
                  />
                </>
              ) : parsed.method === "input" ? (
                <>
                  <ActionButton
                    label="Dismiss"
                    onPress={() =>
                      void submit({ cancelled: true }, "Cancel extension request")
                    }
                    submitting={submitting}
                    variant="secondary"
                  />
                  <ActionButton
                    label="Submit"
                    onPress={() =>
                      void submit(
                        { value: inputValue },
                        "Submit extension response",
                      )
                    }
                    submitting={submitting}
                    variant="primary"
                  />
                </>
              ) : (
                <ActionButton
                  fullWidth
                  label="Dismiss"
                  onPress={() =>
                    void submit({ cancelled: true }, "Dismiss extension request")
                  }
                  submitting={submitting}
                  variant="secondary"
                />
              )}
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

interface ActionButtonProps {
  label: string;
  onPress: () => void;
  submitting: boolean;
  variant: "primary" | "secondary";
  disabled?: boolean;
  fullWidth?: boolean;
}

function ActionButton({
  label,
  onPress,
  submitting,
  variant,
  disabled = false,
  fullWidth = false,
}: ActionButtonProps) {
  const isDisabled = submitting || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        variant === "primary" ? styles.actionPrimary : styles.actionSecondary,
        fullWidth && styles.actionFull,
        isDisabled && styles.actionDisabled,
        pressed && !isDisabled && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          variant === "primary" ? styles.actionPrimaryText : styles.actionSecondaryText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay.scrim,
  },
  kbWrap: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.background.secondary,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderTopWidth: layout.hairline,
    borderLeftWidth: layout.hairline,
    borderRightWidth: layout.hairline,
    borderColor: colors.border.subtle,
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: layout.grabHandleWidth,
    height: layout.grabHandleHeight,
    borderRadius: layout.grabHandleHeight / 2,
    backgroundColor: colors.border.strong,
  },
  body: {
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  eyebrow: {
    ...type.micro,
    color: colors.accent.primary,
  },
  title: {
    ...type.title,
    color: colors.text.primary,
  },
  message: {
    ...type.body,
    color: colors.text.secondary,
  },
  optionList: {
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: layout.minTapTarget,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.background.tertiary,
    borderRadius: radii.md,
    borderWidth: layout.hairline,
    borderColor: colors.border.subtle,
  },
  optionRowSelected: {
    borderColor: colors.accent.primaryBorder,
    backgroundColor: colors.accent.primaryMuted,
  },
  optionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.border.strong,
  },
  optionDotSelected: {
    backgroundColor: colors.accent.primary,
    borderColor: colors.accent.primary,
  },
  optionText: {
    ...type.body,
    color: colors.text.primary,
    flex: 1,
  },
  input: {
    marginTop: spacing.sm,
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
  actions: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.lg,
  },
  actionButton: {
    flex: 1,
    height: 48,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  actionFull: {
    flex: 1,
  },
  actionPrimary: {
    backgroundColor: colors.accent.primary,
  },
  actionSecondary: {
    borderWidth: layout.hairline,
    borderColor: colors.border.strong,
    backgroundColor: "transparent",
  },
  actionDisabled: {
    opacity: 0.4,
  },
  actionText: {
    ...type.body,
    fontWeight: "600",
  },
  actionPrimaryText: {
    color: "#ffffff",
  },
  actionSecondaryText: {
    color: colors.text.primary,
  },
  pressed: {
    opacity: 0.6,
  },
});
