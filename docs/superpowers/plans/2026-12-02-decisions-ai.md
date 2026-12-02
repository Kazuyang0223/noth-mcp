# Decisions AI Node Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an installable local Decisions model and a `Decisions AI` node (yes/no and router). The node runs in its test box and during ▶ Run.

**Architecture:**
- Core gets a new `ai` kind (Rust and TS share `schema/kinds.json`).
- The Tauri app gets a `model` module. It downloads llama.cpp and a GGUF file, runs `llama-server` on 127.0.0.1, and turns first-token logprobs into option probabilities.
- The simulation engine stays pure. It queues "asks", and `useSim` answers them **one at a time** (a single FIFO shared with the test box).

**Tech Stack:**
- Rust: serde, plus new crates `ureq` (rustls), `zip` and `sha2` in src-tauri.
- React 18, zustand, vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-decisions-ai-design.md`

## Global Constraints

- File stays `noth: 2`. The change is additive. Old files load unchanged.
- Kind id `ai`. Ports:
  - in `[en(bool,"enable"), i1(sig)]`
  - yesno out `[done(bool,"done"), yes(sig,"yes"), no(sig,"no")]`
  - choice out `[done, o1.., oN]`, 2 ≤ N ≤ 10
- `ai.mode` is `"yesno" | "choice"`. `ai.threshold` is in 0..1, default 0.8 (yesno only). `ai.question` is a string.
- `Port.means` is an optional string.
- Model: Qwen3-4B-Instruct-2507 Q4_K_M GGUF. Runtime: llama.cpp win CPU x64 zip. Both are pinned by URL and SHA-256 in `src-tauri/src/model/pins.rs`.
- Files live in `NOTH_HOME/model/`. "Installed" means `ready.json` exists.
- The value forwarded to the picked output is the received value, unchanged. `done` gets an ON pulse.
- The palette shows `ai` only when installed. Files with `ai` always open.
- Version 0.3.0 in `Cargo.toml`, `package.json` and `tauri.conf.json`.

## Review Focus

1. A file with `ai` nodes opens and simulates on a PC without the model. The sim picks a random output and shows a toast once per run.
2. The user presses ■ Stop or edits the node while a decision is in flight. A late answer must not emit into a reset sim. Asks carry the sim `epoch`; stale ones are dropped.
3. Switching mode from choice to yesno drops the edges on the old outputs, as one undoable edit.
4. Install is interrupted (app closed, network error, hash mismatch). No `ready.json` is written, partial files are removed, and Install can be clicked again.
5. A letter is missing from the top logprobs. It gets probability 0, and the rest still sum to 1. If all letters are missing, return an error, so the sim falls back to random.

---

### Task 1: Core model, schema and validation

**Files:**
- Modify: `schema/kinds.json`
- Modify: `crates/noth-core/src/model.rs`
- Modify: `crates/noth-core/src/validate.rs`
- Modify: `ui/src/model/types.ts`
- Test: tests in `model.rs` and `validate.rs`

**Interfaces:**
- Produces:
  - `Kind::Ai` (`"ai"`)
  - `pub struct AiCfg { mode: AiMode, question: String, threshold: Option<f64> }`
  - `AiMode::{YesNo ("yesno"), Choice}`
  - `Node.ai: Option<AiCfg>`
  - `Port.means: Option<String>`
  - TS: `Kind` includes `"ai"`, `WNode.ai?: {mode, question, threshold?}`, `Port.means?: string`

- [ ] **Step 1: Write the failing tests.**
  - `ai_node_roundtrips`: parse the spec's JSON example, serialize it back, and compare it equal.
  - `ai_requires_cfg`: a node with `kind: "ai"` and no `ai` field gives a validate error.
  - `ai_choice_needs_2_to_10`: one output → error; 11 outputs → error; 3 outputs → ok.
  - `ai_yesno_needs_yes_no_ports`.
- [ ] **Step 2: Run the tests.** Run `cargo test -p noth-core`. Expected: the tests fail to compile, because `Kind::Ai` is unknown.
- [ ] **Step 3: Implement the model change.**
  - Add `"ai"` to `kinds.json` with the yesno defaults and `"addOut": "sig"`.
  - Add the new fields with `skip_serializing_if`.
  - `Node::new(Ai)` sets `ai = Some(AiCfg{YesNo, "", Some(0.8)})`.
  - Add the validate rules listed above.
- [ ] **Step 4: Run the tests.** Run `cargo test -p noth-core`. Expected: all pass.
- [ ] **Step 5: Commit.** `feat(core): ai node kind (yesno/choice) with means on ports`

### Task 2: Core edit / steps / check / how + MCP description

**Files:**
- Modify: `crates/noth-core/src/edit.rs`
- Modify: `steps.rs`
- Modify: `check.rs`
- Modify: `how.rs`
- Modify: `crates/noth-mcp/src/tools.rs`
- Test: in each module
- Test: `crates/noth-mcp/tests/stdio.rs`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `NodeIn.ai`, and `means` on port input.

- [ ] **Step 1: Write the failing tests.**
  - `put_ai_node`: `put {nodes:[{ref:"a",kind:"ai",ai:{mode:"choice",question:"Which?"},out:[{id:"o1",type:"sig",name:"billing",means:"Payments"},{id:"o2",type:"sig",name:"sales"}]}]}` stores `ai` and `means`. The `done` port is kept.
  - `steps_reads_ai`: the steps text contains `Which?`, `billing (when Payments)` and the target title.
  - `check_ai_empty_question`: a warning on the node.
  - MCP stdio: the `put` tool's description contains `ai{mode`.
- [ ] **Step 2: Run the tests.** Run `cargo test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - `put` merges `ai`, and keeps `en` and `done` like it does for decision.
  - In `steps`, label the node "Decide" and list each output with its `means` and target.
  - In `how`, add one line: "ai: decide yourself from question + each output's means; yesno → yes or no."
  - In `check`, warn on an empty question, a choice option with no name, and an output with no edge.
  - In the MCP description, add `ai{mode:yesno|choice,question,threshold}` and `out[].means`.
- [ ] **Step 4: Run the tests.** Run `cargo test`. Expected: all green.
- [ ] **Step 5: Commit.** `feat(core,mcp): read/write/check ai nodes`

### Task 3: Probability maths and prompt (pure Rust, no network)

**Files:**
- Create: `src-tauri/src/model/mod.rs`
- Create: `src-tauri/src/model/decide.rs`
- Test: in `decide.rs`

**Interfaces:**
- Produces:
  - `pub struct Opt { pub name: String, pub means: String }`
  - `pub fn prompt(state: &str, question: &str, opts: &[Opt]) -> String`. It uses the Qwen chat template (`<|im_start|>system…<|im_end|>\n<|im_start|>user…<|im_end|>\n<|im_start|>assistant\n`).
  - `pub fn probs(top: &[(String, f64)], n: usize) -> Result<Vec<f64>, String>`. `top` is a list of (token, logprob). Tokens are trimmed. A token matches letter `A + i`.

- [ ] **Step 1: Write the failing tests.**
  - `prompt_lists_letters`: the prompt contains `A) billing: Payments` and `B) sales:` and ends with `assistant\n`.
  - `probs_normalises`: `[("A",-0.1),("B",-2.4),("x",-0.5)]`, n = 2 → sums to 1, and p[0] > 0.9.
  - `probs_missing_letter_zero`: `[("A",-0.1)]`, n = 3 → `[1,0,0]`.
  - `probs_none_err`: `[("x",-0.1)]` → `Err`.
  - `probs_space_token`: `(" B",-0.2)` counts as B.
- [ ] **Step 2: Run the tests.** Run `cargo test -p noth decide`. Expected: FAIL.
- [ ] **Step 3: Implement.** For each letter, take the max logprob over its matching tokens, then softmax over the letters found.
- [ ] **Step 4: Run the tests.** Run `cargo test -p noth decide`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(app): decision prompt and letter probabilities`

### Task 4: Install / remove / status, and the server process

**Files:**
- Create: `src-tauri/src/model/pins.rs`
- Create: `install.rs`
- Create: `server.rs`
- Modify: `src-tauri/Cargo.toml`
- Modify: `commands.rs`
- Modify: `lib.rs`
- Test: in `install.rs`

**Interfaces:**
- Produces Tauri commands:
  - `model_status() -> {installed: bool, installing: Option<{done:u64,total:u64}>}`
  - `model_install()`, which emits the event `model-progress {done,total}`, then `model-done {ok:bool, err?}`
  - `model_remove()`
  - `model_set_on(on: bool)`, which saves `on` in `ready.json` and stops the server when OFF. `model_status` also returns `on`.
  - `model_decide(state, question, options: Vec<Opt>) -> Vec<f64>`
- Produces the helper `install::verify(path, sha256) -> bool` and the `ModelState` managed state.

- [ ] **Step 1: Pin the downloads.** Look up the current llama.cpp release tag and its `llama-<tag>-bin-win-cpu-x64.zip`. Look up the unsloth or Qwen GGUF `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` on Hugging Face. Download each once, compute its SHA-256, and write the URLs and hashes to `pins.rs`. Ledger the tag.
- [ ] **Step 2: Write the failing tests.**
  - `verify_sha`: a temp file with known bytes → true; a single changed byte → false.
  - `not_ready_without_marker`: a model dir that has files but no `ready.json` → `installed == false`.
  - `failed_install_cleans_partial`: simulate a hash mismatch with a local file URL or an injected reader → the dir has no `ready.json` and no `.part` files.
- [ ] **Step 3: Run the tests.** Run `cargo test -p noth install`. Expected: FAIL.
- [ ] **Step 4: Implement the install.**
  - Stream the downloads to `*.part` while hashing.
  - On a match, rename the file. Unzip only `llama-server.exe` and the `*.dll` files.
  - Write `ready.json` last. On any error, delete the `.part` files.
  - Run it on a thread. One install at a time.
- [ ] **Step 5: Implement the server.**
  - Spawn `llama-server.exe -m model.gguf --host 127.0.0.1 --port <free> -c 2048 --no-webui` with `CREATE_NO_WINDOW`.
  - Poll `/health` for up to 60 s.
  - Call `/completion` with `{prompt, n_predict:1, n_probs:20, temperature:0, cache_prompt:true}`.
  - Read `completion_probabilities[0].top_logprobs[].{token,logprob}`, then `decide::probs`.
  - Kill the server after 1 min idle, when switched OFF, on `model_remove`, and on `RunEvent::Exit`.
- [ ] **Step 6: Run the tests.** Run `cargo test`. Expected: all green.
- [ ] **Step 7: Run a manual smoke test.** Install the model with a test `NOTH_HOME`, then call `model_decide` from the devtools console with the billing example. Expected: billing > 0.8.
- [ ] **Step 8: Commit.** `feat(app): install local Decisions model and run decisions`

### Task 5: Simulation engine — asks and answers

**Files:**
- Modify: `ui/src/sim/engine.ts`
- Modify: `ui/src/sim/useSim.ts`
- Create: `ui/src/model/ai.ts`
- Test: `ui/src/sim/engine.test.ts`
- Test: `ui/src/model/ai.test.ts`

**Interfaces:**
- Produces:
  - `SimState.epoch: number`
  - `SimState.asks: {node: string, value: Val|null, epoch: number}[]`
  - `answer(s, wf, node, out: string|null, rng) → SimState`. When `out` is null, it picks at random.
  - `pickOut(n: WNode, probs: number[]) → string`. For yesno: `probs[0] ≥ threshold ? "yes" : "no"`. For choice: the out with the highest probability.
  - `useSim` takes a `decider` set with `setDecider(fn | null)`. With null, it picks at random.

- [ ] **Step 1: Write the failing tests.**
  - `ai_arrival_asks`: a value arrives → the node status is `run`, and `asks` holds one entry with the value. `idle()` is false.
  - `answer_forwards_value`: `answer(..., "no")` → a flight on the no edge carries the original value, and `done` pulses.
  - `answer_null_random`: with rng 0 → the first signal output.
  - `stale_answer_dropped`: `init()` after asking (epoch + 1) → `answer` with the old epoch does nothing.
  - `second_value_queues`: like a task.
  - `useSim_one_at_a_time`: two ai nodes ask at once → the decider is called once, and the second call happens only after the first resolves.
  - `model_off_random`: with the switch OFF, the decider is never called.
  - `pickOut_threshold`: 0.79 → no; 0.8 → yes. Choice `[0.1, 0.7, 0.2]` → o2.
  - The Run constructor does not reset `run` on `ai` nodes.
- [ ] **Step 2: Run the tests.** Run `npm test -- engine ai`. Expected: FAIL.
- [ ] **Step 3: Implement the engine and `useSim`.**
  - In `tick`, move new asks to one FIFO. Only when nothing is in flight, take the head and call the decider (`api.modelDecide`). Queued nodes show status `wait`. Then:
    - on success: `answer(s, wf, node, pickOut(...))`
    - on error, or with no model: `answer(..., null)` plus a toast once per run
- [ ] **Step 4: Run the tests.** Run `npm test`. Expected: all green.
- [ ] **Step 5: Commit.** `feat(sim): Decisions AI asks the model during Run`

### Task 6: UI — title bar, palette, node card, detail panel, test box, i18n

**Files:**
- Modify: `ui/src/api.ts`
- Modify: `store.ts`
- Modify: `ui/TitleBar.tsx`
- Modify: `canvas/Palette.tsx`
- Modify: `canvas/NodeCard.tsx`
- Modify: `panels/Detail.tsx`
- Modify: `model/doc.ts`
- Modify: `i18n/*.json`
- Modify: `theme.css`
- Test: `ui/src/model/doc.test.ts`
- Test: `i18n/keys.test.ts`

**Interfaces:**
- Consumes: the Task 4 commands and the Task 5 `pickOut`.
- Produces:
  - `store.model: {installed, progress?}`
  - `setAiMode(w, id, mode) → Workflow`, which swaps the signal outputs and drops their edges
  - `addAiOption(w, id)` and `removeAiOption(w, id, port)`

- [ ] **Step 1: Write the failing tests.**
  - `setAiMode_choice_to_yesno_drops_edges`: one undo restores the edges.
  - `addAiOption_caps_at_10`.
  - `removeAiOption_keeps_2`.
  - The i18n keys test covers the new keys: `model.*`, `ai.*`, `kind.ai`.
- [ ] **Step 2: Run the tests.** Run `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Title bar:** `Decisions model` with [Install] → % → ON/OFF switch (remembered in `NOTH_HOME/model/ready.json` field `on`). **Settings:** "Remove model" with confirmation.
  - **Palette:** `ai` in the flow group when `store.model.installed` is true.
  - **NodeCard:** a mode chip, the question in one line, the output rows named after the options, and a "not installed" badge when the model is missing.
  - **Detail panel:**
    - mode segmented control and question textarea
    - yesno: yes/no "when" fields and a threshold slider showing "P(yes) ≥ 80% → yes"
    - choice: rows of name + "choose when" + ×, and "+ Add option"
    - test box: a State textarea, a "Run decision" button, bars, and "→ output"
    - the note "English only"
  - **i18n:** en, ja and zh.
- [ ] **Step 4: Run the tests.** Run `npm test`, `npm run build` and `cargo test`. Expected: all green.
- [ ] **Step 5: Run it in the dev app.**
  - Install the model, add the node, and test both modes in the test box.
  - Wire run → ai → two tasks, then run ▶. The correct task lights up.
  - Remove the model. The file still opens and the sim picks at random.
- [ ] **Step 6: Commit.** `feat(ui): Decisions model install and Decisions AI node`

### Task 7: Docs, version 0.3.0, installer

**Files:**
- Modify: `README.md`
- Modify: `manual.md` (EN + JA)
- Modify: `Cargo.toml`
- Modify: `package.json`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `agents/noth-workflow.md` (mention `ai`)

- [ ] **Step 1: Update the docs and bump the version to 0.3.0.**
- [ ] **Step 2: Run the tests.** Run `cargo test` and `npm test`. Expected: green.
- [ ] **Step 3: Build the installer.** Run `npm run tauri build`. Expected: `installer/NOTH_0.3.0_x64-setup.exe`, about the same size as 0.2.6.
- [ ] **Step 4: Commit.** `chore: NOTH 0.3.0 — Decisions AI`
