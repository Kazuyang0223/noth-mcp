# NOTH Manual (v1.0)

NOTH is a node editor for **AI workflows**. You lay out what an AI should do as nodes connected by signal edges,
and save the result as a JSON file. That file is the instruction sheet: an AI reads it (directly, or through the
bundled MCP server) and follows the flow. The **Run** button simulates the flow, with signals moving along the
edges and nodes lighting up, so you can check the logic before an AI uses it. It does not start any AI work.

- [1. Install](#1-install)
- [2. Connect your AI](#2-connect-your-ai)
- [3. Editing](#3-editing)
- [4. Nodes](#4-nodes)
- [5. Signals and edges](#5-signals-and-edges)
- [6. Simulation](#6-simulation)
- [7. Files](#7-files)
- [8. MCP tool reference](#8-mcp-tool-reference)
- [9. The saved JSON](#9-the-saved-json)
- [10. Troubleshooting](#10-troubleshooting)

## 1. Install

Run `installer/NOTH_1.0.0_x64-setup.exe` (Windows x64). It installs for the current user, without admin rights,
into `%LOCALAPPDATA%\NOTH\`:

- `NOTH.exe`: the editor
- `noth-mcp.exe`: the MCP server your AI client starts

Both work on your PC only.

## 2. Connect your AI

Open **File → Connect an AI (MCP)** and copy the path or command shown there.

- **Claude Code:** `claude mcp add --scope user noth -- "<path to noth-mcp.exe>"`
- **Claude Desktop:** add `{ "mcpServers": { "noth": { "command": "<path>" } } }` to `claude_desktop_config.json`.

By default the AI works on **what NOTH has open**. It reads the screen exactly as you see it, including unsaved
edits and the nodes you selected, so you can say "check the flow I drew" or "fix the selected node". While NOTH is
open, the AI's edits are applied to the screen as **unsaved** changes and flash purple: undo them with Ctrl+Z, and
save when you are happy. When NOTH is closed, the AI edits the file directly.

The ready-made Claude Code agent `agents/noth-workflow.md` builds and edits workflows for you. Copy it to
`%USERPROFILE%\.claude\agents\`.

## 3. Editing

| Do | How |
|---|---|
| Add a node | Drag it from the palette on the left |
| Connect | Drag from an output port (right) to an input port (left). Ports that cannot connect refuse the edge |
| Select | Click, or **left-drag on empty space** for a box selection. Ctrl-click adds to the selection. Pan with right- or middle-drag, zoom with the wheel |
| Copy / paste | **Ctrl+C** copies the selected nodes (with the edges between them). **Ctrl+V** pastes them at the mouse |
| Delete | **Delete** / **Backspace**, or right-click → Delete. A node's edges are deleted with it |
| Add a port | **＋ in** / **out ＋** at the bottom of a node (where the node kind allows it) |
| Remove a port | Right-click the port → Remove port, or use ✕ in the panel |
| Bend an edge | **Right-drag** the edge to add a bend point, right-drag a bend point to move it, double-click it to remove it |
| Edge color | Right-click the edge, or select it and pick a color in the panel |
| Undo / Redo | Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) |
| Edit details | Click a node to select it, then **click it again** to open its panel (also for edges and frames). Drag the panel header to move it; double-click the header to reset its position |

## 4. Nodes

| Node | Ports | Behaviour |
|---|---|---|
| **Run** ▶ | out (Signal or ON/OFF) | Click ▶ to send its value (or ON). Every flow starts here |
| **Task** ▭ | `enable` and `done` on top; in / out (any number) | A piece of AI work, written in **Do** (shown in its details panel, not on the node). Inside, it has the same wiring board as a Decision: in **Match** mode, result values on the left are wired to the outputs that should fire (drag ● to ●, click a wire to remove it); in **ALL** mode every output is wired. Click the **ALL ⇄ / Match ⇄** chip to switch. It starts when a signal arrives, and sends to its outputs when finished. With several inputs, any one of them starts it; put an AND in front to wait for all of them |
| | Outputs: **ALL** | Sends to every output |
| | Outputs: **Match** | Each output has a **when** list (for example `ok, yes`). Only outputs whose list matches the received value fire. An output's **send** value replaces the value that is passed on |
| | `enable` | ON enables the task and OFF disables it (shown grey; signals that arrive are dropped). When unconnected, the task is always enabled |
| | `done` | Sends one ON when the task finishes |
| **Decision** ◇ | `enable` / `done` on top; in; `else` + outputs | A router with a wiring board inside. Left: the input values it recognises (**＋ value** adds one; double-click to rename; right-click to remove). Right: its outputs, `else` on top (double-click to set the value an output sends). Drag from a value's ● to an output's ● (or the other way) to connect them; click a wire to remove it. Every connected output fires; with no match the value goes to `else`. Like a task it can be turned off with `enable`, and `done` sends ON after it routes |
| **AND / OR** | 2+ inputs (add more), 1 output | With only Signal inputs, AND fires once every input has arrived and OR passes each arrival on. As soon as any input is ON/OFF, they are logic gates (signal and ON/OFF inputs may be mixed) |
| **NOT / XOR / NOR / NAND / XNOR** | Signal or ON/OFF in, ON/OFF out | Logic gates. An arriving value counts as a momentary ON; OFF / false / 0 / empty count as OFF |
| **Gate** ⧖ | in (any), `open` (ON/OFF); out | Holds the latest value it receives (shown orange) and passes it on when `open` gets ON |
| **To value** ◉ | ON/OFF in, Signal out | Sends its value each time an ON arrives (the reverse of To ON) |
| **To ON** ⌁ | Signal in, ON/OFF out | Turns any value into a single ON pulse |
| **Memory** ◫ | ON/OFF in and out | Each ON flips it between ON and OFF, and it holds the result. Use it to remember a state |
| **Frame** ⬚ | — | A named area (e.g. Frontend / Backend) with a note for the AI. Nodes that fit completely inside belong to it. Drag its title to move it with its nodes. Drag any edge of its border (or a corner) to resize it. Deleting a frame keeps its nodes |
| **Decisions AI** ◈ | `enable` / `done` on top; in; answers | Shown in the palette once the **Decisions model** is installed. Asks the local model **Question** about the received value (English only). **True/False**: write when the answer is true and when it is false; P(true) ≥ **Threshold** (default 80%) sends the value to `true`, otherwise to `false`. **Router**: 2–10 options, each with a name and a "choose when" text; the most likely option gets the value. The value is passed on unchanged, then `done` sends ON. The details panel has a **Try it** box that shows the probability of each answer |
| **LLM** | `enable` / `done` on top; in; out | Shown once a Local LLM is installed. During ▶ Run the chosen local model follows **Instructions** with the received value and any attached files (images only for vision models), then sends its answer on `out` and ON on `done`. Reasoning ON/OFF appears for models that support it; the reasoning streams into the run chat while it works. With the Local LLM OFF or missing, the value passes through unchanged |
| **Gen Image** | `enable` / `done` on top; in; out | Shown once an image model is installed. During ▶ Run the chosen image model draws from **Instructions** plus the received value. **Aspect ratio** (8 choices), **Quality** 720p / 1080p / 2K (Qwen-Image 2.1 only) / 4K (drawn at a quarter size, then enlarged ×4 by the upscaler, about 64 MB, installed the first time), **Images** 1–4, **Format** PNG / JPG / WebP (+ quality), **Seed** random or fixed, **Avoid** (models that use it), **Use attached image** (redraw from the first image that arrives, with a strength), and **Advanced** steps / guidance. The images go out on `out` (an LLM that can see images can look at them); an Output node shows them in the run chat. With no image model, it passes a short note instead |
| **Output** ▣ | in (any) | Shows the latest value it received (large, with a count) and posts it to the open run chat. ■ Stop clears it |
| **Stop** ■ | in (any) | Ends and resets the simulation. Click ■ to stop by hand |

## 5. Signals and edges

- A value can be text, a number, or ON/OFF. Matching ignores case and surrounding spaces. `ON` = `true` and
  `OFF` = `false`, and `1` matches `1.0`.
- **Signal edges** (purple, solid) carry any value. **ON/OFF edges** (cyan, dashed) carry ON/OFF only. Port dots
  show their type in the same colors; grey dots accept either.
- An **ON is a one-time pulse**: it is ON only at the moment it arrives. Two pulses pass an AND only if they arrive
  together. A Memory output stays ON or OFF until it changes, so "let this pulse through only while the Memory is
  ON" is simply `Memory → AND ← pulse`.
- Loops are allowed: a signal may go back to an earlier node.

## 6. Simulation

- Click ▶ on any Run node. Signals move along the edges as glowing dots in the edge's color.
- Node colors: **white** idle, **glowing purple** working, **yellow-green** done, **grey** disabled. ON/OFF nodes
  glow cyan while ON.
- Where the real result is unknown, the branch is chosen at random. For example, a Match task that received no
  value picks a random output and sends one of its `when` values.
- **■ Stop** (title bar, or a Stop node) resets everything. Use the **speed** buttons (0.5× to 4×) to change the
  pace. **Repeat** re-runs automatically when everything has gone quiet.
- If a loop multiplies signals (more than 500 per simulated second), the simulation pauses and tells you. Press
  Stop to reset.
- The simulation never changes the file.

### Local LLM

- **Local LLM → Add model** asks for this PC's RAM and VRAM (pre-filled; choose "None" without a GPU). With a GPU, choose **CUDA** (NVIDIA, fastest) or **Vulkan** (any GPU). The list shows each model's download size, memory use, abilities (images, reasoning, tools) and whether it fits in VRAM (fast), fits in RAM, or is too big; the two best fits are marked Recommended. Nothing downloads until you confirm the model and size.
- Models: Qwen3.5 4B / 9B, Gemma 4 E4B / 12B / 26B A4B, Ministral 3 14B, Qwen3.6 27B / 35B A3B. Several can be installed; remove them and switch CPU / Vulkan / CUDA in ⚙ Settings.
- **Image models:** Add model → **Gen Image** lists FLUX.2 klein 4B (fits about 8 GB), Z-Image Turbo (about 16 GB) and Qwen-Image 2.1 (about 32 GB) with size and memory; one is marked Recommended. The first one also downloads the image runtime (stable-diffusion.cpp; with CUDA it reuses the LLM's CUDA files when present). Remove them and switch Gen Image OFF in ⚙ Settings. Generated images are kept in a temporary folder that is emptied when NOTH starts and closes; download what you want to keep.
- **One model at a time:** the Decisions model, LLM nodes, Gen Image nodes and NOTH Chat share one queue. The model process starts when needed and stops as soon as nothing is waiting.

### Run chat and NOTH Chat

- A Run node can have **files** (details panel). Click the chat button on a Run node to open the **run chat** on the right: what you send (text and files) starts that Run node, LLM nodes' reasoning streams in while they work, and what **Output** nodes show appears in the chat. ▶ in the chat runs it with the node's own value and files.
- **NOTH Chat** (bottom bar; click to open, drag the top edge to resize) talks with a Local LLM. Switch **Read flow** / **Edit flow** ON or OFF; its edits land on the screen unsaved and Ctrl+Z undoes them. Attach files with the clip button. With reasoning ON, the reasoning streams in while it is written, then folds above the answer.

### Decisions model

- Next to **■ Stop** is **Decisions model [Install]**. Install downloads about 2.5 GB (llama.cpp and the Qwen3-4B-Instruct model, checked by SHA-256) into `%APPDATA%NOTHmodel`. It runs on this PC, needs no GPU, and uses about 4.5 GB of RAM while it is loaded.
- After install the button becomes an **ON/OFF** switch. OFF stops the model; Decisions AI nodes then pick at random. **Remove model** is in ⚙ Settings.
- During ▶ Run a Decisions AI node shows orange while it waits its turn and purple while the model answers. Questions go one at a time, in order. A first answer takes a few seconds while the model loads; it is unloaded after 1 minute without questions.
- An AI that follows the saved workflow does not use this model: it reads the question and criteria and decides itself.

## 7. Files

- Workflows are plain `.json` files saved wherever you like. Anything that is not valid NOTH JSON is rejected
  with an error, and the open workflow stays unchanged.
- **File → New / Open… / Save (Ctrl+S) / Save As… (Ctrl+Shift+S)**. The dropdown next to it lists the **5 most
  recent** files.
- `●` next to the name means there are unsaved changes. Closing the window or switching files with unsaved changes
  asks **Yes / No / Cancel**.
- Only the workflow is saved. There is no history. A new, unsaved workflow is kept in
  `%APPDATA%\NOTH\untitled\` until you save it or discard it.

## 8. MCP tool reference

| Tool | Arguments | Result |
|---|---|---|
| `file` | `op:"cur"` | `{path, name}` of the target file (the file open in NOTH, unless the AI picked another) |
| | `op:"open", path` | Targets an existing workflow file (and makes it current) |
| | `op:"new", path?, name?` | Creates a workflow (untitled if `path` is omitted) |
| | `op:"recent"` | The 5 most recent files |
| `get` | — | What NOTH shows now (unsaved edits included) with `screen: {path, unsaved, selected}`; the file when NOTH is closed. Without `howToFollow`, `pos`, `color` or `via` |
| | `as:"check"` | `{issues:[{level, node, msg}], ok}`: likely mistakes (no run node, unreachable nodes, tasks without instructions, decision values not wired, outputs leading nowhere…) |
| | `id` | `{node, edges}` for one node |
| | `as:"steps"` | `{steps, how}`: a numbered top-down reading of the flow, plus the how-to-follow text |
| `put` | `nodes[]`, `edges[]` | Add or update (all or nothing). A new node: `{ref, kind?, title, do, mode, in, out, rules, value, pos, after:[ref\|id]}`, where kind defaults to `task`, and `after` adds a signal edge from that node's first output. Update: `{id, …fields}`. A new edge: `{from:[node\|ref, port], to:[node\|ref, port], color?}`. Update an edge: `{id, color?, via?}`. Returns `{ids:{ref:id}}` |
| `del` | `ids` (string or array) | Deletes nodes, edges or ports (`"n3.o2"`), plus the edges attached to them. Returns `{removed}` |

Errors come back as `{"err":"…"}`. Misspelled fields are rejected too, so typos don't go unnoticed.

## 9. The saved JSON

```json
{
  "noth": 2,
  "name": "Release",
  "howToFollow": "This is a NOTH workflow: instructions for an AI. …",
  "nodes": [
    {"id":"n1","kind":"run","title":"Start","out":[{"id":"o1","type":"sig"}]},
    {"id":"n2","kind":"task","title":"Build","do":"cargo build --release","mode":"match",
     "in":[{"id":"i1","type":"sig"},{"id":"en","type":"bool","name":"enable"}],
     "out":[{"id":"o1","type":"sig","when":["ok"]},{"id":"o2","type":"sig","when":["fail"]},{"id":"done","type":"bool","name":"done"}]}
  ],
  "edges": [{"id":"e1","from":["n1","o1"],"to":["n2","i1"],"type":"sig"}]
}
```

`howToFollow` is rewritten on every save. It explains each node kind to the AI. `pos`, `color` and `via` are for
display only.

## 10. Troubleshooting

- **The AI changes something else.** Ask it to run `file {op:"cur"}`. It targets the file open in NOTH unless it
  opened another one.
- **An edge won't connect.** Signal ports and ON/OFF ports can't be joined, and an AND/OR that already has one
  kind of edge refuses the other.
- **The simulation paused by itself.** A loop produced too many signals. Press Stop.

---

# NOTH マニュアル（日本語・v1.0）

NOTHは、AIが従う**ワークフロー（指示書）**をノードとエッジで組み立てるエディタです。保存したJSONファイルが、そのままAIへの指示書になります。
AIはファイルを直接読むか、同梱のMCPサーバー経由で読み、その流れどおりに作業します。
**実行**ボタンを押すと、信号がエッジを流れる様子をシミュレーションで確認できます。AIの作業が始まるわけではありません。

## 1. インストール

`installer/NOTH_1.0.0_x64-setup.exe` を実行します。管理者権限は要りません。`%LOCALAPPDATA%\NOTH\` に次の2つが入ります。

- `NOTH.exe`：エディタ本体
- `noth-mcp.exe`：AIクライアントが起動するMCPサーバー

どちらも、あなたのPCの中だけで動きます。

## 2. AIと接続する

**ファイル → AIと接続（MCP）** を開き、表示されるパスやコマンドをコピーします。

- **Claude Code：** `claude mcp add --scope user noth -- "<noth-mcp.exe のパス>"`
- **Claude Desktop：** `claude_desktop_config.json` に `{ "mcpServers": { "noth": { "command": "<パス>" } } }` を追加します。

AIは、ふだんは**NOTHで開いている画面**を読みます。未保存の編集や選択中のノードも含めて、あなたが見ているとおりに読めるので、「描いたフローに不具合がないか確認して」「選んだノードを直して」と頼めます。NOTHを開いている間のAIの修正は**未保存の変更**として画面に入り、紫に光ります。Ctrl+Zで戻せて、保存するかはあなたが決めます（NOTHを閉じているときはファイルを直接編集します）。
あなたに未保存の編集があっても、両方の変更がマージされます。同じノードの同じ項目を両方が変えていた場合は、AIの値が優先されます。
AIが削除したノードは消えます。

Claude Code用のエージェント `agents/noth-workflow.md` を使うと、ワークフローの作成や修正を任せられます。`%USERPROFILE%\.claude\agents\` にコピーしてください。

## 3. 編集

| 操作 | 方法 |
|---|---|
| ノードを追加 | 左のパレットからドラッグ |
| 接続 | 出力ポート（右）から入力ポート（左）へドラッグします。つなげない組み合わせは受け付けません |
| 選択 | クリック、または**何もない所を左ドラッグ**で範囲選択。Ctrl+クリックで追加選択。画面の移動は右／中ドラッグ |
| コピー／貼り付け | **Ctrl+C** で選択中のノード（間のエッジも）をコピー、**Ctrl+V** でマウスの位置に貼り付け |
| 削除 | **Delete**／**Backspace**、または右クリック→削除。ノードを消すと、つながったエッジも消えます |
| ポートを追加 | ノード下部の **＋ 入力**／**出力 ＋**（ノードの種類によります） |
| ポートを削除 | ポートを右クリック→ポートを削除、またはパネルの ✕ |
| エッジを曲げる | エッジを**右ドラッグ**で曲がり点を追加、曲がり点を右ドラッグで移動、ダブルクリックで削除 |
| エッジの色 | エッジを右クリック、または選択してパネルで色を選ぶ |
| 元に戻す／やり直し | Ctrl+Z ／ Ctrl+Y |
| 詳細を編集 | ノードをクリックで選択し、**もう一度クリック**するとパネルが開きます（エッジ・枠も同じ）。見出しをドラッグで移動、ダブルクリックで元の位置に戻ります |

## 4. ノード

| ノード | 働き |
|---|---|
| **実行** ▶ | ▶を押すと値（またはON）を送ります。フローの起点です |
| **タスク** ▭ | AIの作業1つ。**作業内容**に書きます。作業内容はノード上には出さず、詳細パネルで表示します。ノードの中は Decisions と同じ配線盤です。「条件一致」では左の結果の値を出力へ線でつなぎ（●から●へドラッグ、線をクリックで削除）、「ALL」ではすべての出力につながります。「ALL ⇄／条件一致 ⇄」ボタンで切り替えます。信号が届くと始まり、終わると出力へ送ります。入力が複数ある場合は、どれか1つ届けば始まります（全部そろうのを待つなら手前にANDを置きます） |
| 　出力 **ALL** | すべての出力へ送ります |
| 　出力 **条件一致** | 各出力の**条件**（例：`ok, yes`）が、受けた値に合う出力だけへ送ります。**送る値**を設定すると、その値を送ります |
| 　`有効化` | ONで有効、OFFで無効になります（灰色になり、届いた信号は捨てます）。未接続なら常に有効です |
| 　`完了` | 終了時にONを1回送ります |
| **Decisions** ◇ | ルーター。上段に有効化（OFFで止まる）と完了（振り分け後にON）があります。ノードの中に配線盤があります。左が「入力の値」（**＋ 入力値**で追加、ダブルクリックで名前変更、右クリックで削除）、右が出力（「それ以外」が一番上。ダブルクリックで出力する値を設定）。値の●から出力の●へドラッグすると接続、線をクリックすると削除します |
| **AND / OR** | 入力がすべて信号なら、ANDは全入力がそろうと1回発火し、ORは届いた信号をそのまま通します。ON/OFFの入力が1つでもあれば論理ゲートになります（信号とON/OFFは混在可） |
| **NOT / XOR / NOR / NAND / XNOR** | 論理ゲート。信号もON/OFFも入力できます。値が届いたらON（OFF / false / 0 / 空 はOFF） |
| **ゲート** ⧖ | 届いた最新の値をためておき（オレンジ表示）、「開く」入力にONが来たときに出力します |
| **入力化** ◉ | ONが届くたびに、設定した値を出力します（ON化の逆） |
| **ON化** ⌁ | どんな値もONパルス1回に変換します |
| **メモリ** ◫ | ONを受けるたびにON/OFFを切り替え、その状態を保持します |
| **枠** ⬚ | 名前の付いた範囲（例：フロントエンド／バックエンド）。AI向けの説明も書けます。枠の中にすっぽり入ったノードがその枠に属します。見出しをドラッグすると中のノードごと移動、枠線（辺でも角でも）をドラッグで大きさ変更。枠を消してもノードは残ります |
| **Decisions AI** ◈ | Decisions model をインストールすると一覧に出ます。届いた値について、パソコン内のモデルに**質問**します（英語のみ）。**判断**：Yes の条件と No の条件を書きます。Yes の確率が**しきい値**（初期値80%）以上なら `yes`、それ以外は `no` へ送ります。**ルーター**：名前と「選ぶ条件」を持つ選択肢を2〜10個作ります。一番確率が高い選択肢へ送ります。値はそのまま次へ渡し、そのあと `完了` が ON を送ります。詳細パネルの**テスト**欄で、答えごとの確率を確認できます |
| **LLM** | Local LLM をインストールすると一覧に出ます。▶実行中、選んだモデルが届いた値（と添付ファイル。画像は画像対応モデルのみ）で**作業内容**どおりに作業し、答えを出力へ送り、`完了` で ON を送ります。推論 ON/OFF は対応モデルのみ表示。推論は作業中に実行チャットへ流れます。LLM が OFF・未インストールのときは値をそのまま渡します |
| **画像生成** | 画像モデルをインストールすると一覧に出ます。▶実行中、選んだモデルが**作業内容**と届いた値から画像を作ります。**縦横比**（8種類）、**画質** 720p／1080p／2K（Qwen-Image 2.1 のみ）／4K（4分の1の大きさで描いて拡大モデルで4倍。拡大モデル約64MBは初回に入れます）、**枚数** 1〜4、**形式** PNG／JPG／WebP（＋画質）、**シード**（毎回ちがう／固定）、**描かせたくないもの**（対応モデルのみ）、**添付画像を使う**（届いた最初の画像を元に描き直す・強さ）、**詳しい設定**（ステップ数・文章に従う強さ）。画像は出力へ送られ（画像が分かる LLM は見られます）、出力ノードにつなぐと実行チャットに出ます。画像モデルがないときは短いメモを渡します |
| **出力** ▣ | 届いた最新の値を大きく表示し（回数付き）、開いている実行チャットにも出します。■停止で消えます |
| **停止** ■ | シミュレーションを終了し、初期化します（■を押しても止まります） |

## 5. 信号とエッジ

- 値は文字・数値・ON/OFFのどれかです。照合は大文字小文字と前後の空白を区別しません。`ON`＝`true`、`OFF`＝`false` です。
- **信号エッジ**（紫・実線）はどんな値でも運びます。**ON/OFFエッジ**（水色・点線）はON/OFFだけを運びます。
- **ONは一瞬のパルス**で、残りません。ANDは、2つのパルスが同時に届いたときだけ通ります。メモリの出力は、変わるまで保持されます。
  「メモリがONの間だけパルスを通す」は `メモリ → AND ← パルス` と組めば実現できます。
- ループ（前のノードへ戻る流れ）も作れます。

## 6. シミュレーション

- 実行ノードの▶を押すと、信号が光の点になってエッジの上を流れます。
- ノードの色の意味は次のとおりです。ON/OFF系のノードは、ONの間だけ水色に光ります。
  - 白：待機中
  - 紫に光る：作業中
  - 黄緑：完了
  - 灰色：無効
- 実際の結果が分からない分岐は、ランダムに進みます。
- **■停止**（タイトルバーまたは停止ノード）で初期化します。速度は0.5×〜4×で変えられます。
  **繰り返し**をオンにすると、信号が止まるたびに自動で再実行します。
- 信号が増え続けるループ（1秒あたり500を超える）を検知すると、シミュレーションを一時停止して知らせます。
- シミュレーションがファイルを変えることはありません。

### Local LLM

- **Local LLM → モデルを追加** で、このパソコンのメモリ（RAM）と VRAM を入力します（自動で入ります。GPU がなければ「なし」）。GPU があれば **CUDA**（NVIDIA・一番速い）か **Vulkan**（どの GPU でも）を選びます。一覧には各モデルのダウンロード量・使用メモリ・できること（画像・推論・ツール）・「VRAM に入る（速い）／RAM に入る／大きすぎる」が出て、合う上位2つに「おすすめ」が付きます。モデルと容量を確認するまでダウンロードはしません。
- モデル：Qwen3.5 4B / 9B、Gemma 4 E4B / 12B / 26B A4B、Ministral 3 14B、Qwen3.6 27B / 35B A3B。複数入れられ、削除と CPU / Vulkan / CUDA の切り替えは ⚙設定です。
- **画像モデル**：モデルを追加 → **画像生成** に FLUX.2 klein 4B（約8GB向け）、Z-Image Turbo（約16GB向け）、Qwen-Image 2.1（約32GB向け）が、サイズと使用メモリつきで出ます（おすすめは1つ）。最初の1つは画像生成の本体（stable-diffusion.cpp）も入れます。CUDA なら LLM 用に入っている部品を使い回します。削除と ON/OFF は ⚙設定。作った画像は一時フォルダに置かれ、NOTH の起動時と終了時に消えます。残したい画像はダウンロードしてください。
- **モデルは同時に1つだけ**：Decisions model・LLM ノード・画像生成ノード・NOTH Chat は1本の順番待ちを共有します。必要なときに起動し、待ちがなくなるとすぐ止まります。

### 実行チャットと NOTH Chat

- 実行ノードには詳細パネルで**ファイル**を添付できます。実行ノードのチャットボタンで右に**実行チャット**が開き、送った文章とファイルでその実行ノードが動きます。LLM ノードの推論はその場でチャットに流れ、**出力**ノードの結果がチャットに出ます。チャットの ▶ はノード自身の値とファイルで実行します。
- 画面下の **NOTH Chat**（クリックで開く、上の縁をドラッグで高さ変更）は、パソコン内の LLM と話せます。**フロー読み／フロー書き**を ON/OFF でき、変更は未保存で反映され Ctrl+Z で戻せます。クリップのボタンでファイル添付、推論 ON なら書いている途中から推論が流れ、終わると答えの上に折りたたまれます。

### Decisions model

- 「■停止」の横に **Decisions model［インストール］** があります。押すと約2.5GB（llama.cpp と Qwen3-4B-Instruct モデル。SHA-256 で確認）を `%APPDATA%NOTHmodel` にダウンロードします。GPU は不要で、動いている間は約4.5GBのメモリを使います。
- インストール後はボタンが **ON/OFF** スイッチに変わります。OFF にするとモデルが止まり、Decisions AI はランダムで振り分けます。**モデルを削除**は ⚙設定にあります。
- ▶実行中、Decisions AI は順番待ちの間はオレンジ、モデルが考えている間は紫に光ります。質問は1件ずつ順番に処理します。最初の1回はモデルの読み込みで数秒かかり、1分間質問がないと自動で止まります。
- 保存した指示書に従うAIは、このモデルを使いません。質問と条件を読んで自分で判断します。

## 7. ファイル

- ワークフローは、好きな場所に保存する普通の `.json` ファイルです。NOTH用として正しくないJSONはエラーになり、読み込みません。
- **ファイル → 新規／開く…／上書き保存（Ctrl+S）／名前を付けて保存…（Ctrl+Shift+S）**。隣のドロップダウンには、**直近5件**のファイルが並びます。
- 名前の横の `●` は、未保存の変更があるという印です。未保存のまま閉じる、または別のファイルに切り替えようとすると、**はい／いいえ／キャンセル**を確認します。
- ファイルに保存されるのはワークフローだけで、履歴は残りません。

## 8. MCPツール

英語版の表を参照してください。ツールは `file`、`get`、`put`、`del` の4つです。
`get {as:"steps"}` を使うと、AI向けに番号付きの手順として読めます。
