import * as SecureStore from "expo-secure-store";

const DESKTOP_URL_KEY = "picode.desktop-url";

function normalizeDesktopUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Enter your desktop URL first.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid desktop URL, for example http://100.x.y.z:3210.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Desktop URL must start with http:// or https://.");
  }

  parsed.hash = "";
  parsed.search = "";
  const pathname = parsed.pathname.replace(/\/+$/u, "");
  return `${parsed.origin}${pathname === "/" ? "" : pathname}`;
}

export async function getDesktopUrl(): Promise<string | null> {
  return SecureStore.getItemAsync(DESKTOP_URL_KEY);
}

export async function setDesktopUrl(url: string): Promise<void> {
  const normalized = normalizeDesktopUrl(url);
  await SecureStore.setItemAsync(DESKTOP_URL_KEY, normalized);
}

export async function clearDesktopUrl(): Promise<void> {
  await SecureStore.deleteItemAsync(DESKTOP_URL_KEY);
}
