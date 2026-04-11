import type { SessionMeta, SessionSnapshot } from "@picode/shared";

export function buildSnapshot(meta: SessionMeta): SessionSnapshot {
  return {
    meta: { ...meta },
    timeline: [],
    stats: {
      tokens: {
        input: 0,
        output: 0,
        total: 0,
      },
      cost: 0,
    },
    model: null,
    thinkingLevel: "medium",
  };
}
