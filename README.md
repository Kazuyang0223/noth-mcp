# NOTH

Watch your AI plan and work as a live node graph.

NOTH is a desktop app (Tauri v2) that shows an AI agent's plan, progress, drift from the plan, and your
decisions as a top-to-bottom node graph. The AI does the work; NOTH shows it. The AI reports through a
small bundled MCP server (`noth-mcp.exe`), and every change is kept as history (nodes can never be deleted).

| Color | Status |
|---|---|
| White | `todo`: not started |
| Glowing purple | `run`: in progress |
| Yellow-green | `done`: finished |
| Red | `err`: error |
| Orange | `ask`: needs your decision |
| Grey | `off`: disabled |

Node kinds: **Task**, **Branch** (you or the AI pick a path; every other path turns grey), **AND** (fires when
all inputs are done), **OR** (fires when any input is done). Edges can be `flow`, `start` or `stop`.

**Local only.** The MCP server runs on your own PC, started by your AI client. It reads and writes JSON files
on disk, and nothing is sent anywhere. This repository only hosts the source and the installer.

Full guide: [manual.md](manual.md) (English / 日本語).

## Install

Download and run [`installer/NOTH_0.1.0_x64-setup.exe`](installer/NOTH_0.1.0_x64-setup.exe) (Windows x64, per-user, no admin).
It installs `NOTH.exe` and `noth-mcp.exe` side by side in `%LOCALAPPDATA%\NOTH\`.
Data lives in `%APPDATA%\NOTH\projects\<project>\` (`graph.json`, `log.jsonl`, `meta.json`).

## Connect an AI

In NOTH, open **⋯ → Connect an AI (MCP)** to copy the exact path. Then:

```powershell
claude mcp add noth -- "C:\Users\<you>\AppData\Local\NOTH\noth-mcp.exe"
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "noth": { "command": "C:\\Users\\<you>\\AppData\\Local\\NOTH\\noth-mcp.exe" } } }
```

### Ready-made agent (Claude Code)

[`agents/noth-tracker.md`](agents/noth-tracker.md) is a Claude Code subagent that keeps the graph in sync:
it lays out plans, reports progress, applies change requests, and reads back your answers, in as few tool
calls as possible (runs on Haiku). Copy it to `%USERPROFILE%\.claude\agents\`, register the server
(`claude mcp add --scope user noth -- "<path to noth-mcp.exe>"`), then ask Claude to
"use noth-tracker to plan this".

### MCP tools

| Tool | Args | Does |
|---|---|---|
| `proj` | `op: ls\|new\|use`, `name` | list / create / select a project |
| `get` | `id?`, `since?` | graph + ready ids + drift count; one node; or events after `seq` |
| `put` | `nodes[]`, `edges[]` | add or update. New nodes use `ref` and `after:[ref\|id]` |
| `set` | `id, s, result, err, pct…` or `items[]` | update status and fields |
| `start` | `id` (string or array) | start task node(s) now: running, unpaused |
| `stop` | `id` (string or array) | stop task node(s): paused, running goes back to to-do |
| `pick` | `id, to` | choose branch output(s) |
| `ask` | `id, q, wait?` | ask the user (orange); `wait` seconds blocks for the answer |
| `commit` | `m` | checkpoint the plan; clears drift flags |

Example:

```json
{"nodes":[{"ref":"p","title":"Plan"},{"ref":"i","title":"Implement","after":["p"]},
 {"ref":"v","title":"Verify","after":["p"]},{"ref":"g","k":"and","after":["i","v"]},
 {"ref":"r","title":"Release","after":["g"]}]}
```

Input and output are JSON only. Invalid input returns `{"err":"…"}`.

## Develop

```powershell
npm install
npx tauri dev
```

```powershell
cargo test --workspace; npm test
```

`node scripts/demo.mjs` runs a sample AI session against `target/debug/noth-mcp.exe`.

---

### 日本語

NOTHは、AIの計画と作業の進み具合をノードグラフでリアルタイムに表示するデスクトップアプリです。
MCPサーバーはインストールした各ユーザーのPC上だけで動きます。このリポジトリはソースとインストーラーの配布用です。

1. [`installer/NOTH_0.1.0_x64-setup.exe`](installer/NOTH_0.1.0_x64-setup.exe) を実行してインストールします。
2. NOTHの「⋯ → AIと接続（MCP）」からパスをコピーし、AIクライアントに登録します。
3. UIは英語・日本語・中国語（設定 → 言語）に対応しています。

詳しくは [manual.md](manual.md) を参照してください。
