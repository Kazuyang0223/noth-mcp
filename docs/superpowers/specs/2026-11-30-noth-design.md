# NOTH — Design

Date: 2026-11-30
Status: Draft (awaiting approval)

## 1. Intent

NOTH is a desktop app that makes an AI agent's plan and work **visible in real time** as a node graph.
The AI (Claude Code, Claude Desktop, any MCP client) does the actual work; NOTH **does not execute anything**.
The AI reports its plan and progress to NOTH through a bundled local MCP server, and the user watches:

- what the plan looks like and how far it has progressed,
- where the AI is working right now,
- when the AI drifts from the plan, or when a user's follow-up prompt (new / change / fix / remove request)
  reshapes the graph, and what the AI will do next.

Because every change is kept (nodes can never be deleted, every edit is logged), NOTH also works as a
GitHub-like record of the work that was done.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Real-time graph of AI plan + progress, readable at a glance by color.
- MCP tools that are few, short, and cover every operation (token-cheap for the AI).
- JSON as the only input/output format; JSON shaped to be easy for an AI to read.
- Full history (append-only event log + named commits), viewable and diffable.
- User can also edit in the UI (drag & drop new nodes, connect, edit, pick branches, answer questions).
- Windows installer that bundles the MCP server.

**Non-goals (v1)**
- NOTH running tasks, calling AIs, or running scripts.
- Cloud sync, accounts, multi-user collaboration.
- Reverting the graph to an old commit (history is view + diff only in v1).
- macOS/Linux installers (code stays cross-platform; only the Windows installer is built and verified).

**Anti-goals (a failure even if it "works")**
- Verbose MCP tool schemas or responses that burn AI tokens.
- A cluttered UI. It should feel like a notepad, not an IDE.
- Losing AI updates because the app was closed.
- Any way to delete a node.

## 3. Constraints (from the user)

- Tauri v2 desktop app.
- Apple-style design language, especially ON/OFF toggles (iOS-style switches).
- App icon: black icon with a simple purple node glyph.
- UI language English by default; Japanese and Chinese translations.
- Black background, **no grid**. Black-based UI, accent = Acheron (Honkai: Star Rail) purple.
- Notepad-simple UI.
- JSON only for import/export; anything else is rejected with an error.
- Attachments allowed; stored in JSON as file paths.
- Drag & drop from a palette into the node editor adds a node.
- Nodes flow top → bottom (skill-tree style); parallel branches sit side by side.
- Node colors:
  | status | meaning | color |
  |---|---|---|
  | `todo` | not started | white |
  | `run` | in progress | highlighted (purple glow + pulse) |
  | `done` | succeeded / worked (finished) | yellow-green |
  | `err` | error | red |
  | `ask` | needs user decision | orange |
  | `off` | disabled | grey |
- Node kinds: task, **branch** (user- or AI-decided, any number of outputs; every non-chosen path becomes `off`),
  **AND** (fires only when all connected inputs complete), **OR** (fires when any input completes).
- A node can start or stop other nodes.
- Nodes are rich ("高機能").
- Nodes can never be deleted — only disabled, or left unconnected.
- Deliverables: installer + bundled local MCP server.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Shared JSON files on disk + Rust MCP server exe | Works while the app is closed; data is plain JSON; history is a natural append-only log; no Node.js needed. ~tens of ms latency via file watching. |
| B | App hosts a local server; MCP is a thin relay | Fastest updates, but AI updates are lost when the app is closed. |
| C | Node.js MCP server | Easiest to write, but needs Node.js on the user's PC or a heavy bundle. |

The user chose **A**.

## 5. Architecture

```
 AI client ──stdio──▶ noth-mcp.exe ─┐
                                    ├──▶ %APPDATA%\NOTH\projects\<id>\  (graph.json, log.jsonl, commits.json, meta.json)
 NOTH app (Tauri) ◀──file watch─────┘          ▲
   React UI ◀─ events ─ Rust backend ──────────┘ (user edits written the same way)
```

Cargo workspace:
- `crates/noth-core` — data model, engine rules, storage (lock + atomic write), history. **Single source of truth
  for all rules**, used by both binaries so the AI path and the UI path behave identically.
- `crates/noth-mcp` — MCP server over stdio (JSON-RPC 2.0, MCP tools only). Built as a single exe.
- `src-tauri` — Tauri v2 app backend: Tauri commands wrapping `noth-core`, file watcher (`notify`) that emits
  `graph-changed` events to the UI.
- `ui/` — React + TypeScript + Vite + React Flow (`@xyflow/react`) + auto layout (`elkjs`, top→bottom).

**Concurrency:** every write = take a lock file (`.lock`, with stale-lock timeout) → re-read `graph.json` →
apply op through `noth-core` → append event to `log.jsonl` → write `graph.json` via temp file + rename → release.
The app and the MCP server can both write safely.

## 6. Data model

All ids are short (`n1`, `n2`, `e1` …) to keep AI tokens low. Field names are short but readable.

**Node**
```json
{
  "id": "n3",
  "k": "task",            // task | branch | and | or
  "title": "Implement login",
  "body": "free memo text",
  "s": "run",              // todo | run | done | err | ask | off
  "result": "what was produced / summary",
  "err": "error message when s=err",
  "q": "question for the user when s=ask",
  "a": "user's answer",
  "files": ["C:\\path\\to\\file.png"],
  "tags": ["auth"],
  "pct": 40,               // optional progress 0-100
  "by": "ai",              // who created it: ai | user
  "mode": "user",          // branch only: user | ai
  "t0": "2026-11-30T12:00:00Z", "t1": null,   // started / finished
  "pos": null,             // optional manual position; null = auto layout
  "paused": false,         // set by stop edges
  "offBy": null            // when s=off: "pick" (pruned by a branch) | "manual"
}
```

**Edge**
```json
{ "id": "e2", "from": "n1", "to": "n3", "k": "flow", "on": true, "label": "Yes" }
```
- `k`: `flow` (normal progression), `start` (when `from` completes, set `to` → `run`),
  `stop` (when `from` completes, set `to` → `todo` and mark it paused).
- Edges are never deleted either; `on:false` disables them (kept in history).

**Derived (not stored, computed by core):** `ready` — a `todo` node whose inputs are satisfied (it is "next up").
The UI shows a small marker on ready nodes so the user sees what the AI will do next.

## 7. Engine rules (in `noth-core`)

"Complete" = status `done`.
0. **State is recomputed, not only pushed forward.** Statuses may go backwards (e.g. `done` → `run` on a fix request).
   After every write the engine recomputes all derived state from the current graph: gates whose inputs are no
   longer complete go back to `todo`; pruned-`off` nodes are recomputed from the current picks (a re-pick revives
   the old path and prunes the new non-chosen ones). Each `off` node records `offBy: "pick" | "manual"`; only
   `pick`-offs are recomputed. **Flow edges must be acyclic** (an edge creating a flow cycle is rejected with an
   error); `start`/`stop` edges may form loops (retry patterns) and are excluded from layout ranking. The
   "run until stable" loop is capped (e.g. 100 passes) and logs an error event if hit.
1. **Flow:** when a node completes, downstream `todo` task nodes become `ready` (derived). NOTH never sets a task to
   `run` by itself — except via `start` edges.
2. **AND:** status auto-becomes `done` when all enabled incoming flow edges come from complete nodes.
   Sources that are `off` are ignored (so a branch followed by a merge still works); if every source is `off`,
   the AND becomes `off` (`offBy:"pick"` if caused by pruning). OR likewise ignores `off` sources.
3. **OR:** status auto-becomes `done` when any enabled incoming flow source completes.
4. **Branch:** when its inputs are satisfied it becomes `ask` (mode `user`, orange) or `run` (mode `ai`).
   Choosing one outgoing edge (user in UI, or AI via `pick`) sets the branch `done` and sets every node reachable
   **only** through non-chosen outputs to `off` (nodes that are still reachable from the chosen path or other live
   paths, e.g. after an OR merge, are kept). Multiple choice is allowed (`to` can be a list).
   `pick.to` is a node id (or list of node ids) among the branch's direct outputs. Edges have an optional `label`
   (shown on the edge and on the branch's choice buttons; falls back to the target's title).
5. **start / stop edges:** fire when the source completes. `start` sets the target to `run` and clears `paused`.
   `stop` sets `paused:true` and, if the target is `run`, returns it to `todo`; a paused node is never `ready`.
   `stop` has no effect on a node that is already `done`, `err`, or `off`. `start` on an `off` target does nothing.
6. **off propagation:** disabling a node does not cascade automatically, except in rule 4.
7. Rules run after every write until stable; each auto-change is logged as its own event with `by:"sys"`.
8. A node can never be deleted; any op attempting it is an error.

## 7b. Drift detection (automatic)

NOTH flags drift by itself. Flags are stored on the node as `drift: [...]`, shown as small badges, logged as
`by:"sys"` events, listed in a **Drift** filter of the History panel, and returned in `get` so the AI sees them too.

| flag | badge | raised when |
|---|---|---|
| `skip` | "Off-plan" | a node is set to `run`/`done` while it is not `ready` (inputs incomplete, paused, or behind an unpicked branch) |
| `add` | "Added" | a node or edge is created after the latest commit (the committed graph is "the plan") |
| `redo` | "Rework" | a node goes back from `done`/`err` to `run`/`todo` |
| `revive` | "Revived" | an `off` node is turned back on |

Badges clear on the next `commit` (the user/AI accepts the new plan), except `skip`, which stays in history only.
A count of open drift flags shows in the title bar so the user notices drift even when zoomed out.

## 8. History / version control

- `log.jsonl`: one line per event: `{"seq":42,"ts":"…","by":"ai|user|sys","op":"set","id":"n3","v":{"s":"done"}}`.
- `commits.json`: named checkpoints `{ "c": 3, "seq": 42, "m": "Login implemented", "by": "ai", "ts": "…" }`.
  The AI creates them with `commit`; the user can create them from the UI.
- UI **History** panel: list of commits (and raw events below), click one to view the graph at that point
  (replay to that `seq`, read-only), with diff highlight vs. now (added / changed nodes outlined).
- AI can fetch only what changed since it last looked (`get {since: seq}`) — this is how the AI notices
  user edits and answers.

## 9. MCP tools (bundled `noth-mcp.exe`)

Few, short tools; terse descriptions; compact JSON responses (no pretty-print, omit empty fields).

| tool | input | does |
|---|---|---|
| `proj` | `{op:"ls"\|"new"\|"use", name?}` | list / create / select project. Selection is **per MCP process** (in memory), so two AI clients never collide; the default on start is the last-used project from `%APPDATA%\NOTH\state.json` |
| `get` | `{since?, id?}` | whole graph, one node, or events since `seq` (+ current `seq`) |
| `put` | `{nodes:[…], edges:[…]}` | create or update nodes/edges in one batch. New nodes use temp refs (`"ref":"a"`) and `after:["a"]` to link inline; `k` is always the node kind. Returns `{map:{a:"n7"}, seq}` |
| `set` | `{id, s, result?, err?, pct?}` or array | change status/progress fast (the most frequent call) |
| `pick` | `{id, to}` | choose branch output(s) |
| `ask` | `{id, q, wait?}` | set node to `ask` with a question; optional `wait` seconds long-polls for the user's answer |
| `commit` | `{m}` | named checkpoint |

Every op is also accepted in JSON import; invalid input returns `{"err":"…"}` with the reason.

Example (AI plans 3 parallel steps then an AND gate):
```json
{"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
 {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
 {"ref":"r","title":"Release","after":["g"]}]}
```

**Import / Export JSON:** Export = one JSON bundle of a project (`{v:1, meta, graph, log, commits}`).
Import = that bundle, validated strictly, always creates a **new** project (never merges, so no-delete and
history stay consistent). Any non-JSON or schema-invalid file is rejected with an error naming the problem.

**App ↔ AI project:** the app shows one project at a time; with Follow AI on, it switches to the project the AI
most recently wrote to.

## 10. UI

Notepad-simple, black, no grid. Single window:

```
┌ NOTH ─ project ▾ ─────────────────────── ⟳Follow AI (●) ─ ⚙ ┐
│ ┌palette┐                                                     │
│ │ Task  │          [ Plan ]  (yellow-green: done)                    │
│ │ Branch│           ┌──┴──┐                                    │
│ │ AND   │    [Implement]  [Verify]   ← glow = run / white=todo │
│ │ OR    │           └──┬──┘                                    │
│ └───────┘           ( AND )                                   │
│                     [Release] •ready                          │
├──────────────── node detail (slides in on select) ────────────┤
│ title / body memo / status / result / files / q&a            │
└───────────────────────────────────────────────────────────────┘
```

- Drag a palette item onto the canvas → new node (by `user`). Drag between handles → edge. Drop files on a node →
  attach paths.
- Auto layout top→bottom (elkjs); a dragged node keeps a manual `pos`.
- **Follow AI** toggle: auto-pans to the node that just changed to `run`.
- `ask` nodes show the question inline with an answer box; branch nodes in `ask` show buttons per output.
- Settings (iOS-style switches): Follow AI, Animations, Language (EN / 日本語 / 中文), MCP setup.
- MCP setup screen: shows the exe path and copy-ready config for Claude Code (`claude mcp add noth "<path>"`) and
  Claude Desktop JSON; a "Copy" button.
- Menu: File → New / Open / Import JSON / Export JSON; History.
- Theme tokens: bg `#000`, surface `#0d0b12`, text `#f2f0f7`, accent (Acheron purple) `#9b6bff` / deep `#5b2fc9`,
  done `#b5e655`, err `#ff4d5e`, ask `#ff9f2e`, off `#5a5a62`, todo `#ffffff`. Font: system (Segoe UI / SF Pro).
- Icon: black rounded square, purple three-node glyph (one node branching to two), generated to all sizes with
  `tauri icon`.
- i18n: `i18next`, files `en.json`, `ja.json`, `zh.json` (Simplified Chinese). Only UI strings are translated;
  node content is untouched.

## 11. Packaging

- Tauri bundler → **NSIS installer** (`NOTH_x.y.z_x64-setup.exe`).
- `noth-mcp.exe` is bundled as a Tauri sidecar (`externalBin`) and installed next to `NOTH.exe`.
- Data folder `%APPDATA%\NOTH\` is created on first run by either binary.

## 12. Testing

- `noth-core`: unit tests for every engine rule (AND, OR, branch pruning with merges, start/stop, drift flags, no-delete,
  JSON validation, concurrent writes).
- `noth-mcp`: integration test driving the exe over stdio (initialize → tools/list → put → set → get).
- UI: manual verification in the running app (watch a scripted AI session update the graph live).

## 13. Calls made by Claude (please check)

- Finished = one status `done` (yellow-green). The original "purple = worked" status was merged into it per the user; purple stays the UI accent and the `run` glow.
- `stop` edges return the target to `todo` (paused), not `off`.
- Attachments store the original absolute path only (no copy into the project folder).
- Projects live under `%APPDATA%\NOTH\projects\`; the AI picks the project with `proj`.
- Chinese = Simplified.
- Windows installer only in v1.
- Revert-to-commit is out of scope for v1.

## 14. Left to the builder

Exact crate/library versions, component structure, animation details, lock timeout values, MCP protocol version
negotiation details, icon artwork details within the stated description.
