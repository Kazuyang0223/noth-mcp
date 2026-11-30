// Mirrors crates/noth-core model (serde names).
export type Status = "todo" | "run" | "done" | "err" | "ask" | "off";
export type NodeKind = "task" | "branch" | "and" | "or";
export type EdgeKind = "flow" | "start" | "stop";
export type Actor = "ai" | "user" | "sys";
export type Drift = "skip" | "add" | "redo" | "revive";

export interface GNode {
  id: string;
  k: NodeKind;
  title: string;
  body?: string;
  s: Status;
  result?: string;
  err?: string;
  q?: string;
  a?: string;
  files?: string[];
  tags?: string[];
  pct?: number;
  by: Actor;
  mode?: "user" | "ai";
  t0?: string;
  t1?: string;
  pos?: [number, number];
  paused?: boolean;
  offBy?: "pick" | "manual";
  picked?: string[];
  drift?: Drift[];
}

export interface GEdge {
  id: string;
  from: string;
  to: string;
  k: EdgeKind;
  on: boolean;
  label?: string;
}

export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
  next_n: number;
  next_e: number;
  seq: number;
}

export interface Commit { c: number; seq: number; m: string; by: Actor; ts: string }
export interface Diff { added: string[]; changed: string[] }
export interface GraphView { graph: Graph; ready: string[]; drift: number; commits: Commit[]; diff?: Diff }
export interface ProjectMeta { id: string; name: string; updated: string }
export interface Event { seq: number; ts: string; by: Actor; op: string; id?: string; v?: unknown }
export interface Changed { project: string; seq: number; by: Actor }

export type Fields = Partial<Pick<GNode, "title" | "body" | "s" | "result" | "err" | "q" | "a" | "files" | "tags" | "pct" | "pos">>;
export interface NodeIn extends Fields { id?: string; ref?: string; after?: string[]; k?: NodeKind; mode?: "user" | "ai" }
export interface EdgeIn { id?: string; from?: string; to?: string; k?: EdgeKind; on?: boolean; label?: string }
export interface PutReq { nodes?: NodeIn[]; edges?: EdgeIn[] }
