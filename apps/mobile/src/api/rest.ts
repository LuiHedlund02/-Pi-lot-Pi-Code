export interface RestErrorBody {
  ok: false;
  code: string;
  message: string;
  [k: string]: unknown;
}

export class RestError extends Error {
  constructor(
    public status: number,
    public body: RestErrorBody | null,
    message: string,
  ) {
    super(message);
    this.name = "RestError";
  }
}

export interface HealthResponse {
  ok: true;
  protocolVersion: number;
  serverVersion: string;
}

type JsonRecord = Record<string, unknown>;

const REQUEST_TIMEOUT_MS = 15_000;
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function withTimeoutSignal(): { controller: AbortController; timeoutId: ReturnType<typeof setTimeout> } {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return { controller, timeoutId };
}

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : null;
}

function asRestErrorBody(value: unknown): RestErrorBody | null {
  const record = asRecord(value);
  if (!record || record.ok !== false || typeof record.code !== "string" || typeof record.message !== "string") {
    return null;
  }
  return record as RestErrorBody;
}

function isHealthResponse(value: unknown): value is HealthResponse {
  const record = asRecord(value);
  return Boolean(
    record &&
      record.ok === true &&
      typeof record.protocolVersion === "number" &&
      typeof record.serverVersion === "string",
  );
}

function buildUrl(baseUrl: string, pathname: string, searchParams?: Record<string, string>): string {
  const url = new URL(pathname, `${baseUrl.replace(/\/+$/u, "")}/`);
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

function utf8ToBytes(value: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value);
  }

  const encoded = encodeURIComponent(value);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    const char = encoded[i];
    if (char === "%") {
      const hex = encoded.slice(i + 1, i + 3);
      bytes.push(Number.parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(char.charCodeAt(0));
    }
  }
  return Uint8Array.from(bytes);
}

function base64EncodeBytes(bytes: Uint8Array): string {
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;

    output += BASE64_ALPHABET[(triple >> 18) & 0x3f] ?? "";
    output += BASE64_ALPHABET[(triple >> 12) & 0x3f] ?? "";
    output += i + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 0x3f] ?? "" : "=";
    output += i + 2 < bytes.length ? BASE64_ALPHABET[triple & 0x3f] ?? "" : "=";
  }
  return output;
}

function encodeBase64Utf8(value: string): string {
  if (typeof btoa === "function") {
    return btoa(unescape(encodeURIComponent(value)));
  }
  return base64EncodeBytes(utf8ToBytes(value));
}

function encodeSessionPath(sessionPath: string): string {
  const base64 = encodeBase64Utf8(sessionPath);
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function getFriendlyErrorMessage(status: number, body: RestErrorBody | null, statusText: string): string {
  if (status === 401 && body?.code === "not_trusted_peer") {
    return "This phone isn't on the same Tailscale user as your desktop.";
  }
  if (status === 403 && body?.code === "awaiting_trust") {
    return "Awaiting approval on the desktop. Open Settings → Mobile on Pi Code and trust this device.";
  }
  if (body?.message) {
    return body.message;
  }
  return statusText || `HTTP ${status}`;
}

async function request(baseUrl: string, pathname: string, init?: RequestInit): Promise<unknown> {
  const { controller, timeoutId } = withTimeoutSignal();
  try {
    const response = await fetch(buildUrl(baseUrl, pathname), {
      ...init,
      signal: controller.signal,
    });
    const parsed = await parseJson(response);
    if (!response.ok) {
      const body = asRestErrorBody(parsed);
      throw new RestError(response.status, body, getFriendlyErrorMessage(response.status, body, response.statusText));
    }
    return parsed;
  } catch (error) {
    if (error instanceof RestError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Request timed out after 15 seconds.");
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timeoutId);
  }
}

async function postJson(baseUrl: string, pathname: string, body: unknown): Promise<unknown> {
  return request(baseUrl, pathname, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

/** GET /api/health — unauthenticated probe. */
export async function fetchHealth(baseUrl: string): Promise<HealthResponse> {
  const response = await request(baseUrl, "/api/health");
  if (!isHealthResponse(response)) {
    throw new Error("Desktop health response did not match the expected shape.");
  }
  return response;
}

/** GET /api/workspaces */
export async function fetchWorkspaces(baseUrl: string): Promise<unknown[]> {
  const response = await request(baseUrl, "/api/workspaces");
  if (!Array.isArray(response)) {
    throw new Error("Desktop returned an invalid workspaces payload.");
  }
  return response;
}

/** GET /api/sessions?workspaceId=... */
export async function fetchSessions(baseUrl: string, workspaceId: string): Promise<unknown[]> {
  const { controller, timeoutId } = withTimeoutSignal();
  try {
    const response = await fetch(buildUrl(baseUrl, "/api/sessions", { workspaceId }), {
      signal: controller.signal,
    });
    const parsed = await parseJson(response);
    if (!response.ok) {
      const body = asRestErrorBody(parsed);
      throw new RestError(response.status, body, getFriendlyErrorMessage(response.status, body, response.statusText));
    }
    if (!Array.isArray(parsed)) {
      throw new Error("Desktop returned an invalid sessions payload.");
    }
    return parsed;
  } catch (error) {
    if (error instanceof RestError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Request timed out after 15 seconds.");
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timeoutId);
  }
}

/** GET /api/sessions/:encodedPath (returns SessionSnapshot) */
export async function fetchSessionSnapshot(baseUrl: string, sessionPath: string): Promise<unknown> {
  return request(baseUrl, `/api/sessions/${encodeSessionPath(sessionPath)}`);
}

/** POST /api/sessions/:encodedPath/prompt */
export async function postPrompt(
  baseUrl: string,
  sessionPath: string,
  text: string,
  idempotencyKey: string,
): Promise<void> {
  await postJson(baseUrl, `/api/sessions/${encodeSessionPath(sessionPath)}/prompt`, { text, idempotencyKey });
}

/** POST /api/sessions/:encodedPath/abort */
export async function postAbort(baseUrl: string, sessionPath: string, idempotencyKey: string): Promise<void> {
  await postJson(baseUrl, `/api/sessions/${encodeSessionPath(sessionPath)}/abort`, { idempotencyKey });
}

/** POST /api/sessions/:encodedPath/steer */
export async function postSteer(
  baseUrl: string,
  sessionPath: string,
  text: string,
  idempotencyKey: string,
): Promise<void> {
  await postJson(baseUrl, `/api/sessions/${encodeSessionPath(sessionPath)}/steer`, { text, idempotencyKey });
}

/** POST /api/extension/:requestId/respond */
export async function postExtensionResponse(
  baseUrl: string,
  requestId: string,
  response: unknown,
  idempotencyKey: string,
): Promise<{ ok: true; decision: "approve" | "deny" } | { ok: false; code: string; message: string }> {
  const parsed = await postJson(baseUrl, `/api/extension/${encodeURIComponent(requestId)}/respond`, {
    response,
    idempotencyKey,
  });
  const record = asRecord(parsed);
  if (!record || typeof record.ok !== "boolean") {
    throw new Error("Desktop returned an invalid extension response payload.");
  }
  if (record.ok === true && (record.decision === "approve" || record.decision === "deny")) {
    return { ok: true, decision: record.decision };
  }
  if (record.ok === false && typeof record.code === "string" && typeof record.message === "string") {
    return { ok: false, code: record.code, message: record.message };
  }
  throw new Error("Desktop returned an invalid extension response payload.");
}

export { encodeSessionPath };
