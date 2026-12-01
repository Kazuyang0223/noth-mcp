// Mirrors crates/noth-core/src/model.rs (the saved file format).
export type Kind =
  | "task" | "decision" | "and" | "or" | "not" | "xor" | "nor" | "nand" | "xnor"
  | "gate" | "emit" | "pulse" | "memory" | "run" | "stop";
export type PType = "sig" | "bool" | "any";
export type EType = "sig" | "bool";
export type Val = string | number | boolean;
export type XY = [number, number];
export type PortRef = [string, string];

export interface Port { id: string; type: PType; name?: string; when?: Val[]; value?: Val }
export interface Rule { when: Val[]; out: string; send?: Val }
export interface WNode {
  id: string;
  kind: Kind;
  title?: string;
  do?: string;
  in?: Port[];
  out?: Port[];
  mode?: "all" | "match";
  rules?: Rule[];
  value?: Val;
  pos?: XY;
}
export interface WEdge { id: string; from: PortRef; to: PortRef; type: EType; color?: string; via?: XY[] }
export interface Workflow { noth: 2; name: string; howToFollow?: string; nodes: WNode[]; edges: WEdge[] }
export interface Opened { path: string; wf: Workflow; untitled: boolean; recent: string[] }
