# Required Checks

Use pnpm from the repository root. Prefer targeted package checks first, then broader checks when the change spans packages.

## Baseline checks discovered from package scripts

- Install dependencies when needed: `pnpm install`
- Typecheck all workspace packages: `pnpm typecheck`
  - Equivalent root script: `pnpm -r typecheck`
- Build all workspace packages: `pnpm build:all`
  - Ordered build from root: `pnpm --filter @picode/shared build && pnpm --filter @picode/renderer build && pnpm --filter @picode/desktop build`
- Build using recursive workspace script: `pnpm build`
- Package current platform: `pnpm package` (heavier; use when packaging/Electron Builder behavior changes)

## Package-specific checks

- Desktop app (`apps/desktop`, `@picode/desktop`):
  - `pnpm --filter @picode/desktop typecheck`
  - `pnpm --filter @picode/desktop test`
  - `pnpm --filter @picode/desktop build`
- Renderer app (`apps/renderer`, `@picode/renderer`):
  - `pnpm --filter @picode/renderer typecheck`
  - `pnpm --filter @picode/renderer build`
- Shared package (`packages/shared`, `@picode/shared`):
  - `pnpm --filter @picode/shared typecheck`
  - `pnpm --filter @picode/shared build`
- Protocol package (`packages/protocol`, `@picode/protocol`):
  - `pnpm --filter @picode/protocol typecheck`
  - `pnpm --filter @picode/protocol test`
  - `pnpm --filter @picode/protocol build`

## Notes

- No lint or formatting check script was discovered in the inspected package manifests; do not claim lint passed unless a job adds or identifies one.
- For runtime changes, run the nearest tests plus `pnpm typecheck`; run `pnpm build:all` before marking broad Electron/renderer/shared changes complete.
- If a check cannot run in the hosted workspace, record the exact command attempted and the failure reason in the PR summary.
