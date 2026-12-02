// Simulation runtime: holds the SimState and drives it from requestAnimationFrame.
// Model questions (Decisions AI and LLM nodes) go out one at a time, in the order they were asked.
import { create } from "zustand";
import type { Att } from "../model/llm";
import type { Val, WNode, Workflow } from "../model/types";
import { tNow, useStore } from "../store";
import { advance, answer, answerText, fire, idle, init, started, takeAsks, takeOutputs, type Ask, type Shown, type SimState } from "./engine";

export const SPEEDS = [0.5, 1, 2, 4] as const;

/** Decisions AI: resolves with the output port to use. `keep`: more questions are waiting. */
export type Decider = (n: WNode, value: Val | null, keep: boolean) => Promise<string>;
/** LLM node: resolves with the answer text. */
export type LlmRunner = (n: WNode, value: Val | null, att: Att[] | undefined, keep: boolean) => Promise<string>;
/** Gen Image node: resolves with the prompt used and the image files. */
export type ImageRunner = (n: WNode, value: Val | null, att: Att[] | undefined, keep: boolean) => Promise<{ text: string; images: Att[] }>;

interface Sim {
  state: SimState;
  speed: number;
  repeat: boolean;
  /** Run nodes clicked since the last reset (re-fired when Repeat is on), with what was sent. */
  fired: string[];
  /** null: no Decisions model (not installed or OFF) — Decisions AI picks at random. */
  decider: Decider | null;
  /** null: no Local LLM — LLM nodes pass the value on. */
  llm: LlmRunner | null;
  /** null: no image model — Gen Image nodes pass a note on. */
  image: ImageRunner | null;
  fire: (wf: Workflow, id: string, input?: { text?: string; att?: Att[] }) => void;
  reset: (wf: Workflow) => void;
  setSpeed: (n: number) => void;
  setRepeat: (b: boolean) => void;
  setDecider: (d: Decider | null) => void;
  setLlm: (f: LlmRunner | null) => void;
  /** `cancel`: stop the image being made (called on reset). */
  setImage: (f: ImageRunner | null, cancel?: () => void) => void;
  /** Called for each value an Output node shows (the run chat). */
  setOnOutput: (f: ((o: Shown) => void) | null) => void;
  /** One animation frame. Returns true when the run just hit the safety cap. */
  tick: (wf: Workflow, dtMs: number) => boolean;
}

const rng = () => Math.random();

let queue: Ask[] = [];
let busy = false;
/** Bumped on reset, so a question still out from an old run does not hold up the new one. */
let gen = 0;
let lastWf: Workflow = { noth: 2, name: "", nodes: [], edges: [] };
let noted = new Set<string>();
let onOutput: ((o: Shown) => void) | null = null;
let cancelImage: (() => void) | null = null;

/** Tell the user once per run (and kind) that a model was not available. */
function note(epoch: number, kind: Ask["kind"]) {
  const k = `${epoch}:${kind}`;
  if (noted.has(k)) return;
  noted.add(k);
  useStore.getState().toast(tNow(kind === "ai" ? "ai.random" : kind === "image" ? "image.passNote" : "llm.passThrough"), true);
}

export const useSim = create<Sim>((set, get) => {
  const settle = (a: Ask, out: string | null, att?: Att[]) =>
    set({ state: a.kind === "ai" ? answer(get().state, lastWf, a.node, out, a.epoch, rng) : answerText(get().state, lastWf, a.node, out, a.epoch, rng, att) });

  const pump = () => {
    while (!busy && queue.length) {
      const a = queue.shift()!;
      const s = get().state;
      if (a.epoch !== s.epoch) continue; // from before a reset
      const n = lastWf.nodes.find((x) => x.id === a.node);
      const { decider, llm, image } = get();
      const keep = queue.some((q) => q.epoch === s.epoch);
      const noImage = tNow("image.noModelText");
      type Out = { text: string | null; att?: Att[] };
      const call: (() => Promise<Out>) | null = !n ? null
        : a.kind === "llm" ? (llm && (() => llm(n, a.value, a.att, keep).then((text) => ({ text }))))
        : a.kind === "image" ? (image && (() => image(n, a.value, a.att, keep).then((r) => ({ text: r.text, att: r.images }))))
        : (decider && (() => decider(n, a.value, keep).then((text) => ({ text }))));
      if (!call) {
        note(a.epoch, a.kind);
        settle(a, a.kind === "image" ? noImage : null);
        continue;
      }
      busy = true;
      const g = gen;
      set({ state: started(s, a.node) });
      call()
        .catch((err): Out => {
          if (a.kind !== "image") {
            note(a.epoch, a.kind);
            return { text: null };
          }
          const why = err instanceof Error ? err.message : String(err);
          if (why === "cancelled") return { text: null };
          if (why === "no image model") {
            note(a.epoch, a.kind);
            return { text: noImage };
          }
          useStore.getState().toast(`${tNow("image.failed")} ${why}`, true);
          return { text: tNow("image.failedText", { why }) };
        })
        .then((out) => {
          settle(a, out.text, out.att);
          if (g !== gen) return;
          busy = false;
          pump();
        });
    }
  };

  /** Move new questions into the queue and hand shown values to the run chat. */
  const collect = () => {
    const a = takeAsks(get().state);
    const o = takeOutputs(a.state);
    if (a.asks.length || o.outputs.length) set({ state: o.state });
    for (const x of o.outputs) onOutput?.(x);
    if (a.asks.length) {
      queue.push(...a.asks);
      pump();
    }
  };

  return {
    state: init(lastWf),
    speed: 1,
    repeat: false,
    fired: [],
    decider: null,
    llm: null,
    image: null,
    fire: (wf, id, input) => {
      lastWf = wf;
      let s = get().state;
      if (s.halted || s.stopped) s = init(wf);
      set({ state: fire(s, wf, id, rng, input), fired: get().fired.includes(id) ? get().fired : [...get().fired, id] });
    },
    reset: (wf) => {
      queue = [];
      busy = false;
      gen++;
      noted = new Set();
      cancelImage?.();
      set({ state: init(wf), fired: [] });
    },
    setSpeed: (speed) => set({ speed }),
    setRepeat: (repeat) => set({ repeat }),
    setDecider: (decider) => set({ decider }),
    setLlm: (llm) => set({ llm }),
    setImage: (image, cancel) => { cancelImage = cancel ?? null; set({ image }); },
    setOnOutput: (f) => { onOutput = f; },
    tick: (wf, dtMs) => {
      lastWf = wf;
      const { state, speed, repeat, fired } = get();
      if (state.halted) return false;
      if (idle(state)) {
        if (repeat && fired.length && !state.stopped) {
          let s = init(wf);
          for (const id of fired) s = fire(s, wf, id, rng);
          set({ state: s });
        }
        return false;
      }
      const next = advance(state, wf, Math.min(dtMs, 100), speed, rng);
      set({ state: next });
      collect();
      return !!next.halted;
    },
  };
});
