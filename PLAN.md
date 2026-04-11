# Pi Code — The Ultimate Coding Interface

> Electron desktop app wrapping the pi coding agent SDK into a T3 Code-style UI.

---

## UI Reference Strategy

We build from scratch but use T3 Code (MIT licensed, cloned at `t3code-ref/`) as a **pixel-perfect visual reference**. We copy their UI patterns, Tailwind classes, layout structures, and component organization — but NOT their Effect-TS server, event-sourcing engine, or orchestration layer.

**Files to reference directly while building:**

| Our Component | T3 Code Reference | What to Copy |
|---------------|-------------------|---------------|
| Sidebar + workspace switcher | `apps/web/src/components/Sidebar.tsx` | Layout, project list, session grouping UX |
| Chat view | `apps/web/src/components/ChatView.tsx` | Chat layout, scroll behavior, spacing |
| Message timeline | `apps/web/src/components/chat/MessagesTimeline.tsx` | Message rendering, virtualization pattern |
| Diff panel | `apps/web/src/components/DiffPanel.tsx`, `DiffPanelShell.tsx` | Diff display, file header, expand/collapse |
| Composer | `apps/web/src/components/ComposerPromptEditor.tsx` | Input area UX, attachment handling |
| Model picker | `apps/web/src/components/chat/ProviderModelPicker.tsx` | Dropdown layout, model grouping |
| Context meter | `apps/web/src/components/chat/ContextWindowMeter.tsx` | Progress bar, token display |
| Settings panels | `apps/web/src/components/settings/SettingsPanels.tsx` | Tab layout, form structure |
| Chat header | `apps/web/src/components/chat/ChatHeader.tsx` | Top bar layout, session title |
| Chat markdown | `apps/web/src/components/ChatMarkdown.tsx` | Markdown rendering, code block styling |
| Changed files tree | `apps/web/src/components/chat/ChangedFilesTree.tsx` | File diff summary tree |
| All `ui/*.tsx` | `apps/web/src/components/ui/` | shadcn primitives — copy directly |

---

## Architecture Overview

Pi Code is an **Electron-first** desktop app with a three-process model:

```
┌─────────────────────────────────────────────────────────────────────┐
│                       RENDERER PROCESS                              │
│  React SPA (Vite)  ·  Tailwind + shadcn/ui  ·  Zustand stores     │
│                                                                     │
│  ┌──────────────┐  ┌──────────────────┐  ┌──────────────────┐     │
│  │ Workspace     │  │ Chat Timeline    │  │ Settings Dialog  │     │
│  │ + Sessions    │  │ + Tool Cards     │  │ + API Keys       │     │
│  │ Sidebar       │  │                  │  │                  │     │
│  └──────┬───────┘  └──────┬───────────┘  └──────┬───────────┘     │
│         └─────────┬───────┴──────────────┬──────┘                   │
│                   │                      │                          │
│            window.piCode.invoke()   window.piCode.on()             │
├───────────────────┼──────────────────────┼──────────────────────────┤
│              contextBridge          ipcRenderer.on                   │
├═══════════════════╪══════════════════════╪══════════════════════════┤
│                   │                      │                          │
│             MAIN PROCESS (thin router ~200 lines)                   │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐    │
│  │  ipcMain.handle('pi:*') → forwards to utility process      │    │
│  │  utility.on('message')  → webContents.send() to renderer   │    │
│  │  BrowserWindow lifecycle · Native menus · Shell env sync    │    │
│  └──────────────┬─────────────────────┬───────────────────────┘    │
│            postMessage()          on('message')                     │
├═════════════════╪═════════════════════╪════════════════════════════┤
│                 │                     │                             │
│              UTILITY PROCESS (crash-isolated)                       │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────┐       │
│  │  AgentHost                                               │       │
│  │  ├── SessionRuntimeRegistry  (Map<path, SessionRuntime>) │       │
│  │  ├── EventNormalizer  (AgentSessionEvent → SessionEvent)  │       │
│  │  ├── SessionStore  (session list cache + fs watcher)      │       │
│  │  ├── SettingsBridge  (AuthStorage + SettingsManager)      │       │
│  │  └── ExtensionUIBridge  (forward UI requests to renderer) │       │
│  └──────────────┬──────────────────────────────────────────┘       │
│                 │                                                    │
│           Pi Coding Agent SDK                                       │
│           ├── AgentSession  (per-session runtime)                   │
│           ├── SessionManager  (JSONL persistence)                   │
│           ├── ModelRegistry  (model discovery + auth check)         │
│           ├── AuthStorage  (API keys in ~/.pi/agent/auth.json)      │
│           └── createCodingTools()  (read/write/edit/bash/find/grep) │
│                 │                                                    │
│           Filesystem + AI Provider APIs                              │
│           (Claude, GPT, Gemini, etc.)                               │
└─────────────────────────────────────────────────────────────────────┘
```

### Why This Architecture?

| Decision | Choice | Rationale |
|----------|--------|-----------|
| **Electron IPC, not HTTP/WS** | `contextBridge` + `ipcMain.handle` | Single-user desktop app — no network boundary exists. Eliminates Fastify, WebSocket, auth tokens, reconnect logic. ~30% less code than the original plan. |
| **Utility process isolation** | `utilityProcess.fork()` | Pi SDK runs arbitrary bash commands and LLM tool calls. If something crashes, only the utility process dies — main + renderer survive. Auto-restart with backoff. T3 Code uses the same pattern. |
| **No SQLite** | Pi JSONL + lightweight JSON files | Pi's `SessionManager.list()` already provides session listing. Workspace registry is a simple `~/.pi-code/workspaces.json` file. No database needed. |
| **No React Query** | Zustand only | No REST API to cache. All data flows through IPC. Zustand stores hold everything. |
| **No router** | Zustand state | Single-window desktop app. "Navigation" = which session is selected. No URLs, no routes. |
| **3 packages** | desktop + renderer + shared | Pi SDK already handles agent runtime, session persistence, model registry. No need for packages/agent-runtime, packages/db, packages/contracts separately. |

---

## Tech Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Desktop** | Electron 34+ | Mature, proven for dev tools (VS Code, T3 Code), cross-platform |
| **Frontend** | React 19 + Vite | Fast HMR, no SSR needed, proven with Electron |
| **Styling** | Tailwind CSS v4 + shadcn/ui + Radix | Dark theme out of box, accessible, keyboard-friendly |
| **State** | Zustand | Lightweight, no boilerplate, perfect for event-driven UI |
| **Agent** | @mariozechner/pi-coding-agent | Direct SDK integration — type-safe, in-process, full API access |
| **Diff rendering** | react-diff-viewer-continued | Unified diff view for file edits |
| **Syntax highlighting** | Shiki | Fast, accurate highlighting for code blocks and tool output |
| **Markdown** | react-markdown + remark-gfm | Render assistant prose with GFM support |
| **Icons** | Lucide React | Clean, consistent icon set |
| **Build (main)** | tsdown | Fast TS bundler for Electron main/preload/utility |
| **Build (renderer)** | Vite | HMR in dev, optimized bundle in prod |
| **Packaging** | electron-builder | DMG/NSIS/AppImage — same as T3 Code |
| **IDs** | nanoid | Lightweight ID generation |

---

## Monorepo Structure

```
pi-code/
├── package.json                     # Root workspace config + scripts
├── pnpm-workspace.yaml              # pnpm workspaces: apps/*, packages/*
├── tsconfig.base.json               # Shared TS config (strict, ESNext)
├── .gitignore
├── README.md
│
├── apps/
│   ├── desktop/                     # Electron main + preload + utility
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── tsdown.config.ts         # Bundles main.ts + preload.ts + utility.ts
│   │   ├── electron-builder.yml     # Packaging config
│   │   ├── resources/               # App icons
│   │   │   ├── icon.ico             # Windows
│   │   │   ├── icon.icns            # macOS
│   │   │   └── icon.png             # Linux
│   │   ├── scripts/
│   │   │   └── dev-electron.mjs     # Watch + relaunch Electron on main changes
│   │   └── src/
│   │       ├── main.ts              # Electron main process (~250 lines)
│   │       ├── preload.ts           # contextBridge → window.piCode
│   │       ├── utility.ts           # Utility process entry point
│   │       ├── shell-env.ts         # Shell environment sync (macOS/Linux/Win)
│   │       └── utility/
│   │           ├── agent-host.ts        # Request dispatcher + session lifecycle
│   │           ├── session-runtime.ts   # Wraps one AgentSession + event listener
│   │           ├── session-store.ts     # Session list via SessionManager.list()
│   │           ├── workspace-store.ts   # Workspace/project registry + persistence
│   │           ├── event-normalizer.ts  # AgentSessionEvent → SessionEvent
│   │           ├── snapshot-builder.ts  # JSONL → TimelineNode[] for cold loads
│   │           ├── settings-bridge.ts   # Pi AuthStorage/SettingsManager wrapper
│   │           └── extension-ui.ts      # Extension UI request forwarding
│   │
│   └── renderer/                    # React SPA (Vite)
│       ├── package.json
│       ├── vite.config.ts
│       ├── tailwind.config.ts
│       ├── index.html
│       ├── tsconfig.json
│       └── src/
│           ├── main.tsx             # React entry
│           ├── app.tsx              # App shell (layout + providers)
│           ├── api.ts               # Typed wrapper around window.piCode
│           │
│           ├── features/
│           │   ├── workspace/
│           │   │   ├── WorkspaceSwitcher.tsx      # Dropdown to switch projects
│           │   │   ├── WorkspaceList.tsx          # All workspaces in sidebar
│           │   │   ├── WorkspaceItem.tsx          # Single workspace row
│           │   │   ├── AddWorkspaceButton.tsx     # + Add Project (opens folder picker)
│           │   │   └── WorkspaceHeader.tsx        # Current project name + path
│           │   │
│           │   ├── chat/
│           │   │   ├── ChatView.tsx              # Main chat area
│           │   │   ├── MessageTimeline.tsx        # Scrollable message list
│           │   │   ├── UserMessage.tsx            # User message bubble
│           │   │   ├── AssistantMessage.tsx       # AI response with markdown
│           │   │   ├── ThinkingBlock.tsx          # Collapsible reasoning
│           │   │   ├── ToolCard.tsx               # Dispatcher → specific card
│           │   │   ├── StreamingCursor.tsx        # Blinking cursor animation
│           │   │   └── cards/
│           │   │       ├── EditCard.tsx           # Unified diff view
│           │   │       ├── WriteCard.tsx          # New file / full rewrite diff
│           │   │       ├── BashCard.tsx           # Terminal output + ANSI
│           │   │       ├── ReadCard.tsx           # Syntax-highlighted file
│           │   │       ├── FindGrepCard.tsx       # File list results
│           │   │       └── GenericCard.tsx        # Fallback JSON card
│           │   │
│           │   ├── composer/
│           │   │   ├── Composer.tsx               # Input area container
│           │   │   ├── PromptInput.tsx            # Auto-resizing textarea
│           │   │   ├── ModelPicker.tsx            # Model dropdown
│           │   │   ├── ThinkingPicker.tsx         # Thinking level selector
│           │   │   └── SendButton.tsx             # Send / Abort button
│           │   │
│           │   ├── sessions/
│           │   │   ├── SessionList.tsx            # Sessions for active workspace
│           │   │   ├── SessionItem.tsx            # Single session row
│           │   │   └── NewSessionButton.tsx       # + New Session
│           │   │
│           │   ├── settings/
│           │   │   ├── SettingsDialog.tsx         # Modal with sections
│           │   │   ├── ApiKeysSection.tsx         # Provider API key mgmt
│           │   │   ├── ModelsSection.tsx          # Default model selection
│           │   │   └── GeneralSection.tsx         # App preferences
│           │   │
│           │   ├── welcome/
│           │   │   └── WelcomeScreen.tsx          # First-run setup wizard
│           │   │
│           │   └── extension-ui/
│           │       └── ExtensionDialog.tsx        # select/confirm/input
│           │
│           ├── components/
│           │   ├── ui/                  # shadcn/ui primitives
│           │   │   ├── button.tsx
│           │   │   ├── dialog.tsx
│           │   │   ├── dropdown-menu.tsx
│           │   │   ├── input.tsx
│           │   │   ├── scroll-area.tsx
│           │   │   ├── select.tsx
│           │   │   ├── separator.tsx
│           │   │   ├── textarea.tsx
│           │   │   ├── toast.tsx
│           │   │   └── tooltip.tsx
│           │   ├── DiffViewer.tsx        # Unified diff component
│           │   ├── CodeBlock.tsx         # Shiki syntax highlighting
│           │   ├── TerminalOutput.tsx    # ANSI color rendering
│           │   ├── CostMeter.tsx         # Cumulative $ display
│           │   ├── ContextMeter.tsx      # Token usage progress bar
│           │   ├── TopBar.tsx            # App header bar
│           │   ├── Sidebar.tsx           # Left panel container
│           │   └── StatusBar.tsx         # Bottom status line
│           │
│           ├── stores/
│           │   ├── workspace-store.ts    # Workspace list + active workspace
│           │   ├── session-store.ts      # Sessions for active workspace + active session
│           │   ├── timeline-store.ts     # Messages/tools for active session
│           │   ├── settings-store.ts     # App settings + providers
│           │   └── ui-store.ts           # Sidebar open, settings open, etc.
│           │
│           ├── hooks/
│           │   ├── use-auto-scroll.ts    # Scroll follow + pause on scroll up
│           │   ├── use-keyboard-shortcuts.ts
│           │   └── use-ipc-events.ts     # Subscribe to main process pushes
│           │
│           └── lib/
│               ├── ansi.ts              # ANSI escape → React elements
│               ├── diff.ts              # Diff string parsing
│               └── format.ts            # Cost, tokens, dates formatting
│
└── packages/
    └── shared/                      # Types + utilities (no runtime deps)
        ├── package.json
        ├── tsconfig.json
        └── src/
            ├── index.ts
            ├── ipc-types.ts         # PiCodeBridge, SessionEvent, UtilityRequest
            ├── workspace-types.ts   # WorkspaceMeta
            ├── session-types.ts     # SessionMeta, SessionSnapshot, TimelineNode
            ├── settings-types.ts    # AppSettings, ProviderStatus
            ├── model-types.ts       # ModelInfo, ModelRef
            └── util.ts              # nanoid, date helpers, path normalize
```

**Estimated file count: ~55-65 files** (vs. 120+ in the original plan)

---

## IPC Protocol

### Renderer → Main (via `contextBridge`)

The preload script exposes `window.piCode` with a fully typed `PiCodeBridge`:

```typescript
// packages/shared/src/ipc-types.ts

export interface PiCodeBridge {
  // ─── Workspaces (Projects) ───
  listWorkspaces(): Promise<WorkspaceMeta[]>;
  addWorkspace(cwd: string, name?: string): Promise<WorkspaceMeta>;
  removeWorkspace(id: string): Promise<void>;
  renameWorkspace(id: string, name: string): Promise<void>;
  getWorkspace(id: string): Promise<WorkspaceMeta>;

  // ─── Sessions ───
  listSessions(workspaceId: string): Promise<SessionMeta[]>;
  createSession(opts: { workspaceId: string; model?: ModelRef; name?: string }): Promise<SessionMeta>;
  openSession(sessionPath: string): Promise<SessionSnapshot>;
  deleteSession(sessionPath: string): Promise<void>;
  renameSession(sessionPath: string, name: string): Promise<void>;

  // ─── Agent Interaction ───
  prompt(sessionPath: string, text: string, images?: SerializedImage[]): Promise<void>;
  abort(sessionPath: string): Promise<void>;
  steer(sessionPath: string, text: string): Promise<void>;
  followUp(sessionPath: string, text: string): Promise<void>;
  compact(sessionPath: string): Promise<void>;

  // ─── Models ───
  setModel(sessionPath: string, provider: string, modelId: string): Promise<void>;
  setThinkingLevel(sessionPath: string, level: string): Promise<void>;
  getAvailableModels(): Promise<ModelInfo[]>;
  getConfiguredProviders(): Promise<ProviderStatus[]>;

  // ─── Settings / Auth ───
  setApiKey(provider: string, apiKey: string): Promise<void>;
  removeApiKey(provider: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;

  // ─── Desktop Native ───
  pickFolder(): Promise<string | null>;
  openExternal(url: string): Promise<boolean>;
  getAppVersion(): string;

  // ─── Extension UI ───
  respondToExtensionUI(requestId: string, response: unknown): Promise<void>;

  // ─── Event Subscriptions (returns unsubscribe) ───
  onSessionEvent(callback: (event: SessionEvent) => void): () => void;
  onSessionListChanged(callback: (workspaceId: string, sessions: SessionMeta[]) => void): () => void;
  onWorkspaceListChanged(callback: (workspaces: WorkspaceMeta[]) => void): () => void;
  onExtensionUIRequest(callback: (request: ExtensionUIRequest) => void): () => void;
  onUtilityStatus(callback: (status: 'ready' | 'crashed' | 'restarting') => void): () => void;
}
```

### Main ↔ Utility (via `postMessage`)

```typescript
// Request (main → utility)
type UtilityRequest = {
  id: string;        // Correlation ID for response matching
  method: string;    // Same names as PiCodeBridge methods
  params: unknown[];
};

// Response (utility → main)
type UtilityResponse =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string };

// Push event (utility → main → renderer)
type UtilityPush =
  | { type: 'event'; event: SessionEvent }
  | { type: 'session_list_changed'; sessions: SessionMeta[] }
  | { type: 'extension_ui_request'; request: ExtensionUIRequest };
```

### Session Events (Utility → Main → Renderer)

```typescript
export type SessionEvent =
  // Status
  | { type: 'status'; sessionPath: string; status: 'idle' | 'running' | 'error'; error?: string }
  // Streaming messages
  | { type: 'message_start'; sessionPath: string; messageId: string; role: 'assistant' }
  | { type: 'message_delta'; sessionPath: string; messageId: string; textDelta: string; thinkingDelta?: string }
  | { type: 'message_end'; sessionPath: string; messageId: string; message: TimelineMessage }
  // Tool execution
  | { type: 'tool_start'; sessionPath: string; toolCallId: string; toolName: string; args: unknown }
  | { type: 'tool_update'; sessionPath: string; toolCallId: string; partialResult: unknown }
  | { type: 'tool_end'; sessionPath: string; toolCallId: string; toolName: string; result: unknown; isError: boolean; details?: ToolDetails }
  // Session state
  | { type: 'cost_update'; sessionPath: string; stats: SessionStats }
  | { type: 'queue_update'; sessionPath: string; steering: string[]; followUp: string[] }
  | { type: 'compaction_start'; sessionPath: string; reason: string }
  | { type: 'compaction_end'; sessionPath: string; aborted: boolean }
  | { type: 'error'; sessionPath: string; error: string };

export type ToolDetails = {
  diff?: string;              // Unified diff for edit/write
  firstChangedLine?: number;  // For editor navigation
  truncation?: { originalSize: number; truncatedSize: number };
  fullOutputPath?: string;    // For bash truncated output
};
```

---

## Domain Types

```typescript
// packages/shared/src/session-types.ts

export interface WorkspaceMeta {
  id: string;             // Unique workspace ID (nanoid)
  cwd: string;            // Absolute path to project directory
  name: string;           // Display name (defaults to folder name)
  sessionCount: number;   // Number of sessions in this workspace
  lastOpened: string;     // ISO date — for sorting recents
  created: string;        // ISO date
}

export interface SessionMeta {
  path: string;           // JSONL file path (unique ID)
  id: string;             // Pi session ID
  workspaceId: string;    // Parent workspace
  cwd: string;            // Working directory
  name?: string;          // Display name
  created: string;        // ISO date
  modified: string;       // ISO date
  messageCount: number;
  firstMessage: string;   // Preview text
}

export interface SessionSnapshot {
  meta: SessionMeta;
  timeline: TimelineNode[];
  stats: SessionStats;
  model: ModelRef | null;
  thinkingLevel: string;
}

export type TimelineNode =
  | { type: 'user'; id: string; text: string; images?: string[]; timestamp?: string }
  | { type: 'assistant'; id: string; text: string; thinking?: string; timestamp?: string }
  | { type: 'tool_call'; id: string; toolCallId: string; toolName: string; args: unknown }
  | { type: 'tool_result'; id: string; toolCallId: string; toolName: string; result: unknown; isError: boolean; details?: ToolDetails }
  | { type: 'system'; id: string; text: string; timestamp?: string };

export interface SessionStats {
  tokens: { input: number; output: number; total: number };
  cost: number;
  contextUsage?: { used: number; total: number };
}

// packages/shared/src/model-types.ts

export interface ModelRef {
  provider: string;
  modelId: string;
}

export interface ModelInfo {
  provider: string;
  modelId: string;
  name: string;
  reasoning: boolean;
  contextWindow: number;
  cost: { input: number; output: number };
  available: boolean;    // Has API key configured
}

export interface ProviderStatus {
  provider: string;
  configured: boolean;
  modelCount: number;
}

// packages/shared/src/settings-types.ts

export interface AppSettings {
  defaultModel?: ModelRef;
  defaultThinkingLevel?: string;
  lastWorkspaceId?: string;     // Restore active project on launch
  lastSessionPath?: string;     // Restore active session on launch
  autoCompaction?: boolean;
  sidebarWidth?: number;
}

export interface ExtensionUIRequest {
  requestId: string;
  sessionPath: string;
  type: 'select' | 'confirm' | 'input';
  config: unknown;
}

export interface SerializedImage {
  data: string;      // base64
  mimeType: string;
}
```

---

## Process Lifecycle

### Startup Sequence

```
1. Electron app.whenReady()
2. syncShellEnvironment()          ← macOS: login -f trick, Linux: $SHELL -li
3. Load app config from ~/.pi-code/config.json (if exists)
4. spawnUtility()                  ← utilityProcess.fork('utility.js')
5. Wait for utility 'ready' message
6. createBrowserWindow()           ← loads Vite dev URL or file:// SPA
7. Renderer sends piCode.getSettings() → loads initial state
8. Renderer sends piCode.listWorkspaces() → populates project list
9. Renderer sends piCode.listSessions(activeWorkspaceId) → populates session list
10. If no API keys configured → show WelcomeScreen
11. If no workspaces → prompt "Add your first project"
12. Otherwise → restore last workspace + session from settings
```

### Utility Process Crash Recovery

```
1. utility.on('exit', code)
2. if restartAttempts < 3:
     wait backoff(attempts)       ← 1s, 2s, 4s
     spawnUtility()
     webContents.send('pi:utility-status', 'restarting')
3. else:
     webContents.send('pi:utility-status', 'crashed')
     show native dialog: "Agent process failed. Restart app?"
4. On successful restart:
     webContents.send('pi:utility-status', 'ready')
     renderer re-opens active session (cold load from JSONL)
     no data loss — JSONL files are intact on disk
```

### Graceful Shutdown

```
1. app.on('before-quit')
2. Abort all running agent sessions (with 5s timeout)
3. Flush pending JSONL writes in SessionManager
4. Kill utility process
5. app.quit()
```

### Session State Machine

```
    ┌──────────────────────────────────────┐
    │                                      │
    ▼                                      │
  COLD ──load──→ LOADING ──ready──→ IDLE   │
                    │                │  │   │
                    │  error         │  │   │
                    ▼                │  │   │
                  ERROR ◄───────────┘  │   │
                    │                   │   │
                    │  retry            │   │
                    ▼                   │   │
                  IDLE ──prompt──→ RUNNING  │
                                   │  │    │
                                   │  │    │
                           abort/  │  │ done
                           error   │  │    │
                                   ▼  │    │
                                 IDLE ─┘   │
                                   │       │
                                   └───────┘
                                    evict (idle timeout)
```

---

## UI Layout

```
┌──────────────────────────────────────────────────────────────────┐
│  TopBar  [⚡ Pi Code]  [workspace: ~/project]  [$0.42]  [⚙ ]   │
├────────────────┬─────────────────────────────────────────────────┤
│                │                                                  │
│  Sidebar       │  Main Chat Area                                  │
│  240px         │                                                  │
│                │  ┌──────────────────────────────────────────┐   │
│  ┌──────────┐  │  │ MessageTimeline (scrollable)             │   │
│  │ Projects │  │  │                                          │   │
│  │ ▾        │  │  │  ┌─ UserMessage ─────────────────────┐   │   │
│  │📂my-app  │  │  │  │ "Fix the login bug in auth.ts"   │   │   │
│  │ 📂saas   │  │  │  └───────────────────────────────────┘   │   │
│  │ 📂api    │  │  │                                          │   │
│  │[+ Add]   │  │  │  ┌─ AssistantMessage ────────────────┐   │   │
│  ├──────────┤  │  │  │ I'll look at the auth module...   │   │   │
│  │ Sessions │  │  │  └───────────────────────────────────┘   │   │
│  │ (my-app) │  │  │                                          │   │
│  │          │  │  │  ┌─ ToolCard: read ─────────────────┐   │   │
│  │ 🟢 Fix   │  │  │  │ 📄 src/auth.ts                   │   │   │
│  │   login  │  │  │  │ ▸ [collapsed file content]        │   │   │
│  │ ⚪ Setup │  │  │  └───────────────────────────────────┘   │   │
│  │   tests  │  │  │                                          │   │
│  │ [+ New]  │  │  │  ┌─ ToolCard: edit ─────────────────┐   │   │
│  ├──────────┤  │  │  │ ✏️ src/auth.ts                    │   │   │
│  │ Context  │  │  │  │  - const token = null;            │   │   │
│  │ ████░░░░ │  │  │  │  + const token = getJWT();        │   │   │
│  │ 45k/200k │  │  │  └───────────────────────────────────┘   │   │
│  ├──────────┤  │  │                                          │   │
│  │ Cost     │  │  │  ┌─ ToolCard: bash ──────────────────┐   │   │
│  │ $0.42    │  │  │  │ $ npm test                         │   │   │
│  └──────────┘  │  │  │ ✓ 42 tests passed                 │   │   │
│                │  │  └───────────────────────────────────┘   │   │
│                │  │                                          │   │
│                │  │                                          │   │
│                │  └──────────────────────────────────────────┘   │
│                │                                                  │
│                │  ┌──────────────────────────────────────────┐   │
│                │  │ Composer                                  │   │
│                │  │ [Claude 4 Sonnet ▾] [Thinking: med ▾]    │   │
│                │  │ ┌──────────────────────────────────────┐ │   │
│                │  │ │ Type your message...          ⌘⏎     │ │   │
│                │  │ └──────────────────────────────────────┘ │   │
│                │  │                              [Send ▶]    │   │
│                │  └──────────────────────────────────────────┘   │
├────────────────┴─────────────────────────────────────────────────┤
│  StatusBar  [● Connected]  [Claude 4 Sonnet]  [session: 3/42 msgs] │
└──────────────────────────────────────────────────────────────────┘
```

### Sidebar Behavior (T3 Code-style)

The sidebar has two sections stacked vertically, matching T3 Code's project management:

**Projects section (top):**
- Lists all registered workspaces/projects as folder icons
- Click a project → switches active workspace, loads its sessions below
- "+ Add" button → native folder picker → registers new workspace
- Right-click → rename, remove from list, open in file manager
- Active project is highlighted
- Projects persist across app restarts (saved to `~/.pi-code/workspaces.json`)

**Sessions section (middle):**
- Shows sessions for the currently selected project only
- Sorted by last modified (most recent first)
- Each row: status indicator (🟢/🔵/🔴) + name/preview + time ago
- Click → opens session in main chat area
- "+ New" button → creates session in current workspace
- Right-click → rename, delete

**Meters section (bottom, always visible):**
- Context window meter (progress bar + numbers)
- Session cost display

### Tool Card Rendering

| Tool | Card UI |
|------|---------|
| **read** | File path header + collapsible syntax-highlighted content |
| **edit** | File path + unified diff (red/green) with line numbers |
| **write** | File path + "New File" badge + full content diff |
| **bash** | `$ command` header + ANSI-colored output + exit code badge |
| **find/grep/ls** | Compact file path list |
| **subagent** | Delegated task summary (collapsed by default) |
| **custom** | Tool name header + JSON result |

---

## Key Data Flows

### Send Message

```
User types → Cmd+Enter
  → Composer calls api.prompt(sessionPath, text)
  → preload: ipcRenderer.invoke('pi:prompt', ...)
  → main: forwards to utility via postMessage
  → utility: runtime.session.prompt(text)
  → Pi SDK streams AgentSessionEvents:
      agent_start → message_start → message_update (×N) → message_end
      → tool_execution_start → tool_execution_end
      → message_start → ... → agent_end
  → EventNormalizer converts each to SessionEvent
  → utility: parentPort.postMessage({ type: 'event', event })
  → main: webContents.send('pi:session-event', event)
  → renderer: useIPCEvents hook → timelineStore.append(event)
  → React re-renders incrementally
```

### Resume Session (Cold Load)

```
User clicks session in sidebar
  → api.openSession(sessionPath)
  → utility: SessionManager.open(sessionPath)
  → utility: createAgentSession({ sessionManager, ... })
  → utility: SnapshotBuilder walks sessionManager.getBranch()
       converts messages → TimelineNode[]
  → utility: session.getSessionStats() → stats
  → returns SessionSnapshot { meta, timeline, stats, model }
  → renderer: timelineStore.loadSnapshot(snapshot)
  → UI renders full conversation
  → utility: subscribes to future events for this session
```

---

## Build & Dev Workflow

### Dev Mode (`pnpm dev`)

```
pnpm dev
  ├── apps/renderer: vite --port 5173        (HMR for React changes ~100ms)
  ├── apps/desktop:  tsdown --watch           (rebuilds main/preload/utility ~500ms)
  └── apps/desktop:  dev-electron.mjs         (watches dist-electron/, relaunches Electron)
```

- **Renderer changes** → Vite HMR → instant, no Electron restart
- **Main/preload changes** → tsdown rebuilds → Electron relaunches (~2s total)
- **Utility changes** → tsdown rebuilds → Electron relaunches (~2s total)
- **Shared types changes** → both Vite and tsdown pick them up

### Production Build

```
pnpm build
  1. packages/shared → tsc (type-check only, no emit — consumed via TS paths)
  2. apps/renderer → vite build → apps/renderer/dist/
  3. apps/desktop → tsdown → apps/desktop/dist-electron/
  4. apps/desktop → electron-builder → apps/desktop/release/
       → Pi Code.dmg (macOS)
       → Pi Code Setup.exe (Windows)
       → Pi Code.AppImage (Linux)
```

### electron-builder Config

```yaml
# apps/desktop/electron-builder.yml
appId: com.picode.app
productName: Pi Code
directories:
  output: release
  buildResources: resources
files:
  - dist-electron/**/*
extraResources:
  - from: ../renderer/dist
    to: renderer
    filter: ["**/*"]
mac:
  target: [dmg, zip]
  category: public.app-category.developer-tools
  icon: resources/icon.icns
win:
  target: [nsis]
  icon: resources/icon.ico
linux:
  target: [AppImage, deb]
  category: Development
  icon: resources/icon.png
nsis:
  oneClick: true
  perMachine: false
```

### tsdown Config

```typescript
// apps/desktop/tsdown.config.ts
import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: ["src/main.ts"],
    format: "cjs",
    outDir: "dist-electron",
    clean: true,
    sourcemap: true,
  },
  {
    entry: ["src/preload.ts"],
    format: "cjs",
    outDir: "dist-electron",
    sourcemap: true,
  },
  {
    entry: ["src/utility.ts"],
    format: "cjs",
    outDir: "dist-electron",
    sourcemap: true,
    external: [
      "@mariozechner/pi-coding-agent",
      "@mariozechner/pi-agent-core",
      "@mariozechner/pi-ai",
    ],
  },
]);
```

---

## Cross-Platform

| Concern | macOS | Linux | Windows |
|---------|-------|-------|---------|
| **Shell env sync** | `login -f $USER -c env` | `$SHELL -li -c env` | Inherited (no action needed) |
| **Pi agent dir** | `~/.pi/agent/` | `~/.pi/agent/` | `%USERPROFILE%\.pi\agent\` |
| **App config** | `~/Library/Application Support/pi-code/` | `~/.config/pi-code/` | `%APPDATA%\pi-code\` |
| **File paths** | `/` separator | `/` separator | `\` separator → normalize |
| **Packaging** | DMG + ZIP | AppImage + DEB | NSIS installer |
| **Native modules** | `@electron/rebuild` | `@electron/rebuild` | `@electron/rebuild` |

---

## Workspace Persistence

Workspaces are stored in a simple JSON file — no database:

```
~/.pi-code/                          (or platform-specific app config dir)
├── workspaces.json                  # Workspace registry
├── settings.json                    # App settings (default model, last workspace, etc.)
└── uploads/                         # Uploaded images (organized by session)
```

```jsonc
// ~/.pi-code/workspaces.json
{
  "workspaces": [
    {
      "id": "ws_abc123",
      "cwd": "/Users/me/projects/my-app",
      "name": "my-app",
      "created": "2026-04-01T10:00:00Z",
      "lastOpened": "2026-04-05T14:30:00Z"
    },
    {
      "id": "ws_def456",
      "cwd": "/Users/me/projects/saas",
      "name": "saas",
      "created": "2026-04-02T09:00:00Z",
      "lastOpened": "2026-04-05T12:00:00Z"
    }
  ]
}
```

**How sessions map to workspaces:**
- Each workspace has a `cwd` (project directory)
- Pi's `SessionManager.list(cwd)` returns all sessions for that directory
- Sessions are stored in `{cwd}/.pi/sessions/` as JSONL files (managed by Pi SDK)
- The workspace registry just tracks which folders the user has added — it doesn't own session data

**Workspace lifecycle:**
- "Add Project" → native folder picker → write to `workspaces.json`
- "Remove" → delete from `workspaces.json` (does NOT delete session JSONL files)
- "Rename" → update display name in `workspaces.json`
- On startup → read `workspaces.json` → restore last active workspace from `settings.json`

---

## Security

| Concern | Mitigation |
|---------|------------|
| **API keys** | Write-only in UI — `setApiKey()` stores via Pi AuthStorage, never returned to renderer |
| **File access** | Agent works within session `cwd` — Pi SDK's tool system handles path resolution |
| **contextIsolation** | Enabled — renderer has no direct Node.js access |
| **nodeIntegration** | Disabled — only `contextBridge` methods exposed |
| **Dangerous bash** | Pi's built-in tool system handles execution; future: optional approval prompts |
| **IPC validation** | Main process validates method names before forwarding to utility |

---

## V1 Scope

### Included in V1

- ✅ Electron desktop app (macOS, Windows, Linux)
- ✅ Streaming chat with AI responses
- ✅ Tool cards: read, edit, write, bash, find/grep, generic
- ✅ Unified diff viewer for edit/write operations
- ✅ ANSI-colored terminal output for bash
- ✅ Syntax-highlighted code blocks
- ✅ Thinking/reasoning blocks (collapsible)
- ✅ **Workspace/project management** (add, switch, rename, remove projects)
- ✅ Session list per workspace (create, switch, rename, delete)
- ✅ Session resume from JSONL (cold load)
- ✅ Model picker (switch models mid-session)
- ✅ Thinking level picker
- ✅ API key management (add/remove per provider)
- ✅ Cost & context meters
- ✅ First-run welcome wizard
- ✅ Dark theme
- ✅ Keyboard shortcuts (Cmd+Enter, Escape, Cmd+N, Cmd+,)
- ✅ Auto-scroll with pause on scroll-up
- ✅ Abort / cancel generation
- ✅ Steer & follow-up queue
- ✅ Extension UI bridge (select/confirm/input)
- ✅ Image paste in composer
- ✅ Utility process crash recovery
- ✅ Error handling with user-friendly messages

### Deferred to V2

- ❌ File explorer panel
- ❌ Right drawer / diff inspector
- ❌ Command palette (Cmd+K)
- ❌ Subagent nested timeline rendering
- ❌ Auto-update (electron-updater)
- ❌ Session search/filter
- ❌ `npx pi-code` browser mode
- ❌ Resizable panels

---

## Implementation Phases

### Phase 1: Foundation (Weeks 1-2)

**Goal:** Electron app launches, you can send a message and see streaming response.

```
Week 1:
  ├── Day 1-2: Scaffold monorepo
  │   ├── Root package.json, pnpm-workspace.yaml, tsconfig.base.json
  │   ├── packages/shared with IPC types + domain types (incl. WorkspaceMeta)
  │   ├── apps/renderer: Vite + React + Tailwind + shadcn/ui skeleton
  │   ├── apps/desktop: Electron main + preload + utility stubs
  │   └── Dev workflow: pnpm dev launches everything
  │
  ├── Day 3-4: Utility process + Pi SDK integration
  │   ├── utility.ts entry point with message handling
  │   ├── agent-host.ts: createAgentSession() wrapper
  │   ├── session-runtime.ts: wraps AgentSession + event listener
  │   ├── event-normalizer.ts: AgentSessionEvent → SessionEvent
  │   ├── workspace-store.ts: read/write ~/.pi-code/workspaces.json
  │   └── Test: utility can create session + prompt + stream events
  │
  └── Day 5: IPC wiring
      ├── main.ts: spawn utility, route IPC, create window
      ├── preload.ts: contextBridge with PiCodeBridge (incl. workspace methods)
      ├── shell-env.ts: environment sync
      └── Test: renderer can invoke prompt and receive events

Week 2:
  ├── Day 1-2: Workspace + session sidebar (ref: T3 Code Sidebar.tsx)
  │   ├── app.tsx shell with sidebar + main area layout
  │   ├── workspace-store.ts (Zustand) — workspace list + active workspace
  │   ├── WorkspaceSwitcher.tsx + WorkspaceList.tsx + AddWorkspaceButton.tsx
  │   ├── session-store.ts — sessions for active workspace + active session
  │   ├── SessionList.tsx + SessionItem.tsx + NewSessionButton.tsx
  │   └── Add workspace → native folder picker → list sessions
  │
  ├── Day 3-4: Basic chat UI
  │   ├── timeline-store.ts (Zustand)
  │   ├── use-ipc-events.ts hook
  │   ├── ChatView.tsx + MessageTimeline.tsx
  │   ├── UserMessage.tsx + AssistantMessage.tsx (plain text)
  │   └── Composer.tsx + PromptInput.tsx + SendButton.tsx
  │
  └── Day 5: Dark theme + polish
      ├── Tailwind dark mode setup + CSS variables
      ├── TopBar.tsx + StatusBar.tsx
      ├── Tool calls rendered as basic JSON cards
      └── Abort button working
```

**Deliverable:** Electron app with dark UI. Add project folders. Switch between projects. Create sessions per project. Send messages. See streaming AI text. Tool calls show as raw cards. Switch between sessions.

---

### Phase 2: Rich UI + Session Resume (Weeks 3-4)

**Goal:** Beautiful tool visualization, session persistence, production-quality chat.

```
Week 3:
  ├── Day 1-2: Tool cards
  │   ├── ToolCard.tsx dispatcher
  │   ├── EditCard.tsx with DiffViewer.tsx (react-diff-viewer-continued)
  │   ├── WriteCard.tsx with new-file diff
  │   ├── BashCard.tsx with TerminalOutput.tsx (ANSI rendering)
  │   └── ReadCard.tsx with CodeBlock.tsx (Shiki highlighting)
  │
  ├── Day 3: More tool cards + markdown
  │   ├── FindGrepCard.tsx
  │   ├── GenericCard.tsx
  │   ├── AssistantMessage.tsx → react-markdown + remark-gfm
  │   └── CodeBlock.tsx integration in markdown
  │
  └── Day 4-5: Thinking + streaming polish
      ├── ThinkingBlock.tsx (collapsible, dimmed)
      ├── StreamingCursor.tsx (blinking cursor)
      ├── Auto-scroll with pause on scroll-up
      └── Collapsible tool cards (expand/collapse toggle)

Week 4:
  ├── Day 1-2: Session resume
  │   ├── snapshot-builder.ts: walk SessionManager.getBranch() → TimelineNode[]
  │   ├── openSession(): cold load from JSONL → full snapshot
  │   ├── Session switching preserves scroll position
  │   └── Session list shows message count + preview
  │
  ├── Day 3: Session management
  │   ├── Rename session (inline edit)
  │   ├── Delete session (with confirmation)
  │   ├── Session status indicators (🟢 idle, 🔵 running, 🔴 error)
  │   └── Runtime eviction (10 min idle timeout)
  │
  └── Day 4-5: Queue + compaction
      ├── Steer: inject instruction while agent is running
      ├── Follow-up: queue next message
      ├── Compact: trigger context compaction
      └── Queue status display in UI
```

**Deliverable:** Full T3 Code-quality chat. Diffs, terminal output, syntax highlighting, thinking blocks. Sessions persist and resume. Steer/follow-up/compact working.

---

### Phase 3: Settings, Models & Polish (Weeks 5-6)

**Goal:** Fully self-contained — new user can install, configure, and start coding.

```
Week 5:
  ├── Day 1-2: Settings + API keys
  │   ├── settings-bridge.ts: Pi AuthStorage/SettingsManager integration
  │   ├── SettingsDialog.tsx with tabs
  │   ├── ApiKeysSection.tsx: add/remove per provider (write-only)
  │   ├── GeneralSection.tsx: default model, thinking level, auto-compact
  │   └── settings-store.ts: load on startup, sync on change
  │
  ├── Day 3: Model management
  │   ├── ModelPicker.tsx: dropdown in composer with available models
  │   ├── ThinkingPicker.tsx: thinking level selector
  │   ├── ModelsSection.tsx in settings: browse all models
  │   └── setModel/setThinkingLevel wiring through IPC
  │
  └── Day 4-5: Meters + first-run
      ├── CostMeter.tsx: cumulative session cost
      ├── ContextMeter.tsx: token usage bar (used/total)
      ├── WelcomeScreen.tsx: detect no API keys → guide setup
      └── Workspace folder picker (native dialog)

Week 6:
  ├── Day 1-2: Keyboard shortcuts + errors
  │   ├── use-keyboard-shortcuts.ts hook
  │   ├── Cmd+Enter (send), Escape (abort), Cmd+N (new session), Cmd+, (settings)
  │   ├── Toast notifications for errors
  │   └── "Agent crashed" banner with restart button
  │
  ├── Day 3: Extension UI + images
  │   ├── ExtensionDialog.tsx: select/confirm/input dialogs
  │   ├── extension-ui.ts: forward requests through IPC
  │   ├── Image paste in composer (Cmd+V → base64)
  │   └── SerializedImage forwarding through IPC
  │
  └── Day 4-5: Crash recovery + polish
      ├── Utility process crash detection + auto-restart
      ├── Error boundaries in React components
      ├── Loading states + empty states
      └── UI polish pass (spacing, transitions, hover states)
```

**Deliverable:** Complete self-contained app. Install → add API key → start coding. Models, costs, keyboard shortcuts, error handling all working.

---

### Phase 4: Ship (Week 7)

**Goal:** Packaged desktop app ready for distribution.

```
  ├── Day 1-2: Packaging
  │   ├── electron-builder.yml config finalized
  │   ├── App icons for all platforms
  │   ├── Production SPA loading (file:// protocol or custom protocol)
  │   ├── Build + test on macOS
  │   └── Build + test on Windows
  │
  ├── Day 3: Performance
  │   ├── Virtualized timeline for long sessions (react-virtuoso)
  │   ├── Large diff handling (collapse if >500 lines)
  │   ├── Memory profiling with multiple sessions
  │   └── Startup time optimization
  │
  └── Day 4-5: Ship
      ├── Linux build + test
      ├── README with screenshots
      ├── Installation instructions per platform
      └── GitHub release with binaries
```

**Deliverable:** v1.0 — downloadable desktop app for macOS, Windows, and Linux.

---

## Risks

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| Pi SDK crashes in utility process | Session recovery needed | Medium | JSONL is source of truth; auto-restart utility; re-open session |
| Pi SDK incompatible with `utilityProcess` context | Blocks Phase 1 | Low-Medium | Test Day 1; fallback to `child_process.fork()` |
| JSONL session list slow at 500+ sessions | Laggy sidebar | Low | Cache in memory; debounced fs watcher invalidation |
| Native module rebuild issues | Blocks packaging | Medium | `@electron/rebuild` in postinstall; test early |
| Shell env sync fails on some macOS configs | Bash tool can't find binaries | Low | Copy T3 Code's proven implementation; fallback to raw env |
| Large diffs crash renderer | UI freeze | Low | Truncate diffs >500 lines; virtual scrolling |

---

## Dependencies

```jsonc
// apps/desktop/package.json
{
  "dependencies": {
    "@mariozechner/pi-coding-agent": "latest",
    "nanoid": "^5"
  },
  "devDependencies": {
    "electron": "^34",
    "electron-builder": "^25",
    "@electron/rebuild": "^3",
    "tsdown": "^0.4",
    "typescript": "^5.7"
  }
}

// apps/renderer/package.json
{
  "dependencies": {
    "react": "^19",
    "react-dom": "^19",
    "zustand": "^5",
    "react-markdown": "^9",
    "remark-gfm": "^4",
    "react-diff-viewer-continued": "^4",
    "shiki": "^3",
    "lucide-react": "^0.470",
    "@radix-ui/react-dialog": "^1",
    "@radix-ui/react-dropdown-menu": "^2",
    "@radix-ui/react-select": "^2",
    "@radix-ui/react-tooltip": "^1",
    "@radix-ui/react-scroll-area": "^1",
    "class-variance-authority": "^0.7",
    "clsx": "^2",
    "tailwind-merge": "^2"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4",
    "vite": "^6",
    "tailwindcss": "^4",
    "typescript": "^5.7",
    "@types/react": "^19",
    "@types/react-dom": "^19"
  }
}
```

---

## Subagent Context-Sharing Strategy

When implementing, use this workflow to avoid redundant scouting:

1. **Scout phase:** Run scouts to gather context about Pi SDK, T3 Code reference, and existing code
2. **Write context files:** Distill scout findings into reference documents under `context/`:
   - `context/pi-sdk-api.md` — Pi SDK API surface, key types, usage patterns
   - `context/t3code-ui-reference.md` — T3 Code component patterns to copy
   - `context/architecture-decisions.md` — Summary of this plan's key decisions
3. **Downstream agents read context files** instead of re-reading 50+ source files
4. **Critical specifics go inline** in the task prompt (API signatures, type definitions)

This ensures architects, workers, and reviewers start with pre-digested knowledge instead of re-discovering the same things.

---

## Summary

| Metric | Value |
|--------|-------|
| **Packages** | 3 (desktop, renderer, shared) |
| **Estimated files** | ~55-65 |
| **Timeline** | 7 weeks (4 phases) |
| **Database** | None (Pi JSONL only) |
| **Network layer** | None (Electron IPC only) |
| **Process model** | Main (thin) + Utility (agent) + Renderer (React) |
| **State management** | Zustand (no React Query, no router) |
| **Persistence** | Pi JSONL + `~/.pi-code/workspaces.json` |
| **Workspace management** | First-class — add/switch/rename projects in sidebar |
