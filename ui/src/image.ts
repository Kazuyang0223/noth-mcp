// Image models (Gen Image) as the UI sees them: installed models, ON/OFF, downloads.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type ImageRow, type ImageStatus } from "./api";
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
