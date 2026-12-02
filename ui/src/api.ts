import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Opened, Workflow } from "./model/types";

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
  modelDecide: (state: string, question: string, options: { name: string; means: string }[], keep = false) =>
    invoke<number[]>("model_decide", { state, question, options, keep }),
};

export interface AiRequest { id: string; op: string; args: unknown }
export const onAiRequest = (cb: (r: AiRequest) => void) => listen<AiRequest>("ai-request", (e) => cb(e.payload));

export const onFileChanged = (cb: (c: { path: string; wf: Workflow }) => void) =>
  listen<{ path: string; wf: Workflow }>("file-changed", (e) => cb(e.payload));
