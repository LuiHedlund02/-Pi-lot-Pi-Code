# Pi Code

The ultimate coding interface — an Electron desktop app powered by the [pi coding agent](https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent).

## Features

- 🤖 AI-powered coding assistant with streaming chat
- 📁 Multi-project workspace management
- ✏️ Rich tool visualization — diffs, terminal output, file previews
- 🔧 Model picker — switch between Claude, GPT, Gemini, and more
- 🎯 Session management — create, resume, and organize coding sessions
- ⌨️ Keyboard shortcuts — Cmd+Enter to send, Escape to abort
- 🌙 Beautiful dark theme
- 💰 Live cost and context tracking

## Quick Start

### Prerequisites
- Node.js 20+
- pnpm 9+

### Development

```bash
# Install dependencies
pnpm install

# Build shared package
pnpm --filter @picode/shared build

# Start development (Vite + Electron)
pnpm dev
```

### Build for Production

```bash
# Build all packages
pnpm build:all

# Package for current platform
pnpm package
```

## Architecture

Three-process Electron app:
- **Main Process** — Window management, IPC routing, native dialogs
- **Utility Process** — Pi coding agent SDK, session management (crash-isolated)
- **Renderer Process** — React SPA with Tailwind CSS

No database — uses Pi's JSONL session files + lightweight JSON config.

## Tech Stack

- Electron 34+ / React 19 / Vite / TypeScript
- Tailwind CSS + shadcn/ui patterns
- Zustand for state management
- Pi coding agent SDK for AI integration

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Cmd+Enter | Send message |
| Escape | Abort generation |
| Cmd+N | New session |
| Cmd+, | Open settings |

## License

MIT
