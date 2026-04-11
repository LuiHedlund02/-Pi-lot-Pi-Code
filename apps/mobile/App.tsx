import "react-native-gesture-handler";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { NavigationContainer, createNavigationContainerRef, type Theme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Linking from "expo-linking";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { PROTOCOL_VERSION } from "./src/api/types";
import { getDesktopUrl } from "./src/api/client-url";
import { createWsClient, type WsClient, type WsConnectionState } from "./src/api/ws";
import { BiometricGate } from "./src/components/BiometricGate";
import { HomeScreen } from "./src/screens/HomeScreen";
import { SessionsScreen } from "./src/screens/SessionsScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { colors, fonts, fontWeight } from "./src/theme/tokens";

export type RootStackParamList = {
  Home: { sessionPath: string; sessionTitle?: string };
  Sessions: undefined;
  Settings: { autoConnectUrl?: string } | undefined;
};

interface PendingApproval {
  requestId: string;
  sessionPath: string;
  request: unknown;
}

interface ApprovalResolution {
  requestId: string;
  responder: string;
}

interface ClientContextValue {
  baseUrl: string | null;
  setBaseUrl: (url: string | null) => void;
  wsClient: WsClient;
  wsState: WsConnectionState;
  wsError?: string;
  pendingApproval: PendingApproval | null;
  dismissPendingApproval: (requestId?: string) => void;
  latestApprovalResolution: ApprovalResolution | null;
  protocolVersion: number;
}

const ClientContext = createContext<ClientContextValue | null>(null);
const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

const navigationTheme: Theme = {
  dark: true,
  colors: {
    primary: colors.accent.primary,
    background: colors.background.primary,
    card: colors.background.secondary,
    text: colors.text.primary,
    border: colors.border.subtle,
    notification: colors.accent.primary,
  },
  fonts: {
    regular: { fontFamily: fonts.system, fontWeight: fontWeight.regular },
    medium: { fontFamily: fonts.system, fontWeight: fontWeight.medium },
    bold: { fontFamily: fonts.system, fontWeight: fontWeight.semibold },
    heavy: { fontFamily: fonts.system, fontWeight: fontWeight.bold },
  },
};

export function useClient(): ClientContextValue {
  const value = useContext(ClientContext);
  if (!value) {
    throw new Error("useClient must be used within the Pi Code client provider.");
  }
  return value;
}

export default function App() {
  const wsClientRef = useRef<WsClient | null>(null);
  if (!wsClientRef.current) {
    wsClientRef.current = createWsClient();
  }

  const wsClient = wsClientRef.current;
  const [initializing, setInitializing] = useState(true);
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [wsState, setWsState] = useState<WsConnectionState>("idle");
  const [wsError, setWsError] = useState<string | undefined>(undefined);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [latestApprovalResolution, setLatestApprovalResolution] = useState<ApprovalResolution | null>(null);
  const pendingAutoConnectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;

    void (async () => {
      const storedUrl = await getDesktopUrl();
      if (!mounted) {
        return;
      }
      setBaseUrl(storedUrl);
      setInitializing(false);
    })();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!baseUrl) {
      wsClient.disconnect();
      return;
    }
    wsClient.connect(baseUrl);
    return () => {
      wsClient.disconnect();
    };
  }, [baseUrl, wsClient]);

  useEffect(() => {
    const offState = wsClient.onState((nextState, detail) => {
      setWsState(nextState);
      setWsError(detail?.error);
    });
    const offRequest = wsClient.onExtensionUIRequest((request) => {
      setPendingApproval(request);
    });
    const offResolution = wsClient.onApprovalResolved((resolution) => {
      setLatestApprovalResolution(resolution);
      setPendingApproval((current) => (current?.requestId === resolution.requestId ? null : current));
    });

    return () => {
      offState();
      offRequest();
      offResolution();
    };
  }, [wsClient]);

  const navigateToAutoConnect = useCallback((targetUrl: string) => {
    if (!targetUrl) {
      return;
    }

    if (navigationRef.isReady()) {
      pendingAutoConnectUrlRef.current = null;
      navigationRef.navigate("Settings", { autoConnectUrl: targetUrl });
      return;
    }

    pendingAutoConnectUrlRef.current = targetUrl;
  }, []);

  const handleDeepLink = useCallback(
    (rawUrl: string | null) => {
      if (!rawUrl) {
        return;
      }

      const parsed = Linking.parse(rawUrl);
      const pathTarget = parsed.path?.replace(/^--\//u, "").replace(/^\/+/, "") ?? "";
      const routeTarget = parsed.hostname === "connect" ? parsed.hostname : pathTarget;
      if (routeTarget !== "connect") {
        return;
      }

      const queryUrl = parsed.queryParams?.url;
      const targetUrl = Array.isArray(queryUrl) ? queryUrl[0] : queryUrl;
      if (typeof targetUrl !== "string" || targetUrl.length === 0) {
        return;
      }

      navigateToAutoConnect(targetUrl);
    },
    [navigateToAutoConnect],
  );

  useEffect(() => {
    let mounted = true;
    const subscription = Linking.addEventListener("url", ({ url }) => {
      handleDeepLink(url);
    });

    void (async () => {
      const initialUrl = await Linking.getInitialURL();
      if (mounted) {
        handleDeepLink(initialUrl);
      }
    })();

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [handleDeepLink]);

  const contextValue = useMemo<ClientContextValue>(
    () => ({
      baseUrl,
      setBaseUrl,
      wsClient,
      wsState,
      wsError,
      pendingApproval,
      dismissPendingApproval: (requestId) => {
        setPendingApproval((current) => {
          if (!current) {
            return current;
          }
          if (!requestId || current.requestId === requestId) {
            return null;
          }
          return current;
        });
      },
      latestApprovalResolution,
      protocolVersion: PROTOCOL_VERSION,
    }),
    [baseUrl, latestApprovalResolution, pendingApproval, wsClient, wsError, wsState],
  );

  if (initializing) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator color={colors.accent.primary} size="small" />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <ClientContext.Provider value={contextValue}>
          <BiometricGate>
            <NavigationContainer
              onReady={() => {
                const pendingAutoConnectUrl = pendingAutoConnectUrlRef.current;
                if (!pendingAutoConnectUrl) {
                  return;
                }

                pendingAutoConnectUrlRef.current = null;
                navigationRef.navigate("Settings", { autoConnectUrl: pendingAutoConnectUrl });
              }}
              ref={navigationRef}
              theme={navigationTheme}
            >
              <Stack.Navigator
                initialRouteName={baseUrl ? "Sessions" : "Settings"}
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.background.primary },
                  animation: "slide_from_right",
                }}
              >
                <Stack.Screen component={HomeScreen} name="Home" />
                <Stack.Screen component={SessionsScreen} name="Sessions" />
                <Stack.Screen component={SettingsScreen} name="Settings" />
              </Stack.Navigator>
            </NavigationContainer>
          </BiometricGate>
        </ClientContext.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.primary,
  },
});
