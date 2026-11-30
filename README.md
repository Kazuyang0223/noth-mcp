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

## Install

Run `NOTH_x.y.z_x64-setup.exe`. It installs `NOTH.exe` and `noth-mcp.exe` side by side.
Data lives in `%APPDATA%\NOTH\projects\<project>\` (`graph.json`, `log.jsonl`, `commits.json`).

## Connect an AI

In NOTH, open **⋯ → Connect an AI (MCP)** to copy the exact path. Then:

```powershell
claude mcp add noth -- "C:\Users\<you>\AppData\Local\NOTH\noth-mcp.exe"
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "noth": { "command": "C:\\Users\\<you>\\AppData\\Local\\NOTH\\noth-mcp.exe" } } }
```

### MCP tools

| Tool | Args | Does |
|---|---|---|
| `proj` | `op: ls\|new\|use`, `name` | list / create / select a project |
| `get` | `id?`, `since?` | graph + ready ids + drift count; one node; or events after `seq` |
| `put` | `nodes[]`, `edges[]` | add or update. New nodes use `ref` and `after:[ref\|id]` |
| `set` | `id, s, result, err, pct…` or `items[]` | update status and fields |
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
インストール後、メニューの「⋯ → AIと接続（MCP）」からパスをコピーし、AIクライアントに登録してください。
UIは英語・日本語・中国語（設定 → 言語）に対応しています。
