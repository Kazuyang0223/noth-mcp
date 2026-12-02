// The local Decisions model as the UI sees it: installed? ON? downloading? Also feeds the simulation.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { aiOptions, pickOut } from "./model/ai";
import { useSim, type Decider } from "./sim/useSim";
import { tNow, useStore } from "./store";

interface ModelS {
  installed: boolean;
  on: boolean;
  /** bytes while downloading */
  progress: { done: number; total: number } | null;
  refresh: () => Promise<void>;
  install: () => Promise<void>;
  cancel: () => Promise<void>;
  setOn: (on: boolean) => Promise<void>;
  remove: () => Promise<void>;
}

/** Ask the model; the answer is the output to use. */
export const askModel: Decider = async (n, value, keep) => {
  const opts = aiOptions(n).map((o) => ({ name: o.name, means: o.means }));
  const probs = await api.modelDecide(value === null ? "" : String(value), n.ai?.question ?? "", opts, keep);
  return pickOut(n, probs);
};

/** The simulation asks the model only when it is installed and ON. */
const feedSim = (s: { installed: boolean; on: boolean }) => useSim.getState().setDecider(s.installed && s.on ? askModel : null);

export const useModel = create<ModelS>((set, get) => ({
  installed: false,
  on: false,
  progress: null,
  refresh: async () => {
    const s = await api.modelStatus();
    set({ installed: s.installed, on: s.on, progress: s.installing });
    feedSim(s);
  },
  install: async () => {
    set({ progress: { done: 0, total: 1 } });
    await useStore.getState().run(api.modelInstall());
  },
  cancel: async () => { await api.modelCancel(); },
  setOn: async (on) => {
    await useStore.getState().run(api.modelSetOn(on));
    await get().refresh();
  },
  remove: async () => {
    await useStore.getState().run(api.modelRemove());
    await get().refresh();
  },
}));

let started = false;
/** Load the status and follow download progress (once). */
export function startModel() {
  if (started) return;
  started = true;
  useModel.getState().refresh().catch(() => undefined);
  listen<{ what: string; done: number; total: number }>("model-progress", (e) => {
    if (e.payload.what === "decisions") useModel.setState({ progress: e.payload });
  });
  listen<{ what: string; ok: boolean; err?: string }>("model-done", (e) => {
    if (e.payload.what !== "decisions") return;
    useModel.setState({ progress: null });
    const t = useStore.getState().toast;
    if (e.payload.ok) t(tNow("model.installed"));
    else if (e.payload.err !== "cancelled") t(`${tNow("model.failed")} ${e.payload.err ?? ""}`, true);
    useModel.getState().refresh().catch(() => undefined);
  });
}
