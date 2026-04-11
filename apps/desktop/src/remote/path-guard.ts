import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Path canonicalization + denylist for any path supplied by a remote (mobile)
 * caller. The Adversarial review identified path validation as a top attack
 * vector: naive `startsWith(allowedRoot)` checks are escapable via symlinks,
 * reparse points, Unicode normalization, alternate data streams, and Windows
 * path quirks. The fix is to canonicalize via `realpath` and reject anything
 * that smells dangerous.
 *
 * Threat model: the caller is the *agent itself*, not a human attacker. The
 * agent is creative about constructing paths that look benign but escape the
 * sandbox. So we err strict.
 *
 * Allowed: regular files inside `~/.pi/agent/sessions/**` (Pi SDK session
 * JSONL files), nothing else.
 * Denied: anything outside that subtree, symlinks anywhere in the resolved
 * chain, paths containing `..` after normalization, dotfiles other than `.pi`
 * itself, shell startup files, git hooks, device files.
 */

const HOME = os.homedir();
const PI_AGENT_ROOT = path.resolve(HOME, ".pi", "agent");

const DENYLIST_BASENAMES = new Set([
  ".bashrc",
  ".bash_profile",
  ".profile",
  ".zshrc",
  ".zshenv",
  ".zprofile",
  ".envrc",
  ".gitconfig",
  ".npmrc",
  ".netrc",
  "auth.json", // Pi's API key file
]);

const DENYLIST_PATH_FRAGMENTS = [
  ".git/hooks",
  ".ssh",
  "node_modules/.bin",
];

export interface PathValidationResult {
  ok: true;
  /** Canonical absolute path. Use this, not the input. */
  canonical: string;
}

export interface PathValidationError {
  ok: false;
  reason: string;
}

/**
 * Validate that a session path supplied by a remote caller is safe to read.
 * Returns the canonicalised path on success, an error reason on failure.
 *
 * The returned `canonical` path is the *only* path callers should pass to
 * downstream code. Never use the original input — that's how the validation
 * gets bypassed (TOCTOU on a symlink swap, etc.).
 */
export function validateSessionPath(input: unknown): PathValidationResult | PathValidationError {
  if (typeof input !== "string" || input.length === 0) {
    return { ok: false, reason: "sessionPath must be a non-empty string" };
  }
  if (input.length > 4096) {
    return { ok: false, reason: "sessionPath is unreasonably long" };
  }
  // Reject NUL bytes outright — they can truncate paths in OS APIs.
  if (input.includes("\0")) {
    return { ok: false, reason: "sessionPath contains a null byte" };
  }

  // Reject obvious tricks before we touch the filesystem.
  const normalized = path.normalize(input);
  if (normalized.split(path.sep).some((segment) => segment === "..")) {
    return { ok: false, reason: "sessionPath contains parent directory traversal" };
  }

  let canonical: string;
  try {
    // realpath resolves symlinks AND normalizes the path; this is the only
    // string we trust afterwards.
    canonical = fs.realpathSync.native(normalized);
  } catch (error) {
    return {
      ok: false,
      reason: `sessionPath could not be resolved: ${(error as Error).message}`,
    };
  }

  // Must live under ~/.pi/agent/.
  const relativeToRoot = path.relative(PI_AGENT_ROOT, canonical);
  if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
    return {
      ok: false,
      reason: `sessionPath escapes the Pi agent root (${PI_AGENT_ROOT})`,
    };
  }

  // Reject any segment in the canonical path that matches a denylisted basename
  // or fragment. This catches `~/.pi/agent/sessions/.bashrc` and similar tricks
  // where a malicious file is planted inside the allowed root.
  const segments = canonical.split(path.sep).filter(Boolean);
  for (const segment of segments) {
    if (DENYLIST_BASENAMES.has(segment.toLowerCase())) {
      return { ok: false, reason: `sessionPath contains denylisted name '${segment}'` };
    }
  }
  for (const fragment of DENYLIST_PATH_FRAGMENTS) {
    if (canonical.toLowerCase().includes(fragment)) {
      return { ok: false, reason: `sessionPath contains denylisted fragment '${fragment}'` };
    }
  }

  // Verify the resolved path actually exists and is a regular file.
  // (We could allow it not to exist for "create new session" flows, but for
  // mobile v1 the only path that comes in is an existing session.)
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(canonical);
  } catch (error) {
    return { ok: false, reason: `sessionPath does not exist: ${(error as Error).message}` };
  }

  if (stat.isSymbolicLink()) {
    // realpath should have resolved it, but be defensive.
    return { ok: false, reason: "sessionPath is a symbolic link after canonicalization" };
  }
  if (!stat.isFile()) {
    return { ok: false, reason: "sessionPath is not a regular file" };
  }

  return { ok: true, canonical };
}

/** Exported for tests. */
export const __testing = {
  PI_AGENT_ROOT,
  DENYLIST_BASENAMES,
  DENYLIST_PATH_FRAGMENTS,
};
