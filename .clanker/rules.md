# Agent Rules

- Work on a dedicated `clanker/<job-id>-...` branch.
- Do not commit secrets, local credentials, build caches, packaged app artifacts, or generated dependency folders.
- Preserve user changes and avoid unrelated refactors.
- Record commands run, checks skipped, and residual risks in the pull request.
- Open draft pull requests until verification has passed.
- This is a pnpm workspace; use `pnpm` rather than npm or yarn, and do not hand-edit `pnpm-lock.yaml`.
- Keep changes scoped to the affected workspace package when possible; use root checks only when the change crosses package boundaries or affects shared build/configuration.
- Be careful around Electron main/utility/renderer boundaries: verify IPC/protocol changes against both caller and callee packages.
