import { defineConfig } from "tsdown";

const shared = {
  format: "cjs" as const,
  outDir: "dist-electron",
  sourcemap: true,
};

export default defineConfig([
  {
    ...shared,
    entry: ["src/main.ts"],
    clean: true,
    external: ["electron"],
    noExternal: [/@picode\//],
  },
  {
    ...shared,
    entry: ["src/preload.ts"],
    external: ["electron"],
    noExternal: [/@picode\//],
  },
  {
    ...shared,
    entry: ["src/preload-preview.ts"],
    external: ["electron"],
    noExternal: [/@picode\//],
  },
  {
    ...shared,
    entry: ["src/utility.ts"],
    external: [
      "electron",
      "@mariozechner/pi-coding-agent",
      "@mariozechner/pi-agent-core",
      "@mariozechner/pi-ai",
    ],
    noExternal: [/@picode\//],
  },
]);
