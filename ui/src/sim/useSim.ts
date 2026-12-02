// Simulation runtime: holds the SimState and drives it from requestAnimationFrame.
// Decisions AI questions go to the model one at a time (a single queue), in the order they were asked.
import { create } from "zustand";
import type { Val, WNode, Workflow } from "../model/types";
import { tNow, useStore } from "../store";
import { advance, answer, fire, idle, init, started, takeAsks, type Ask, type SimState } from "./engine";

export const SPEEDS = [0.5, 1, 2, 4] as const;

/** Asks the model about `value`; resolves with the output port to use. */
export type Decider = (n: WNode, value: Val | null) => Promise<string>;

interface Sim {
  state: SimState;
  speed: number;
  repeat: boolean;
  /** Run nodes clicked since the last reset (re-fired when Repeat is on). */
  fired: string[];
  /** null: no model (not installed or OFF) — Decisions AI picks at random. */
  decider: Decider | null;
  fire: (wf: Workflow, id: string) => void;
  reset: (wf: Workflow) => void;
  setSpeed: (n: number) => void;
  setRepeat: (b: boolean) => void;
  setDecider: (d: Decider | null) => void;
  /** One animation frame. Returns true when the run just hit the safety cap. */
  tick: (wf: Workflow, dtMs: number) => boolean;
}

const rng = () => Math.random();

let queue: Ask[] = [];
let busy = false;
/** Bumped on reset, so a question still out from an old run does not hold up the new one. */
let gen = 0;
let lastWf: Workflow = { noth: 2, name: "", nodes: [], edges: [] };
let noted = -1;

/** Tell the user once per run that answers were picked at random. */
function noteRandom(epoch: number) {
  if (noted === epoch) return;
  noted = epoch;
  useStore.getState().toast(tNow("ai.random"), true);
}

export const useSim = create<Sim>((set, get) => {
  const settle = (a: Ask, out: string | null) => set({ state: answer(get().state, lastWf, a.node, out, a.epoch, rng) });

  const pump = () => {
    const decider = get().decider;
    while (!busy && queue.length) {
      const a = queue.shift()!;
      const s = get().state;
      if (a.epoch !== s.epoch) continue; // from before a reset
      const n = lastWf.nodes.find((x) => x.id === a.node);
      if (!n || !decider) {
        noteRandom(a.epoch);
        settle(a, null);
        continue;
      }
      busy = true;
      const g = gen;
      set({ state: started(s, a.node) });
      decider(n, a.value)
        .catch(() => {
          noteRandom(a.epoch);
          return null;
        })
        .then((out) => {
          settle(a, out);
          if (g !== gen) return;
          busy = false;
          pump();
        });
    }
  };

  /** Move new questions from the sim state into the queue. */
  const collect = () => {
    const { state, asks } = takeAsks(get().state);
    if (!asks.length) return;
    set({ state });
    queue.push(...asks);
    pump();
  };

  return {
    state: init(lastWf),
    speed: 1,
    repeat: false,
    fired: [],
    decider: null,
    fire: (wf, id) => {
      lastWf = wf;
      let s = get().state;
      if (s.halted || s.stopped) s = init(wf);
      set({ state: fire(s, wf, id, rng), fired: get().fired.includes(id) ? get().fired : [...get().fired, id] });
    },
    reset: (wf) => {
      queue = [];
      busy = false;
      gen++;
      set({ state: init(wf), fired: [] });
    },
    setSpeed: (speed) => set({ speed }),
    setRepeat: (repeat) => set({ repeat }),
    setDecider: (decider) => set({ decider }),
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
