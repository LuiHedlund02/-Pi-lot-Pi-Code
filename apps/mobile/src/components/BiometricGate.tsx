import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  AppState,
  type AppStateStatus,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { colors, spacing, type } from "../theme/tokens";

interface BiometricGateProps {
  children: ReactNode;
}

type GateStatus = "idle" | "prompting" | "locked" | "error";

async function canUseBiometrics(): Promise<boolean> {
  const [hasHardware, isEnrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hasHardware && isEnrolled;
}

export async function requireBiometricConfirm(reason: string): Promise<boolean> {
  if (!(await canUseBiometrics())) {
    return true;
  }

  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: reason,
    cancelLabel: "Cancel",
    disableDeviceFallback: false,
  });
  return result.success;
}

export function BiometricGate({ children }: BiometricGateProps) {
  const [needsBiometric, setNeedsBiometric] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [status, setStatus] = useState<GateStatus>("idle");
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const prompt = async () => {
    setStatus("prompting");
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock Pi Code",
        cancelLabel: "Cancel",
        disableDeviceFallback: false,
      });
      if (result.success) {
        setUnlocked(true);
        setStatus("idle");
      } else {
        setUnlocked(false);
        setStatus("locked");
      }
    } catch {
      setUnlocked(false);
      setStatus("error");
    }
  };

  useEffect(() => {
    let mounted = true;

    void (async () => {
      const available = await canUseBiometrics();
      if (!mounted) {
        return;
      }
      setNeedsBiometric(available);
      if (!available) {
        setUnlocked(true);
        return;
      }
      await prompt();
    })();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!needsBiometric) {
      return;
    }

    const subscription = AppState.addEventListener("change", (nextState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      if (previousState.match(/inactive|background/u) && nextState === "active") {
        setUnlocked(false);
        fadeAnim.setValue(0);
        void prompt();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [fadeAnim, needsBiometric]);

  useEffect(() => {
    if (needsBiometric && !unlocked) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
    } else {
      fadeAnim.setValue(0);
    }
  }, [fadeAnim, needsBiometric, unlocked]);

  if (needsBiometric === null) {
    return <View style={styles.lockScreen} />;
  }

  if (!needsBiometric || unlocked) {
    return <>{children}</>;
  }

  const subline =
    status === "prompting"
      ? "Authenticating…"
      : status === "error"
        ? "Authentication failed. Tap to retry."
        : "Locked. Tap to unlock.";

  return (
    <Animated.View style={[styles.lockScreen, { opacity: fadeAnim }]}>
      <View style={styles.brandWrap} pointerEvents="none">
        <Text style={styles.wordmark}>Pi Code</Text>
        <Text style={styles.subline}>{subline}</Text>
      </View>
      <Pressable
        accessibilityLabel="Re-prompt biometric unlock"
        accessibilityRole="button"
        onPress={() => {
          void prompt();
        }}
        style={({ pressed }) => [styles.tapArea, pressed && styles.tapAreaPressed]}
      >
        <Text style={styles.tapHint}>tap to unlock</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  lockScreen: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  brandWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: spacing.xxxl,
    gap: spacing.sm,
  },
  wordmark: {
    ...type.display,
    color: colors.text.primary,
  },
  subline: {
    ...type.subtle,
    color: colors.text.tertiary,
  },
  tapArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tapAreaPressed: {
    opacity: 0.6,
  },
  tapHint: {
    ...type.micro,
    color: colors.text.disabled,
  },
});
