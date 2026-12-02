// Local LLMs as the UI sees them: which are installed, ON/OFF, downloads, and running LLM nodes.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type CatalogRow, type LlmStatus } from "./api";
import { llmMessages } from "./model/llm";
import { useSim, type LlmRunner } from "./sim/useSim";
import { tNow, useStore } from "./store";
import { llmBus } from "./chat/live";
import type { Backend } from "./llmPick";

interface LlmS extends LlmStatus {
  /** All catalog models (names, abilities, installed flag). */
  catalog: CatalogRow[];
  refresh: () => Promise<void>;
  install: (id: string, backend: Backend) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setOn: (on: boolean) => Promise<void>;
  setBackend: (b: Backend) => Promise<void>;
  cancel: () => Promise<void>;
}

export const modelName = (cat: CatalogRow[], id: string) => cat.find((c) => c.id === id)?.name ?? id;

/** Run one LLM node: its model (or the first installed one), instructions, value and files. */
const runNode: LlmRunner = async (n, value, att, keep) => {
  const s = useLlm.getState();
  const model = n.llm?.model && s.installed.includes(n.llm.model) ? n.llm.model : s.installed[0];
  if (!model) throw new Error("no model");
  const row = s.catalog.find((c) => c.id === model);
  // Images NOTH made (Gen Image) travel as files: read them for a model that can see.
  if (row?.vision && att?.some((a) => a.kind === "image" && a.path && !a.data_url)) {
    att = await Promise.all(att.map(async (a) => (a.kind === "image" && a.path && !a.data_url ? { ...a, data_url: (await api.readAttachment(a.path)).data_url } : a)));
  }
  llmBus.emit({ node: n.id, phase: "start", title: n.title || "LLM" });
  try {
    const msgs = llmMessages(n, value, att, !!row?.vision);
    const think = row?.think ? n.llm?.think ?? false : undefined;
    const r = await api.llmChat(model, msgs, think, [], keep, (rs) => { if (rs) llmBus.emit({ node: n.id, phase: "delta", r: rs }); });
    // Reasoning but no answer (the model stopped early): ask once more without reasoning.
    if (!r.content.trim() && think) return (await api.llmChat(model, msgs, false, [], keep)).content;
    return r.content;
  } finally {
    llmBus.emit({ node: n.id, phase: "end" });
  }
};

const feedSim = (s: { on: boolean; installed: string[] }) => useSim.getState().setLlm(s.on && s.installed.length ? runNode : null);

export const useLlm = create<LlmS>((set, get) => ({
  on: false,
  installed: [],
  backend: "cpu",
  runtime_ready: false,
  installing: null,
  catalog: [],
  refresh: async () => {
    const [st, catalog] = await Promise.all([api.llmStatus(), api.llmCatalog()]);
    set({ ...st, catalog });
    feedSim(st);
  },
  install: async (id, backend) => {
    set({ installing: { what: id, done: 0, total: 1 } });
    const ok = await useStore.getState().run(api.llmInstall(id, backend).then(() => true));
    if (!ok) await get().refresh();
  },
  remove: async (id) => {
    await useStore.getState().run(api.llmRemove(id));
    await get().refresh();
  },
  setOn: async (on) => {
    await useStore.getState().run(api.llmSetOn(on));
    await get().refresh();
  },
  setBackend: async (b) => {
    await useStore.getState().run(api.runtimeSet(b));
    await get().refresh();
  },
  cancel: async () => { await api.modelCancel(); },
}));

let started = false;
/** Load the status and follow downloads (once). */
export function startLlm() {
  if (started) return;
  started = true;
  useLlm.getState().refresh().catch(() => undefined);
  listen<{ what: string; done: number; total: number }>("model-progress", (e) => {
    if (e.payload.what !== "decisions" && !e.payload.what.startsWith("image:")) useLlm.setState({ installing: e.payload });
  });
  listen<{ what: string; ok: boolean; err?: string }>("model-done", (e) => {
    if (e.payload.what === "decisions" || e.payload.what.startsWith("image:")) return;
    useLlm.setState({ installing: null });
    const t = useStore.getState().toast;
    const name = modelName(useLlm.getState().catalog, e.payload.what);
    if (e.payload.ok) t(tNow("llm.installed", { name }));
    else if (e.payload.err !== "cancelled") t(`${tNow("model.failed")} ${e.payload.err ?? ""}`, true);
    useLlm.getState().refresh().catch(() => undefined);
  });
}
