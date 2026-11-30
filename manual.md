# NOTH Manual

NOTH shows what your AI is planning and doing as a live node graph. The AI does the work; NOTH shows it.
Everything runs locally on your PC: the AI talks to the bundled MCP server (`noth-mcp.exe`), which writes
plain JSON files that the NOTH app watches. Nothing is sent to any server.

*(日本語版は下にあります / Japanese below)*

---

## 1. Install

1. Download `installer/NOTH_0.1.0_x64-setup.exe` from this repository.
2. Run it. It installs for the current user (no admin rights) into `%LOCALAPPDATA%\NOTH\`, with
   `NOTH.exe` and `noth-mcp.exe` side by side.
3. Start **NOTH** from the Start menu.

Windows SmartScreen may warn because the installer isn't code-signed. Choose **More info → Run anyway**
if you trust the source.

Your data lives in `%APPDATA%\NOTH\projects\<project>\`:

| File | What it is |
|---|---|
| `graph.json` | Current graph (rebuilt from the log if it is ever damaged) |
| `log.jsonl` | Every change, one JSON line each. This is the source of truth and the history. |
| `meta.json` | Project name |

## 2. Connect your AI

Open **⋯ → Connect an AI (MCP)** in NOTH. It shows the exact path of `noth-mcp.exe` and ready-to-copy setup.

**Claude Code** (run in a terminal):

```powershell
claude mcp add noth -- "C:\Users\<you>\AppData\Local\NOTH\noth-mcp.exe"
```

**Claude Desktop**: add this to `claude_desktop_config.json` and restart Claude Desktop:

```json
{ "mcpServers": { "noth": { "command": "C:\\Users\\<you>\\AppData\\Local\\NOTH\\noth-mcp.exe" } } }
```

Any other MCP client that can launch a local stdio server works the same way.

Then ask your AI something like *"Plan this task in NOTH and keep it updated as you work."*

## 3. Reading the screen

```
 NOTH  [project ▾]  (2 drift)               Follow AI (●)  ⟲ History  ⋯  ⚙
┌──────┐
│ Task │          [ Plan ]            ← yellow-green: done
│Branch│        ┌───┴───┐
│ AND  │   [Implement] [Verify]       ← glowing purple: AI is working on it
│ OR   │        └───┬───┘
└──────┘          (AND)
                [Release] •next       ← "next": all inputs done, ready to start
```

| Color | Status | Meaning |
|---|---|---|
| White | `todo` | Not started |
| Glowing purple | `run` | In progress |
| Yellow-green | `done` | Finished |
| Red | `err` | Error (the message is shown on the node) |
| Orange | `ask` | Needs your decision or answer |
| Grey | `off` | Disabled |

Badges on a node:

| Badge | Meaning |
|---|---|
| next | Ready: every live input is done |
| paused | Stopped by a stop command or stop edge; won't become ready until started again |
| Off-plan | Started or finished before its inputs were done |
| Added | Added after the last commit (not part of the agreed plan) |
| Rework | Went back from done/error to working/to do |
| Revived | Was disabled, then turned back on |

The **drift** count in the title bar is the number of open drift badges. A **commit** accepts the current
graph as the new plan and clears every drift badge except *Off-plan*.

### Node kinds

- **Task**: a unit of work.
- **Branch**: a decision with any number of outputs. When its inputs are done it turns orange (user decides)
  or purple (AI decides). Choosing an output disables every path that only the other outputs lead to.
  Choosing again revives the old path; branches on the revived path forget their old choice and need a
  decision again.
- **AND**: becomes done when all its live (non-disabled) inputs are done.
- **OR**: becomes done when any live input is done.

### Edges

| Kind | Look | Effect |
|---|---|---|
| flow | solid | normal order (top → bottom). Flow edges cannot form a loop. |
| start | dashed purple | when the source finishes, the target starts |
| stop | dashed red | when the source finishes, the target is paused |

Right-click an edge to change its kind, give it a label (shown on branch choice buttons), or disable it.

## 4. Working in the app

- **Add a node**: drag Task / Branch / AND / OR from the left palette onto the canvas.
- **Connect**: drag from a node's bottom handle to another node's top handle.
- **Edit**: click a node. The detail panel edits title, memo, status, result, tags and files. Drag its header
  to move it anywhere; double-click the header to put it back at the bottom center.
  Text saves when you leave the field or press Enter (single-line fields). Escape cancels the edit. If the AI
  changes the same node while you are typing, your text is kept.
- **Right-click a node**: Start / Stop, Mark done, Mark error, Disable / Enable.
- **Answer the AI**: orange nodes show the question. Type the answer in the panel and press Send.
- **Choose a path**: on an orange branch, click one of its choice buttons.
- **Attach files**: drop files from Explorer onto a node. Only the file paths are stored. Clicking a file shows it
  in Explorer.
- **Nodes can't be deleted.** Disable them instead. Everything stays in the history.
- **Follow AI** (title bar switch): jumps to the node the AI just started, and to the project the AI is writing to.

### History

**⟲ History** lists commits and every change. Click a commit (or any change) to view the graph as it was at that
moment, read-only. Nodes added since then are outlined in purple and changed nodes in dashed white. Click
**Back to live** to return. You can commit from here too.

### Import / Export

**⋯ → Export JSON** saves a whole project (graph + full history) as one JSON file. **⋯ → Import JSON** loads
such a file as a **new** project. Files that aren't valid NOTH JSON are rejected with an error.

### Settings (⚙)

Follow AI, Animations (pulse of the working node), Language (English / 日本語 / 中文), Connect an AI.

## 5. MCP tool reference

All input and output is compact JSON. Errors come back as `{"err":"…"}`. Node ids look like `n1`, edge ids like `e1`.

| Tool | Arguments | Result |
|---|---|---|
| `proj` | `op: "ls" \| "new" \| "use"`, `name` | `ls`: `[{id,name}]`; `new`/`use`: `{id}` |
| `get` | none | `{seq, nodes, edges, ready, drift}` |
| `get` | `id` | one node |
| `get` | `since` (seq) | `{seq, ev:[…]}`: changes after that point, including the user's edits and answers |
| `put` | `nodes[]`, `edges[]` | `{map, seq}`: creates or updates. New nodes use `ref` and link with `after:[ref\|id]` |
| `set` | `id, s, result, err, pct, title, body, tags, files, …` | `{seq}` |
| `set` | `items: [{id, s, …}, …]` | `{seq}`: several updates at once |
| `start` | `id: "n3"` or `["n3","n4"]` | `{seq}`: task → running, clears paused |
| `stop` | `id: "n3"` or `["n3","n4"]` | `{seq}`: task → paused (running goes back to to-do) |
| `pick` | `id` (branch), `to: id \| [ids]` | `{seq}` |
| `ask` | `id, q, wait?` | turns the node orange with a question; with `wait` (seconds, max 300) it waits for the answer: `{a}` |
| `commit` | `m` | `{c, seq}`: checkpoint; clears drift badges |

Node fields for `put`: `k: task|branch|and|or`, `title`, `body`, `s: todo|run|done|err|ask|off`,
`mode: user|ai` (branches), `result`, `err`, `pct` (0–100), `tags`, `files`.
Edge fields: `from`, `to`, `k: flow|start|stop`, `on`, `label`. Nothing can be deleted.

Typical AI session:

```json
{"tool":"put","args":{"nodes":[
  {"ref":"p","title":"Plan"},
  {"ref":"i","title":"Implement","after":["p"]},
  {"ref":"v","title":"Verify","after":["p"]},
  {"ref":"g","k":"and","after":["i","v"]},
  {"ref":"r","title":"Release","after":["g"]}]}}
{"tool":"commit","args":{"m":"Initial plan"}}
{"tool":"start","args":{"id":"n1"}}
{"tool":"set","args":{"id":"n1","s":"done","result":"Plan approved"}}
{"tool":"start","args":{"id":["n2","n3"]}}
{"tool":"ask","args":{"id":"n2","q":"Use refresh tokens?","wait":120}}
```

If no project is selected, the first call uses (and if needed creates) the project `default`, which is also the
project the app opens first.

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| The AI can't find the tools | Check the path in the MCP setup and restart the AI client. |
| The app doesn't change when the AI writes | Make sure the AI and the app use the same project (project menu), or turn on Follow AI. |
| A project looks wrong after a crash | Restart NOTH. `graph.json` is rebuilt from `log.jsonl` automatically. |
| Import says "graph does not match its log" | The file was edited by hand or comes from a different version. |

---

# NOTH マニュアル（日本語）

NOTHは、AIが何を計画し、今どこまで進んでいるかをノードグラフでリアルタイムに表示するアプリです。作業するのはAIで、NOTHはそれを見える化します。
すべてあなたのPCの中だけで動きます。AIは同梱のMCPサーバー（`noth-mcp.exe`）に書き込み、NOTHアプリはそのJSONファイルを監視して表示します。外部サーバーには何も送りません。

## 1. インストール

1. このリポジトリの `installer/NOTH_0.1.0_x64-setup.exe` をダウンロードします。
2. 実行すると、現在のユーザー用に `%LOCALAPPDATA%\NOTH\` へインストールされます（管理者権限は不要）。`NOTH.exe` と `noth-mcp.exe` が同じフォルダに入ります。
3. スタートメニューから **NOTH** を起動します。

署名されていないため、SmartScreenの警告が出ることがあります。入手元を信頼できる場合は「詳細情報 → 実行」を選んでください。

データは `%APPDATA%\NOTH\projects\<プロジェクト>\` に保存されます。`log.jsonl` がすべての変更履歴で、これが正本です。`graph.json` が壊れても、ここから自動で復元されます。

## 2. AIと接続する

NOTHで **⋯ → AIと接続（MCP）** を開くと、`noth-mcp.exe` のパスと設定内容がコピーできます。

- **Claude Code**：ターミナルで `claude mcp add noth -- "<パス>"` を実行します。
- **Claude Desktop**：`claude_desktop_config.json` に `{"mcpServers":{"noth":{"command":"<パス>"}}}` を追加して再起動します。

接続したら、AIに「この作業をNOTHで計画して、進捗を更新しながら進めて」のように頼みます。

## 3. 画面の見方

| 色 | 状態 | 意味 |
|---|---|---|
| 白 | 未着手 | まだ始まっていない |
| 紫に光る | 作業中 | AIが作業している |
| 黄緑 | 完了 | 終わった |
| 赤 | エラー | エラーが起きた（内容はノードに表示） |
| オレンジ | 要判断 | あなたの判断・回答が必要 |
| グレー | 無効 | 無効にされた |

ノードに付くバッジ：

- **次**：入力がすべて完了していて、着手できる状態です。
- **停止中**：停止コマンドや停止エッジで止められています。開始されるまで「次」になりません。
- **計画外**：入力が終わる前に始めた、または完了にしたノードです。
- **追加**：最後のcommit以降に追加されたノードです。
- **やり直し**：完了やエラーから、作業中・未着手に戻ったノードです。
- **復活**：無効から有効に戻ったノードです。

タイトルバーの「脱線」の数は、付いているバッジの合計です。commitすると、その時点のグラフが新しい計画になり、「計画外」以外のバッジが消えます。

ノードの種類：

- **タスク**：作業の単位です。
- **分岐**：判断です。出力はいくつでも作れます。
  - 選ばなかった道だけにあるノードは無効になります。
  - 選び直すと元の道が復活し、その道の上にある分岐は判断前の状態に戻ります（もう一度判断が必要）。
- **AND**：無効でない入力がすべて完了したら完了になります。
- **OR**：無効でない入力のどれか1つが完了したら完了になります。

エッジの種類：

- **フロー**（実線）：通常の順番です。ループは作れません。
- **開始**（紫の破線）：元のノードが完了すると、先のノードが開始します。
- **停止**（赤の破線）：元のノードが完了すると、先のノードが停止します。

## 4. アプリでの操作

- **ノードを追加**：左のパレットからキャンバスへドラッグします。
- **つなぐ**：ノード下側の点から、別のノード上側の点へドラッグします。
- **編集**：ノードをクリックすると詳細パネルが開きます。上部をドラッグすると好きな場所へ移動でき、ダブルクリックで下中央に戻ります。
  - フィールドから離れるか、1行の欄でEnterを押すと保存されます。Escで取り消せます。
  - 日本語入力の変換中のEnterでは保存されません。
  - 入力中にAIが同じノードを更新しても、入力中の文字は消えません。
- **右クリック**：開始／停止、完了にする、エラーにする、無効／有効。
- **AIへの回答**：オレンジのノードに質問が表示されます。パネルで回答して「送信」を押します。
- **ファイル添付**：エクスプローラーからノードへドロップします。保存されるのはパスだけです。クリックするとエクスプローラーで場所を表示します。
- **ノードは削除できません。** 無効にしてください。履歴はすべて残ります。
- **AIを追従**：AIが作業を始めたノードや、書き込んでいるプロジェクトへ自動で移動します。
- **履歴**：commitや変更をクリックすると、その時点のグラフを読み取り専用で表示します。「最新に戻る」で戻ります。
- **インポート／エクスポート**：プロジェクトを履歴ごと1つのJSONで保存・読み込みします。読み込んだものは新しいプロジェクトになります。
- **設定（⚙）**：AIを追従、アニメーション、言語（English／日本語／中文）、AIと接続。

## 5. MCPツール一覧

上の「5. MCP tool reference」の表を参照してください。ツールは `proj`, `get`, `put`, `set`, `start`, `stop`, `pick`, `ask`, `commit` の9つです。入出力はすべてJSONです。
