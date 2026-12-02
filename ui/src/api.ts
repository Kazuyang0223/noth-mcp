import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Opened, Workflow } from "./model/types";
import type { Att } from "./model/llm";

export interface ImageRow {
  id: string; name: string; download_gb: number; mem_gb: number; installed: boolean;
  fit: "fast" | "fits" | "toobig"; recommended: boolean; negative: boolean; max_px: number;
}
export interface ImageStatus {
  on: boolean; installed: string[]; runtime_ready: boolean; upscaler_ready: boolean;
  installing: { what: string; done: number; total: number } | null;
}
export interface ImageProgress { node: string; image: number; count: number; step: number; steps: number }
export type OnDelta = (reasoning: string, answer: string) => void;
let streams = 0;

export interface CatalogRow {
  id: string; name: string; download_gb: number; mem_gb: number; vision: boolean; think: boolean; tools: boolean;
  installed: boolean; fit: "fast" | "fits" | "toobig"; recommended: boolean;
}
export interface LlmStatus {
  on: boolean; installed: string[]; backend: "cpu" | "vulkan" | "cuda"; runtime_ready: boolean;
  installing: { what: string; done: number; total: number } | null;
}
export interface LlmReply { content: string; reasoning?: string; tool_calls: { id: string; name: string; arguments: string }[] }

export const api = {
  boot: () => invoke<Opened>("wf_boot"),
  newFile: () => invoke<Opened>("wf_new"),
  open: (path: string) => invoke<Opened>("wf_open", { path }),
  save: (path: string, wf: Workflow) => invoke<{ saved: Workflow } | { conflict: Workflow }>("wf_save", { path, wf }),
  saveAs: (from: string, to: string, wf: Workflow) => invoke<Opened>("wf_save_as", { from, to, wf }),
  discard: (path: string) => invoke<void>("wf_discard", { path }),
  mcpPath: () => invoke<string>("mcp_path"),
  live: (path: string, untitled: boolean, dirty: boolean, selected: string[], wf: Workflow) =>
    invoke<void>("wf_live", { path, untitled, dirty, selected, wf }),
  apply: (wf: Workflow, op: string, args: unknown) => invoke<{ wf: Workflow; result: unknown }>("wf_apply", { wf, op, args }),
  reply: (id: string, ok?: unknown, err?: string) => invoke<void>("wf_reply", { id, ok, err }),
  modelStatus: () => invoke<{ installed: boolean; on: boolean; installing: { done: number; total: number } | null }>("model_status"),
  modelInstall: () => invoke<void>("model_install"),
  modelCancel: () => invoke<void>("model_cancel"),
  modelRemove: () => invoke<void>("model_remove"),
  modelSetOn: (on: boolean) => invoke<void>("model_set_on", { on }),
  /** Probability of each option, in order (English only). */
  sysInfo: () => invoke<{ ram_gb: number | null; gpus: { name: string; vendor: string; vram_gb: number | null }[] }>("sys_info"),
  llmCatalog: (ramGb?: number, vramGb?: number | null) => invoke<CatalogRow[]>("llm_catalog", { ramGb, vramGb: vramGb ?? undefined }),
  llmStatus: () => invoke<LlmStatus>("llm_status"),
  llmInstall: (id: string, backend: "cpu" | "vulkan" | "cuda") => invoke<void>("llm_install", { id, backend }),
  llmRemove: (id: string) => invoke<void>("llm_remove", { id }),
  llmSetOn: (on: boolean) => invoke<void>("llm_set_on", { on }),
  runtimeSet: (backend: "cpu" | "vulkan" | "cuda") => invoke<void>("runtime_set", { backend }),
  /** One chat turn. With `on`, each new piece of reasoning (r) and answer (c) arrives while it is written. */
  llmChat: async (model: string, messages: unknown[], think?: boolean, tools?: unknown[], keep = false, on?: OnDelta) => {
    if (!on) return invoke<LlmReply>("llm_chat", { model, messages, think, tools, keep });
    const streamId = `s${Date.now()}-${++streams}`;
    const stop = await listen<{ id: string; r: string; c: string }>("llm-delta", (e) => { if (e.payload.id === streamId) on(e.payload.r, e.payload.c); });
    try {
      return await invoke<LlmReply>("llm_chat", { model, messages, think, tools, keep, streamId });
    } finally {
      stop();
    }
  },
  imageCatalog: (ramGb?: number, vramGb?: number | null) => invoke<ImageRow[]>("image_catalog", { ramGb, vramGb: vramGb ?? undefined }),
  imageStatus: () => invoke<ImageStatus>("image_status"),
  imageInstallSize: (id: string, backend: "cpu" | "vulkan" | "cuda") => invoke<number>("image_install_size", { id, backend }),
  imageInstall: (id: string, backend: "cpu" | "vulkan" | "cuda", vramGb: number | null) => invoke<void>("image_install", { id, backend, vramGb: vramGb ?? undefined }),
  upscalerInstall: () => invoke<void>("upscaler_install"),
  imageRemove: (id: string) => invoke<void>("image_remove", { id }),
  imageSetOn: (on: boolean) => invoke<void>("image_set_on", { on }),
  /** Make a Gen Image node's images; returns the files. Progress comes as "image-progress" events. */
  imageGen: (node: string, cfg: unknown, prompt: string, image: string | null, keep = false) =>
    invoke<string[]>("image_gen", { node, cfg, prompt, image: image ?? undefined, keep }),
  imageCancel: () => invoke<void>("image_cancel"),
  saveFile: (from: string, to: string) => invoke<void>("save_file", { from, to }),
  saveText: (to: string, text: string) => invoke<void>("save_text", { to, text }),
  saveFiles: (from: string[], dir: string) => invoke<number>("save_files", { from, dir }),
  check: (wf: Workflow) => invoke<unknown[]>("wf_check", { wf }),
  readAttachment: (path: string) => invoke<Att>("read_attachment", { path }),
  modelDecide: (state: string, question: string, options: { name: string; means: string }[], keep = false) =>
    invoke<number[]>("model_decide", { state, question, options, keep }),
};

export interface AiRequest { id: string; op: string; args: unknown }
export const onAiRequest = (cb: (r: AiRequest) => void) => listen<AiRequest>("ai-request", (e) => cb(e.payload));

export const onFileChanged = (cb: (c: { path: string; wf: Workflow }) => void) =>
  listen<{ path: string; wf: Workflow }>("file-changed", (e) => cb(e.payload));
