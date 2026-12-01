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
};

export const onFileChanged = (cb: (c: { path: string; wf: Workflow }) => void) =>
  listen<{ path: string; wf: Workflow }>("file-changed", (e) => cb(e.payload));
