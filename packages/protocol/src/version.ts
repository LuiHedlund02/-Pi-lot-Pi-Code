/**
 * Wire protocol version. Bump on any breaking change to the envelope, the
 * RPC method surface, or the event shape. Both desktop and mobile send their
 * version in the WebSocket hello frame; mismatch produces a loud, explicit
 * error rather than a silent drift.
 */
export const PROTOCOL_VERSION = 1 as const;

/**
 * Lowest version this build can talk to. Once we ship multiple versions, this
 * is how we declare backwards compatibility ranges instead of forcing every
 * client to upgrade in lockstep.
 */
export const MIN_SUPPORTED_PROTOCOL_VERSION = 1 as const;
