import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  outDir: "dist",
  // Declaration files are skipped here because the schemas use deeply
  // inferred zod types that don't survive --isolatedDeclarations. Internal
  // consumers (apps/desktop, future apps/mobile) import via tsconfig paths
  // pointing at src/, the same way they do for @picode/shared at dev time.
  dts: false,
  clean: true,
  sourcemap: true,
});
