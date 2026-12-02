// Image models (Gen Image) as the UI sees them: installed models, ON/OFF, downloads.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type ImageProgress, type ImageRow, type ImageStatus } from "./api";
import { llmBus } from "./chat/live";
import type { Att } from "./model/llm";
import { DEFAULT_IMAGE, sendCfg } from "./model/imagecfg";
import type { Val } from "./model/types";
import { useSim, type ImageRunner } from "./sim/useSim";
import type { Backend } from "./llmPick";
import { tNow, useStore } from "./store";

/** Download events for image models are named "image:<id>" (or "image:upscaler"). */
export const isImageEvent = (what: string) => what.startsWith("image:");

/** Which list the Add model screen opens on (set just before opening it). */
export const addModelTab: { kind: "llm" | "image" } = { kind: "llm" };

export const imageName = (cat: ImageRow[], id: string) => cat.find((c) => c.id === id)?.name ?? id;

interface ImageS extends ImageStatus {
  catalog: ImageRow[];
  refresh: () => Promise<void>;
  install: (id: string, backend: Backend, vramGb: number | null) => Promise<void>;
  installUpscaler: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  setOn: (on: boolean) => Promise<void>;
}

const show = (v: Val | null) => (v === null ? "" : v === true ? "ON" : v === false ? "OFF" : String(v));

/** Run one Gen Image node: its model (or the first installed), instructions + the value, and maybe a starting image. */
export const runImage: ImageRunner = async (n, value, att, keep) => {
  const s = useImage.getState();
  const model = n.image?.model && s.installed.includes(n.image.model) ? n.image.model : s.installed[0];
  if (!model) throw new Error("no image model");
  const cfg = sendCfg({ ...DEFAULT_IMAGE, ...n.image, model }, s.catalog.find((c) => c.id === model));
  const prompt = [n.do?.trim(), show(value).trim()].filter(Boolean).join("\n\n") || "an image";
  const ref = cfg.use_ref ? att?.find((a) => a.kind === "image" && (a.path || a.data_url)) : undefined;
  llmBus.emit({ node: n.id, phase: "start", title: n.title || tNow("kind.image") });
  try {
    const files = await api.imageGen(n.id, cfg, prompt, ref ? ref.path ?? ref.data_url ?? null : null, keep);
    const images: Att[] = files.map((p) => ({ name: p.split(/[\\/]/).pop() ?? p, kind: "image", path: p }));
    return { text: prompt, images };
  } finally {
    llmBus.emit({ node: n.id, phase: "end" });
  }
};

const feedSim = (s: { on: boolean; installed: string[] }) =>
  useSim.getState().setImage(s.on && s.installed.length ? runImage : null, () => { api.imageCancel().catch(() => undefined); });

export const useImage = create<ImageS>((set, get) => ({
  on: true,
  installed: [],
  runtime_ready: false,
  upscaler_ready: false,
  installing: null,
  catalog: [],
  refresh: async () => {
    const [st, catalog] = await Promise.all([api.imageStatus(), api.imageCatalog()]);
    set({ ...st, catalog });
    feedSim(st);
  },
  install: async (id, backend, vramGb) => {
    set({ installing: { what: `image:${id}`, done: 0, total: 1 } });
    const ok = await useStore.getState().run(api.imageInstall(id, backend, vramGb).then(() => true));
    if (!ok) await get().refresh();
  },
  installUpscaler: async () => {
    set({ installing: { what: "image:upscaler", done: 0, total: 1 } });
    const ok = await useStore.getState().run(api.upscalerInstall().then(() => true));
    if (!ok) await get().refresh();
  },
  remove: async (id) => {
    await useStore.getState().run(api.imageRemove(id));
    await get().refresh();
  },
  setOn: async (on) => {
    await useStore.getState().run(api.imageSetOn(on));
    await get().refresh();
  },
}));

let started = false;
/** Load the status and follow image downloads (once). */
export function startImage() {
  if (started) return;
  started = true;
  useImage.getState().refresh().catch(() => undefined);
  listen<ImageProgress>("image-progress", (e) => {
    const p = e.payload;
    llmBus.emit({ node: p.node, phase: "image", image: p.image, count: p.count, step: p.step, steps: p.steps });
  });
  listen<{ what: string; done: number; total: number }>("model-progress", (e) => {
    if (isImageEvent(e.payload.what)) useImage.setState({ installing: e.payload });
  });
  listen<{ what: string; ok: boolean; err?: string }>("model-done", (e) => {
    if (!isImageEvent(e.payload.what)) return;
    useImage.setState({ installing: null });
    const t = useStore.getState().toast;
    const id = e.payload.what.slice("image:".length);
    const name = id === "upscaler" ? tNow("image.upscaler") : imageName(useImage.getState().catalog, id);
    if (e.payload.ok) t(tNow("llm.installed", { name }));
    else if (e.payload.err !== "cancelled") t(`${tNow("model.failed")} ${e.payload.err ?? ""}`, true);
    useImage.getState().refresh().catch(() => undefined);
  });
}
