import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Changed, Commit, Event, Fields, GraphView, ProjectMeta, PutReq } from "./types";

export const api = {
  listProjects: () => invoke<ProjectMeta[]>("list_projects"),
  createProject: (name: string) => invoke<ProjectMeta>("create_project", { name }),
  load: (id: string) => invoke<GraphView>("load", { id }),
  put: (id: string, req: PutReq) => invoke<{ map: Record<string, string> }>("put", { id, req }),
  set: (id: string, node: string, f: Fields) => invoke<void>("set", { id, req: { id: node, ...f } }),
  pick: (id: string, node: string, to: string[]) => invoke<void>("pick", { id, node, to }),
  start: (id: string, nodes: string[]) => invoke<void>("start", { id, nodes }),
  stop: (id: string, nodes: string[]) => invoke<void>("stop", { id, nodes }),
  answer: (id: string, node: string, a: string) => invoke<void>("answer", { id, node, a }),
  commit: (id: string, m: string) => invoke<Commit>("commit", { id, m }),
  history: (id: string) => invoke<Event[]>("history", { id }),
  graphAt: (id: string, seq: number) => invoke<GraphView>("graph_at", { id, seq }),
  exportTo: (id: string, path: string) => invoke<void>("export", { id, path }),
  importFrom: (path: string) => invoke<ProjectMeta>("import", { path }),
  mcpPath: () => invoke<string>("mcp_path"),
};

export const onGraphChanged = (cb: (c: Changed) => void) => listen<Changed>("graph-changed", (e) => cb(e.payload));
