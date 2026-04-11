import type { PiCodeBridge } from "@picode/shared";

const bridge = (window as unknown as { piCode?: PiCodeBridge }).piCode;

if (!bridge) {
  // This happens when the renderer is loaded outside Electron (e.g., inside a
  // preview <webview> that points at our own dev server, or in a plain browser
  // tab during debugging). The full app cannot work without the IPC bridge —
  // we surface a helpful error instead of crashing on `undefined.onSessionEvent`.
  const message = "Pi Code IPC bridge unavailable — this UI must be loaded inside the Pi Code Electron shell.";
  console.error(message);

  if (typeof document !== "undefined") {
    document.title = "Pi Code (preview unavailable)";
  }
}

const missingBridgeError = () =>
  new Error("Pi Code IPC bridge unavailable. The app must run inside Electron, not a standalone browser or webview.");

const noopUnsubscribe = (): void => {
  /* no-op */
};

const fallback: PiCodeBridge = new Proxy({} as PiCodeBridge, {
  get: (_target, prop) => {
    // Event subscription methods should return a no-op unsubscribe so callers
    // (like useIpcEvents) don't crash when destructuring the return value.
    if (typeof prop === "string" && prop.startsWith("on")) {
      return () => noopUnsubscribe;
    }

    // getAppVersion is the only sync method — return an empty string.
    if (prop === "getAppVersion") {
      return () => "";
    }

    // Everything else returns a rejected promise so async flows surface a
    // clear error rather than `undefined is not a function`.
    return () => Promise.reject(missingBridgeError());
  },
});

export const api: PiCodeBridge = bridge ?? fallback;
