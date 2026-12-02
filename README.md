# NOTH

Build AI workflows as node graphs, and save them as JSON an AI can follow.

NOTH (v1.0.0) is a ComfyUI-style desktop editor (Tauri v2). You, or an AI through the bundled MCP server, connect nodes
with signal edges. The saved `.json` file is an instruction sheet: it starts with a `howToFollow` text, so an AI
that reads only the file knows how to work through it. The **Run** button simulates the flow, with signals moving
along the edges, so you can see how the workflow behaves. It does not start any AI work.

**Local only.** The MCP server runs on your own PC, started by your AI client. It reads and writes JSON files on
disk, and nothing is sent anywhere. This repository only hosts the source and the installer.

Full guide: [manual.md](manual.md) (English / 日本語).

## Nodes

| Group | Node | What it does |
|---|---|---|
| Flow | **Run** ▶ | Click to send a signal (a value, or ON) from its output. This is where a simulation starts. |
| | **Task** ▭ | A piece of AI work (`do`). It starts when a signal arrives, and sends to its outputs when done: **ALL** sends to every output, **Match** sends only to outputs whose `when` matches the input. The `enable` input turns it ON or OFF. The `done` output sends ON when it finishes. |
| | **Decision** ◇ | A router. Inside the node, input values sit on the left and outputs on the right; drag a wire from a value to an output to route it (click a wire to remove it). Each output can have a value it sends. Values that match nothing go to `else` (top). |
| | **Decisions AI** ◈ | Appears after you install the **Decisions model** (title bar, next to ■ Stop). It asks a small local model a question about the value it receives. **True/False** sends the value to `true` when P(true) ≥ the threshold, otherwise to `false` (older files with `yes`/`no` open as `true`/`false`). **Router** sends it to the most likely option (2–10 options, each with a "choose when" text). English only. It runs only on the screen (its test box and ▶ Run), one question at a time; an AI that follows the saved file decides by itself from the question. |
| | **LLM** | Appears after you add a **Local LLM** (title bar). During ▶ Run a local model follows its instructions (`do`) with the value it receives, plus attached files, and sends its answer on. Pick the model and reasoning ON/OFF in the node. |
| | **Gen Image** (画像生成) | Appears after you add an **image model** (Add model → Gen Image). During ▶ Run a local image model (FLUX.2 klein 4B, Z-Image Turbo or Qwen-Image 2.1, via stable-diffusion.cpp) draws from its instructions plus the value it receives. Settings: aspect ratio, quality (720p / 1080p / 2K / 4K), 1–4 images, PNG / JPG / WebP, seed, what to avoid, redraw from an attached image. The images travel on; an **Output** node shows them in the run chat, where each can be opened large and downloaded. |
| | **Output** ▣ | Shows the value it receives on the node and in the run chat. |
| | **Stop** ■ | Ends and resets the simulation. |
| Logic | **AND / OR** | With only signal inputs, AND waits until every input has arrived and OR passes each one on. With any ON/OFF input they are logic gates. |
| | **NOT, XOR, NOR, NAND, XNOR** | Logic gates. They take ON/OFF and signal inputs: an arriving value counts as ON (OFF / false / 0 / empty count as OFF). |
| Organize | **Frame** ⬚ | A named, resizable area such as "Frontend" or "Backend", with an optional note (e.g. "React + TypeScript"). Nodes that fit inside it belong to it; the AI sees this in the file and in `get {as:"steps"}`. Drag the title to move a frame together with its nodes, and drag any edge of its border to resize it. |
| Signal | **Gate** ⧖ | Holds the latest value (or ON/OFF) it receives and passes it on only when its `open` input gets ON. |
| | **To ON** ⌁ | Turns any value into a single ON pulse. |
| | **To value** ◉ | Sends its value each time an ON arrives. |
| | **Memory** ◫ | Flips between ON and OFF on each ON it receives, and holds the result. |

Two edge types exist. **Signal** edges (purple) carry text, numbers or ON/OFF. **ON/OFF** edges (cyan, dashed)
carry only ON/OFF. An ON is a one-time pulse; use a Memory node to keep it. You can recolor any edge. Right-drag
an edge to add a bend, right-drag a bend to move it, and double-click a bend to remove it. Nodes, edges and ports
can be added and deleted. Left-drag on empty space selects a box (right- or middle-drag pans), Ctrl+C / Ctrl+V
copies nodes and pastes them at the mouse, and Ctrl+Z undoes. Click once to select; click the same item again to open its details. Nodes grow with their title.

## Install

Download and run [`installer/NOTH_1.0.0_x64-setup.exe`](installer/NOTH_1.0.0_x64-setup.exe) (Windows x64, per-user, no admin).
It installs `NOTH.exe` and `noth-mcp.exe` side by side in `%LOCALAPPDATA%\NOTH\`.

Workflows are ordinary `.json` files wherever you save them. Use **File → New / Open / Save / Save As**; the
dropdown lists the 5 most recent files. Closing with unsaved changes asks Yes / No / Cancel. No history is
written. App state lives in `%APPDATA%\NOTH\state.json`.

## Connect an AI

In NOTH, open **File → Connect an AI (MCP)** to copy the exact path. Then:

```powershell
claude mcp add --scope user noth -- "C:\Users\<you>\AppData\Local\NOTH\noth-mcp.exe"
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "noth": { "command": "C:\\Users\\<you>\\AppData\\Local\\NOTH\\noth-mcp.exe" } } }
```

By default the AI works on what NOTH has open. It reads the screen as you see it (unsaved edits and your
selection included), so you can ask it to review a flow you drew (`get {as:"check"}`) or to fix it. While NOTH is
open, the AI's edits land on the screen as unsaved changes: Ctrl+Z undoes them, and you decide when to save. When
NOTH is closed, the AI edits the file directly.

### Ready-made agent (Claude Code)

[`agents/noth-workflow.md`](agents/noth-workflow.md) is a Claude Code subagent that builds and edits workflows
and reads them back as steps (runs on Haiku). Copy it to `%USERPROFILE%\.claude\agents\` and ask Claude to
"use noth-workflow to build a workflow for …".

### MCP tools

| Tool | Args | Does |
|---|---|---|
| `file` | `op: cur\|open\|new\|recent`, `path?`, `name?` | which file is targeted; open / create one; recent files |
| `get` | `id?`, `as?: "steps"\|"check"` | **what NOTH shows right now** (unsaved edits included, plus `screen.selected`), or the file when NOTH is closed; one node with its edges; a numbered step list; or `check`: likely mistakes in the flow |
| `put` | `nodes[]`, `edges[]`, `frames[]` | add or update. New nodes use `ref` (and optionally `after:[ref\|id]`, which adds signal edges). Edges are `{from:[node\|ref, port], to:[node\|ref, port], color?}`. Frames are `{ref, name, note?, nodes:[ref\|id]}`, sized around their nodes |
| `del` | `ids` | delete nodes, edges, frames or ports (`"n3.o2"`). Attached edges are deleted too |

Example:

```json
{"nodes":[{"ref":"go","kind":"run"},
  {"ref":"b","title":"Build","do":"cargo build","mode":"match","after":["go"],
   "out":[{"id":"o1","type":"sig","when":["ok"]},{"id":"o2","type":"sig","when":["fail"]}]},
  {"ref":"t","title":"Test"},{"ref":"f","title":"Fix"}],
 "edges":[{"from":["b","o1"],"to":["t","i1"]},{"from":["b","o2"],"to":["f","i1"]}]}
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

`node scripts/demo.mjs` builds a sample workflow, through `target/debug/noth-mcp.exe`, in the file NOTH has open.
`schema/kinds.json` (the default ports for each node kind) and `schema/rule-cases.json` (the connection rules)
are shared by the Rust core and the UI.

---

### 日本語

NOTHは、AIが従う「指示書（ワークフロー）」をノードでつくるエディタです。保存したJSONをAIが読み、その流れどおりに作業します。
実行ボタンを押すと、信号の流れをシミュレーションで確認できます。AIの作業が始まるわけではありません。
MCPサーバーは、インストールした各ユーザーのPC上だけで動きます。

1. [`installer/NOTH_1.0.0_x64-setup.exe`](installer/NOTH_1.0.0_x64-setup.exe) を実行してインストールします。
2. 「ファイル → AIと接続（MCP）」からパスをコピーし、AIクライアントに登録します。
3. UIは英語・日本語・中国語に対応しています（設定 → 言語）。
4. 「■停止」の横の **Decisions model → インストール**（約2.5GB）で、パソコン内で動く判断モデルが入り、ノード一覧に **Decisions AI**（判断／ルーター）が増えます。インストール後は ON/OFF スイッチになります。
5. **Local LLM → モデルを追加** で、メモリ（RAM）と VRAM（なしも可）を入力し、合うモデルを選んでインストールします（GPU は Vulkan / CUDA）。複数入れられ、削除は ⚙設定です。ノード一覧に **LLM** が増えます。
6. 実行ノードのチャットボタンで右に**実行チャット**が開きます。送った文章とファイルでフローが動き、LLM ノードの推論がその場で流れ、**出力**ノードの結果がチャットに出ます。添付したファイルもチャットに表示されます。
7. **モデルを追加 → 画像生成** で画像モデルを入れると、ノード一覧の Local AI に **画像生成** が増えます。縦横比・画質（720p / 1080p / 2K / 4K）・枚数・形式などを選べ、できた画像は実行チャットで大きく見たりダウンロードしたりできます。
8. 画面下の **NOTH Chat** で、パソコン内の LLM にフローの確認や編集を頼めます（フロー読み／書きは ON/OFF 可、変更は Ctrl+Z で戻せます）。

詳しくは [manual.md](manual.md) を参照してください。
