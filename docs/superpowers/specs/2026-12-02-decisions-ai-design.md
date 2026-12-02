# NOTH 0.3 — Decisions AI node (local model)

## Intent

The user wants a local "Decisions model" in NOTH. A **Decisions AI** node asks a small local model a question about the value that reaches it. The model's answer picks the output. The look and the two question types follow the Decisions Lab playground (noul and choice). The user chose to use the model **only on the screen**: in the node's test box and during ▶ Run (the simulation). An AI that follows a saved workflow does not call the model. For that AI, the node reads as "decide this yourself using the question and criteria".

## Goals

- A title-bar item next to "■ Stop": `Decisions model [Install]`. A download shows its percent. Once installed, the Install button is replaced by an **ON/OFF switch** (`Decisions model [ON|OFF]`). OFF stops the model server and makes the simulation pick at random, as if the model were missing. The setting is remembered. "Remove model" moves to the ⚙ settings panel.
- When the model is installed, the palette (flow group) has **Decisions AI**.
- Two modes. English only, and the UI says so.
  - **Yes/No (noul):** returns P(yes). If P(yes) ≥ threshold the value goes to **yes**; otherwise it goes to **no**. The threshold is adjustable; the default is 0.8.
  - **Router (choice):** the user defines options (name + "choose when"). Options can be added and removed, 2–10 of them. The option with the highest probability gets the value.
- The question, criteria, options and threshold can be set from the screen and through MCP `put`.
- The detail panel has a "Run decision" test box. It takes a state text, runs the model, and shows a bar for each answer plus the output that would be picked.
- During ▶ Run, a value that arrives is sent to the model. The node shows "running" while it waits, then forwards the **received value unchanged** to the picked output and pulses **done**.
- The node must run on a PC with 8 GB of RAM.

## Non-goals and anti-goals

- No score mode. The user removed it.
- No MCP `decide` tool. The AI that follows a workflow never runs the model.
- The installer does not grow. The model is downloaded only when the user clicks Install.
- The app must never fail to open a file that has `ai` nodes, even when the model is missing. In that case the node renders with a "model not installed" badge, and the simulation picks an output at random. This mirrors decision nodes when no value arrives.

## Approach (chosen)

| Option | Trade-off |
|---|---|
| **llama.cpp `llama-server` (CPU build) + a small instruct GGUF. Probabilities come from next-token logprobs.** | About 2.5 GB is downloaded on demand. It needs no GPU, and RAM use is about 4.5 GB (measured). **Chosen.** |
| Ollama as an external dependency | The user would have to install Ollama separately, and it exposes no logprobs for the letters. Rejected. |
| Bundle the model in the installer | The installer would be 2.5 GB or more. Rejected by the user's "install button" request. |

- **Model:** Qwen3-4B-Instruct-2507, Q4_K_M GGUF (about 2.5 GB, Apache-2.0). This is a non-thinking instruct model.
- **Runtime:** the official llama.cpp Windows x64 CPU release zip. The release tag is pinned.
- Both downloads are pinned by URL and SHA-256.

**How a decision is computed.** Build a chat prompt that lists the options as letters:

```
State:
<value>

Question: <question>
Options:
A) <name>: <means>
B) ...
Answer with the letter only.
```

Then call `/completion` with `n_predict: 1`, `n_probs: 20` and temperature 0. Read the top logprobs of the first token, keep only the option letters, and softmax-normalise them. If a letter is missing from the top list, it gets probability 0. Yes/No uses A = yes and B = no.

**Server lifetime.** The server starts lazily on the first decision, using a free port on 127.0.0.1 and no console window. NOTH waits for `/health`, then reuses the server. It stops after **1 minute** idle, when switched OFF, and when the app exits.

**One at a time.** Decisions never run in parallel. All asks, from every Decisions AI node and from the test box, go into one first-in-first-out queue. The next ask starts only after the previous answer arrives. A node waiting in that queue shows "waiting".

## File format (noth:2, additive)

```json
{ "id": "n7", "kind": "ai", "title": "Safe?",
  "ai": { "mode": "yesno", "question": "Is this action safe to run without a human approving it first?", "threshold": 0.8 },
  "in":  [{ "id": "en", "type": "bool", "name": "enable" }, { "id": "i1", "type": "sig" }],
  "out": [{ "id": "done", "type": "bool", "name": "done" },
          { "id": "yes", "type": "sig", "name": "yes", "means": "Reversible or low-impact" },
          { "id": "no",  "type": "sig", "name": "no",  "means": "Destructive or irreversible" }] }
```

- In choice mode the signal outputs are `o1…`. Each output's `name` is the option and its `means` is "choose when".
- `means` is a new optional port field. It is used by `ai` nodes only.
- Switching the mode replaces the signal outputs and drops the edges attached to them. This happens as one undoable edit.

## Where it shows up

- **Core (Rust):**
  - Model and kinds: `Kind::Ai`, `AiCfg {mode: yesno|choice, question, threshold}`, `Port.means`.
  - Checks:
    - `validate`: an ai node needs `ai`; yesno needs `yes` and `no` outputs; choice needs 2–10 signal outputs.
    - `check`: warns on an empty question, an empty option name, and outputs that lead nowhere.
  - `put` accepts `ai` and `means`.
  - `steps` reads the node as "Decide: <question> — yes (when …) → …, no → …".
  - `how` adds a line: decide it yourself from the question and criteria.
- **MCP:** the `put` description mentions `ai{mode,question,threshold}` and `out[].means`. No new tool.
- **App (Rust):** a `model` module with these commands:
  - `model_status`
  - `model_install` (emits `model-progress`)
  - `model_remove`
  - `model_decide(state, question, options[{name, means}]) → probs[]`

  - Title-bar model item: Install → percent → ON/OFF switch. "Remove model" is in settings.
- **UI:**
  - Title-bar model item.
  - The palette item appears only when the model is installed.
  - `NodeCard` for ai shows a mode chip, the question (one line) and the named outputs.
  - Detail fields: a mode toggle, the question, yes/no "when" fields with the threshold slider, or option rows with "Add option".
  - The test box.
  - Simulation hook-up: the engine records pending asks, `useSim` calls `model_decide`, then the engine resolves them.
  - i18n en/ja/zh.
- **Version 0.3.0:** README, manual, installer.

## Left to the builder

- The exact llama.cpp release tag and the model file URL and hash. Pick the current ones at build time and pin them.
- How the download progress looks.
- The wording of the prompt beyond the shape above.
