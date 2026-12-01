// Simulation runtime: holds the SimState and drives it from requestAnimationFrame.
import { create } from "zustand";
import type { Workflow } from "../model/types";
import { advance, fire, idle, init, type SimState } from "./engine";

export const SPEEDS = [0.5, 1, 2, 4] as const;

interface Sim {
  state: SimState;
  speed: number;
  repeat: boolean;
  /** Run nodes clicked since the last reset (re-fired when Repeat is on). */
  fired: string[];
  fire: (wf: Workflow, id: string) => void;
  reset: (wf: Workflow) => void;
  setSpeed: (n: number) => void;
  setRepeat: (b: boolean) => void;
  /** One animation frame. Returns true when the run just hit the safety cap. */
  tick: (wf: Workflow, dtMs: number) => boolean;
}

const rng = () => Math.random();

export const useSim = create<Sim>((set, get) => ({
  state: init({ noth: 2, name: "", nodes: [], edges: [] }),
  speed: 1,
  repeat: false,
  fired: [],
  fire: (wf, id) => {
    let s = get().state;
    if (s.halted || s.stopped) s = init(wf);
    set({ state: fire(s, wf, id, rng), fired: get().fired.includes(id) ? get().fired : [...get().fired, id] });
  },
  reset: (wf) => set({ state: init(wf), fired: [] }),
  setSpeed: (speed) => set({ speed }),
  setRepeat: (repeat) => set({ repeat }),
  tick: (wf, dtMs) => {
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
    return !!next.halted;
  },
}));
