# Repository Context

Pi Code is a private TypeScript pnpm monorepo for an Electron desktop application powered by the Pi coding agent SDK.

## Project shape

- Package manager: `pnpm` (workspace file: `pnpm-workspace.yaml`; lockfile: `pnpm-lock.yaml`).
- Runtime requirement from root `package.json`: Node.js `>=20`; README says pnpm 9+.
- Workspace packages are under `apps/*` and `packages/*`.
- Important directories:
  - `apps/desktop`: Electron main/desktop package (`@picode/desktop`), Electron Builder packaging, Node test runner tests under `src/**/*.test.ts`.
  - `apps/renderer`: React 19 + Vite renderer app (`@picode/renderer`) with Tailwind CSS.
  - `packages/shared`: shared TypeScript package (`@picode/shared`) built with `tsdown`.
  - `packages/protocol`: protocol/schema TypeScript package (`@picode/protocol`) using `zod`, with a Node test for `src/__tests__/envelope.test.ts`.

## Architecture notes from README

- Three-process Electron app:
  - Main process: window management, IPC routing, native dialogs.
  - Utility process: Pi coding agent SDK and session management, crash-isolated.
  - Renderer process: React SPA.
- No database is described; the app uses Pi JSONL session files plus lightweight JSON config.

## Uncertainty

- No repository-wide lint or format scripts were found in the inspected package manifests.
- Only package manifests and README-level architecture were inspected; verify details in source before making behavior changes.
