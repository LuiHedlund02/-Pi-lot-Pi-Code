# Pi Code Cowork — Full Build Handoff

## 0. What this project is

Build a **new project folder** by **copying the current Pi Code monorepo** and then extending that copy with a new top-level mode called **Cowork**.

Cowork is a **local-first autonomous agent factory** inside Pi Code:

- User enters **Cowork**
- User chats with a **Builder agent**
- Builder interviews the user and incrementally builds an **Agent Draft**
- Draft becomes a **compiled manifest**
- User can **dry-run**, **save draft**, or **deploy**
- Deployed worker agents can run:
  - manually
  - on app startup
  - on cron schedules
- v1 runs **only while the app is open/alive**
- future remote deployment to Raspberry Pi / VPS should be **possible later**, but is **not in v1**

This must be built in a **new separate project folder** so it does not interfere with the existing working thread/repo.

---

## 1. Base project to copy

Copy the current project as the baseline.

### Current repo shape
- Electron app monorepo
- Main app name: **Pi Code**
- Stack:
  - Electron
  - React
  - TypeScript
  - Vite
  - Zustand
  - Tailwind/shadcn-style UI
  - `pi-coding-agent` runtime/SDK
- Three-process architecture:
  - **Renderer**
  - **Main**
  - **Utility**

### Important files in the base project
These are the files the new agent should inspect first in the copied project:

#### Renderer
- `apps/renderer/src/app.tsx`
- `apps/renderer/src/components/TopBar.tsx`
- `apps/renderer/src/components/Sidebar.tsx`
- `apps/renderer/src/features/composer/Composer.tsx`
- `apps/renderer/src/stores/session-store.ts`
- `apps/renderer/src/stores/timeline-store.ts`
- `apps/renderer/src/hooks/use-ipc-events.ts`

#### Desktop / Main / Utility
- `apps/desktop/src/main.ts`
- `apps/desktop/src/utility.ts`
- `apps/desktop/src/utility-gateway.ts`
- `apps/desktop/src/utility/agent-host.ts`
- `apps/desktop/src/utility/pi-rpc.ts`

#### Shared contracts
- `packages/shared/src/ipc-types.ts`
- `packages/shared/src/session-types.ts`
- `packages/shared/src/settings-types.ts`
- `packages/shared/src/remote-ipc-types.ts`

#### Visual reference
- `mockups/cowork.html`

---

## 2. Product goals

### Core goal
Add a top-level **Cowork** mode to Pi Code that feels like:
- a premium AI desktop app
- a conversational agent builder
- a local automation control center

### UX pillars
1. **Object-first, not chat-first**
   - core objects are:
     - Draft Agent
     - Deployed Agent
     - Run
     - Builder Session
2. **Builder chat converges**
   - every turn should clarify, narrow, or deploy
3. **Legibility over magic**
   - scope, trigger, side effects, memory, and budgets must be visible
4. **Draft before autonomy**
   - idea → builder → dry-run → deploy
5. **Local-first**
   - v1 runs only on the user’s machine
6. **No global hardcoded allowlist**
   - scope is chosen per agent in Builder flow
   - but it must still be runtime-enforced via a compiled manifest

---

## 3. Explicit v1 scope

### Build in v1
- New top-level surface: **Cowork**
- Three Cowork screens:
  1. Dashboard
  2. Builder
  3. Agent Detail
- Builder chat with live spec card
- Draft saving
- Deploy flow
- Compiled manifest
- Manual run
- Startup trigger
- Cron trigger
- One active run per agent
- Run ledger / receipts
- Pause / resume / kill
- `MEMORY.md` + `USER.md`
- Hard budgets
- App-open-only scheduling

### Do NOT build in v1
- Remote deployment
- Webhooks
- API trigger builder
- Multi-agent graphs
- Team approval / RBAC
- Marketplace/templates
- Advanced analytics dashboards
- Closed-app daemon behavior
- Generalized runtime refactor before needed

---

## 4. High-level architecture

### Renderer
Add a new top-level app surface state:

```ts
type ActiveSurface = "chat" | "cowork" | "code";
```

Cowork has internal sub-surfaces:
- `cowork-dashboard`
- `builder-session/:id`
- `agent-detail/:id`

#### Important rule
Do **not** force Cowork into the existing `activeSessionPath` model.

Cowork should have its own renderer stores.

---

### Main process
Add:

#### `CoworkCoordinator`
Responsible for:
- agent CRUD
- builder session CRUD
- manifest compile/save
- run ledger read/write
- filesystem repository operations

#### `SchedulerService`
Responsible for:
- cron tick
- startup trigger evaluation
- paused/active state
- waking worker runs via utility process
- keeping schedule logic alive even if renderer reloads

**Scheduler belongs in Main**, not renderer, not utility.

---

### Utility process
Keep current Chat runtime stable.

Add a **new sibling service** instead of large up-front refactor:

#### Existing
- `AgentHost` → keep for current chat/code flows

#### New
- `CoworkService`
  - executes Builder chats
  - executes worker runs
  - emits run events
  - enforces manifests

Do **not** start by rewriting `AgentHost` into a generic mega-registry.
If shared code duplication becomes real later, extract a smaller shared runtime manager then.

---

## 5. Core data model

These are the key domain types to implement.

### AgentSpec
Editable, user-facing source of truth for a draft/deployed agent.

```ts
type AgentSpec = {
  id: string;
  name: string;
  version: number;
  status: "draft" | "active" | "paused";
  builderSessionId: string;

  goal: string;
  instructions: string;

  workspace: {
    workspaceId: string;
    cwd: string;
    extraRoots?: string[];
  };

  scope: {
    tools: string[];
    readablePaths: string[];
    writablePaths: string[];
    envRefs?: string[];
    network: "deny" | "allow";
    allowedHosts?: string[];
  };

  triggers: TriggerSpec[];

  budgets: {
    maxRuntimeSec: number;
    maxToolCalls: number;
    maxCostUsd: number;
  };

  memory: {
    memoryFile: "MEMORY.md";
    userFile: "USER.md";
  };

  concurrency: "forbid";

  createdAt: string;
  updatedAt: string;
};
```

### AgentManifest
Compiled, frozen runtime contract.

```ts
type AgentManifest = {
  agentId: string;
  version: number;
  specHash: string;

  resolvedTools: string[];
  resolvedReadablePaths: string[];
  resolvedWritablePaths: string[];

  network: {
    mode: "deny" | "allow";
    allowedHosts?: string[];
  };

  envRefs?: string[];

  budgets: {
    maxRuntimeSec: number;
    maxToolCalls: number;
    maxCostUsd: number;
  };

  concurrency: "forbid";
  createdAt: string;
};
```

### TriggerSpec
```ts
type TriggerSpec =
  | { id: string; type: "manual" }
  | { id: string; type: "startup" }
  | {
      id: string;
      type: "cron";
      cron: string;
      timezone: string;
      catchUp: "skip" | "once";
    };
```

### BuilderSession
```ts
type BuilderSession = {
  id: string;
  status: "active" | "archived";
  draftAgentId?: string;
  transcriptPath: string;
  createdAt: string;
  updatedAt: string;
};
```

### WorkerRun
```ts
type WorkerRun = {
  id: string;
  agentId: string;
  manifestVersion: number;
  triggerId?: string;
  cause: "manual" | "startup" | "cron";
  status: "queued" | "running" | "succeeded" | "failed" | "aborted" | "crashed";
  startedAt: string;
  endedAt?: string;
  error?: string;
  transcriptPath: string;
  receiptPath: string;
};
```

### RunReceipt
```ts
type RunReceipt = {
  runId: string;
  agentId: string;
  manifestVersion: number;
  trigger: {
    cause: "manual" | "startup" | "cron";
    triggerId?: string;
  };

  toolCalls: Array<{
    tool: string;
    allowed: boolean;
    deniedReason?: string;
    startedAt: string;
    endedAt?: string;
  }>;

  filesRead: string[];
  filesWritten: string[];
  networkRequests: Array<{ host: string; allowed: boolean }>;

  totalToolCalls: number;
  runtimeSec: number;
  estimatedCostUsd: number;

  outcome: "succeeded" | "failed" | "aborted" | "crashed";
  summary?: string;
};
```

---

## 6. Filesystem layout

Use a separate Cowork data root.

```txt
~/.pi-code/cowork/
  agents/
    <agentId>/
      agent.json
      manifest.v1.json
      manifest.v2.json
      MEMORY.md
      USER.md
      runs/
        <runId>.jsonl
        <runId>.receipt.json
  builders/
    <builderId>.json
  scheduler-state.json
```

### Semantics
- `agent.json` = editable draft/deployed spec
- `manifest.vN.json` = immutable runtime version
- `MEMORY.md` = worker memory
- `USER.md` = user-facing notes/preferences
- `runs/*.jsonl` = run event log
- `runs/*.receipt.json` = concise structured receipt
- `builders/*.json` = Builder state and transcript references
- `scheduler-state.json` = scheduler cursors

### Persistence rules
- use atomic writes (`.tmp` + rename)
- validate JSON on load/save
- append-only run logs
- stale running jobs on restart become `crashed`

---

## 7. Runtime model

### Builder chat
Builder is a specialized chat runtime that:
- runs in `CoworkService`
- uses `pi-coding-agent`
- has custom tools like:
  - `draft_agent_spec`
  - `update_trigger`
  - `update_scope`
  - `set_budget`
  - `deploy_agent`
  - `dry_run_agent`

Builder chat does **not** itself define enforcement.
It only builds the spec.

---

### Deploy flow
Deploy means:

1. validate `AgentSpec`
2. compile to `AgentManifest`
3. increment manifest version
4. persist manifest
5. mark agent active
6. register triggers with scheduler
7. surface deployed agent in Cowork dashboard

#### Critical rule
**Nothing runs directly from chat text.**
Only the compiled manifest runs.

---

### Worker execution
Worker runs are **ephemeral**, not giant immortal sessions.

Each run:
- is created with a new `runId`
- loads current `AgentManifest`
- loads worker memory files
- starts a fresh execution runtime
- streams events
- writes receipt
- exits

Why:
- avoids context bloat
- simpler retries/recovery
- better observability
- clearer audit trail

---

## 8. Runtime enforcement model

This is the key safety architecture.

### No global allowlist
There is **no system-wide fixed allowlist**.

Instead:
- the Builder helps the user define each agent’s scope
- that becomes a **per-agent manifest**
- the manifest is enforced at runtime

### Implement `ManifestGate`
All tool calls must pass through a single gate in `CoworkService`.

It checks:
- tool allowed?
- path readable?
- path writable?
- env ref allowed?
- network allowed?
- host allowed?
- tool-call budget exceeded?
- runtime budget exceeded?
- cost budget exceeded?
- concurrency rule violated?
- self-trigger/idempotency violation?

If denied:
- deny execution
- log denial in receipt
- surface in UI

### This is non-negotiable
Prompt instructions are **not controls**.
Manifest enforcement is the control.

---

## 9. Memory model

Borrow from Hermes.

### Files
Each agent gets:
- `MEMORY.md`
- `USER.md`

### Recommended policy for v1
- worker may write to **`MEMORY.md` only**
- worker may **read** `USER.md`
- worker does **not** auto-write `USER.md`

That keeps user identity/preferences more stable and avoids creepy mutation.

### UI exposure
Memory should be visible in Agent Detail:
- tab: `Memory`
- editable
- human-readable
- not hidden
- not mystical

### Learning model
For v1:
- simple read/write markdown files
- optional turn-end memory update hook
- no vector DB
- no remote memory backend
- no heavy semantic memory system

---

## 10. Scheduler design

### v1 triggers
Only:
- manual
- startup
- cron

### v1 limitation
Schedules only run while Pi Code is:
- open
- alive
- scheduler ticking

Be explicit in the UI.

### Where scheduler lives
**Main process**

Why:
- survives renderer reload
- better app lifecycle ownership
- not tied to active UI
- can coordinate utility execution

### Scheduler state
Use:
```ts
type SchedulerState = {
  version: 1;
  triggers: Record<
    string,
    {
      lastFiredAt?: string;
      nextDueAt?: string;
    }
  >;
  activeRuns: Record<string, string>; // agentId -> runId
};
```

### Recommended v1 missed-run policy
- cron missed while app closed/asleep → **run once on reopen**, bounded window
- not replay all missed runs

### Concurrency
- one active run per agent
- if trigger fires while already running, suppress and log

---

## 11. UI / screen plan

Use `mockups/cowork.html` as IA and visual north star, not as exact MVP checklist.

### A. Dashboard
Should include:
- hero composer:
  - “What should we automate today?”
- New agent CTA
- Drafts section
- Active agents
- Needs attention
- Recent runs

Agent cards should show:
- name
- one-line purpose
- status
- trigger
- next run
- last run
- scope summary badges

### B. Builder
Layout:
- left = chat
- right = live draft/spec

Include:
- conversation thread
- progress strip:
  - Goal
  - Trigger
  - Scope
  - Guardrails
  - Ready
- draft card:
  - name
  - purpose
  - trigger
  - scope
  - boundaries
  - budgets
  - memory policy
  - unresolved unknowns
- buttons:
  - Dry Run
  - Save Draft
  - Deploy

### C. Agent Detail
Include:
- status
- trigger
- run now
- pause/resume
- edit via chat

Tabs:
- Runs
- Spec
- Memory

Maybe later:
- Logs
- Permissions
- Cost

---

## 12. Renderer state strategy

Do **not** reuse `session-store` and `timeline-store` as Cowork’s primary state.

### New stores
Suggested:
- `cowork-ui-store`
- `cowork-agent-store`
- `cowork-builder-store`
- `cowork-run-store`
- `cowork-memory-store`

### Existing stores to leave stable
- `session-store`
- `timeline-store`
- `session-activity-store`

### Why
Current app is optimized for:
- one active session
- one timeline
- chat semantics

Cowork needs:
- selected agent
- selected builder draft
- independent run streams
- object-first navigation

---

## 13. IPC strategy

Do **not** overload `SessionEvent`.

Add separate Cowork contracts and event channels.

### Add new bridge methods
Examples:

```ts
listCoworkAgents(): Promise<AgentSpecSummary[]>
getCoworkAgent(agentId: string): Promise<AgentSpec>
createCoworkDraft(initialPrompt: string): Promise<BuilderSession>
openCoworkBuilder(builderId: string): Promise<BuilderSnapshot>
sendCoworkBuilderMessage(builderId: string, text: string): Promise<void>
dryRunCoworkAgent(agentId: string): Promise<WorkerRun>
deployCoworkAgent(agentId: string): Promise<AgentManifest>
listCoworkRuns(agentId: string): Promise<WorkerRun[]>
runCoworkAgentNow(agentId: string): Promise<WorkerRun>
pauseCoworkAgent(agentId: string): Promise<void>
resumeCoworkAgent(agentId: string): Promise<void>
killCoworkRun(runId: string): Promise<void>
readCoworkMemory(agentId: string, file: "MEMORY.md" | "USER.md"): Promise<string>
writeCoworkMemory(agentId: string, file: "MEMORY.md" | "USER.md", content: string): Promise<void>
```

### Add Cowork events
Examples:

```ts
type CoworkEvent =
  | { type: "builder.updated"; builderId: string; draft: AgentSpec }
  | { type: "agent.updated"; agentId: string }
  | { type: "run.started"; run: WorkerRun }
  | { type: "run.event"; runId: string; event: unknown }
  | { type: "run.finished"; run: WorkerRun; receipt: RunReceipt }
  | { type: "scheduler.updated"; state: SchedulerState };
```

---

## 14. Build milestones

### Milestone / PR 1 — Shell + contracts
Goal: create safe architectural seam.

Build:
- `activeSurface` in renderer shell
- TopBar tabs: Chat / Cowork / Code
- empty Cowork shell
- new shared Cowork types
- new Cowork IPC stubs
- feature flag:
  - `cowork.enabled`

Do not build execution yet.

#### Acceptance
- Chat/Code still work
- Cowork tab opens empty shell
- no regression in current session behavior

---

### Milestone / PR 2 — Data model + Builder
Goal: CRUD and design flow.

Build:
- Cowork filesystem repository
- Builder state and builder chat UI
- draft spec panel
- save draft
- manifest compiler
- deploy action that writes manifest but does not execute

#### Acceptance
- user can type goal
- builder creates draft
- draft persists on disk
- deploy creates manifest version

---

### Milestone / PR 3 — Execution core
Goal: real worker runs.

Build:
- `CoworkService`
- manual run
- dry run
- run event streaming
- run ledger
- receipt generation
- kill switch
- ManifestGate
- hard budgets
- one active run lock

#### Acceptance
- deployed agent can run now
- run emits events to UI
- denied tool calls are logged
- receipt is saved
- app remains stable if worker fails

---

### Milestone / PR 4 — Scheduling + hardening
Goal: local automation.

Build:
- `SchedulerService`
- startup trigger
- cron trigger
- pause/resume
- stale run reconciliation on boot
- memory tab
- side-effects banner
- mandatory dry-run for write-capable deploys

#### Acceptance
- agent runs on schedule while app is open
- missed run catch-up behaves as designed
- paused agents do not execute
- UI clearly distinguishes draft vs active

---

## 15. Hard non-negotiables

These are the rules the next agent must not violate.

1. **Deploy from manifest, never from raw chat**
2. **Every deployed version is immutable**
3. **Every tool call passes through runtime enforcement**
4. **Every agent has budgets**
5. **One active run per agent in v1**
6. **Cowork uses separate stores and event channels**
7. **Draft vs deployed is visually obvious**
8. **Run receipts are durable**
9. **Kill switch is always available**
10. **App-open-only scheduling must be explicit in v1**
11. **No global hardcoded allowlist**
12. **Per-agent scope must be selected in Builder and compiled into manifest**

---

## 16. Failure modes to explicitly engineer for

### 1. Utility crash mid-run
Mitigation:
- persist `WorkerRun` before execution
- on startup mark stale running jobs as `crashed`

### 2. Overlapping cron runs
Mitigation:
- `concurrency: "forbid"`
- suppress duplicate run and log

### 3. Hung tool/model call
Mitigation:
- max runtime
- abort path
- timeout receipt

### 4. Spec corruption
Mitigation:
- schema validation
- atomic writes
- append-only runs

### 5. User thinks Builder promise == enforcement
Mitigation:
- manifest review UI
- side-effect summary
- explicit deploy confirmation

### 6. Self-trigger loops
Mitigation:
- idempotency key per run
- one-active-run lock
- suppress self-generated repeated trigger cascades

---

## 17. External references to borrow from

### From openclaw
Borrow concepts/patterns, not dependency coupling:
- JSON cron store
- CronService façade
- app-level scheduler architecture
- worker run wrapper around `pi-coding-agent`
- webhook auth pattern later (not v1)

### From hermes-agent
Borrow:
- `MEMORY.md`
- `USER.md`
- editable human-readable memory
- turn-end memory update idea
- memory as visible product surface, not hidden state

---

## 18. Recommended default decisions

If the new agent needs defaults, use these:

### Budgets
- `maxRuntimeSec = 300`
- `maxToolCalls = 40`
- `maxCostUsd = 2.00`

### Missed cron behavior
- `catchUp = "once"`

### Memory policy
- worker writes `MEMORY.md`
- worker reads `USER.md`
- worker does not auto-write `USER.md`

### Dry run
- readonly gate
- no writes
- no destructive network actions

### Workspace binding
- one workspace per agent in v1

### Triggers
- manual
- startup
- cron only

---

## 19. What the next agent should build first

If another agent starts from scratch in the copied project, tell it:

### First do:
1. inspect current shell and state wiring
2. add Cowork feature flag
3. add Cowork top-level surface
4. define shared Cowork types
5. define filesystem repository layer
6. build Builder draft flow before runtime execution

### Do not do first:
- no deep runtime refactor
- no remote deployment
- no webhooks
- no multi-agent orchestration
- no analytics
- no daemon

---

## 20. Pasteable prompt for another agent

Use this as the kickoff prompt in the new project folder:

---

**PROMPT START**

You are building a new feature called **Cowork** inside a copied Pi Code Electron monorepo.

This is a local-first autonomous agent factory.

## Product
Cowork lets a user:
- enter a top-level Cowork mode
- chat with a Builder agent
- incrementally design a worker agent
- see a live draft/spec
- dry-run it
- save draft
- deploy it
- run it manually / on startup / on cron

## Constraints
- build in a separate copied project folder
- do not destabilize existing Chat/Code flows
- local-only v1
- schedules only run while app is open/alive
- no global hardcoded allowlist
- per-agent scope is chosen in Builder and compiled into a versioned manifest
- runtime must enforce manifest, not trust prompt text

## Architecture rules
- Cowork is a new top-level surface, not a session type
- do not reuse `activeSessionPath` as Cowork model
- add separate Cowork stores
- add Cowork-specific IPC/events, do not overload `SessionEvent`
- keep current `AgentHost` stable
- add sibling `CoworkService`
- put scheduler in Main process
- persist Cowork data under `~/.pi-code/cowork/`

## Files to inspect first
- `apps/renderer/src/app.tsx`
- `apps/renderer/src/components/TopBar.tsx`
- `apps/renderer/src/components/Sidebar.tsx`
- `apps/renderer/src/stores/session-store.ts`
- `apps/renderer/src/hooks/use-ipc-events.ts`
- `apps/desktop/src/main.ts`
- `apps/desktop/src/utility/agent-host.ts`
- `packages/shared/src/ipc-types.ts`
- `mockups/cowork.html`

## Required domain objects
Implement:
- AgentSpec
- AgentManifest
- TriggerSpec
- BuilderSession
- WorkerRun
- RunReceipt
- SchedulerState

## Required milestones
1. Cowork shell + types + feature flag
2. Builder + draft persistence + manifest compiler
3. CoworkService + manual run + dry run + receipts + ManifestGate
4. SchedulerService + startup/cron + memory tab + hardening

## Non-negotiables
- deploy from manifest, never raw chat
- every run writes receipt
- every tool call passes ManifestGate
- every agent has budgets
- one active run per agent in v1
- draft vs deployed must be visually obvious

Use `mockups/cowork.html` as the visual IA reference, but prioritize architecture correctness over cosmetic completeness.

**PROMPT END**
