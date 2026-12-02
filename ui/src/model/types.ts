// Mirrors crates/noth-core/src/model.rs (the saved file format).
export type Kind =
  | "task" | "decision" | "and" | "or" | "not" | "xor" | "nor" | "nand" | "xnor"
  | "gate" | "emit" | "pulse" | "memory" | "run" | "stop" | "ai" | "output" | "llm" | "image";
export type PType = "sig" | "bool" | "any";
export type EType = "sig" | "bool";
export type Val = string | number | boolean;
export type XY = [number, number];
export type PortRef = [string, string];

/** ai outputs: `means` is "choose when" for that answer. */
export interface Port { id: string; type: PType; name?: string; when?: Val[]; value?: Val; means?: string }
export type AiMode = "truefalse" | "choice";
export interface AiCfg { mode: AiMode; question: string; threshold?: number }
/** LLM node: which installed model, and reasoning ON/OFF. */
export interface LlmCfg { model: string; think?: boolean }
/** Gen Image node settings (instructions are in `do`). */
export interface ImageCfg {
  model: string;
  ratio: string;
  quality: string;
  count: number;
  format: string;
  jpeg_quality?: number;
  seed?: number;
  negative?: string;
  use_ref?: boolean;
  strength?: number;
  steps?: number;
  guidance?: number;
}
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
  /** decision: input values listed on its left side */
  cases?: Val[];
  value?: Val;
  /** ai: the question and how to answer it */
  ai?: AiCfg;
  /** llm: model and reasoning (instructions are in `do`) */
  llm?: LlmCfg;
  /** image: Gen Image settings */
  image?: ImageCfg;
  /** run: attached files (absolute paths) */
  files?: string[];
  pos?: XY;
}
export interface WEdge { id: string; from: PortRef; to: PortRef; type: EType; color?: string; via?: XY[] }
export interface Frame { id: string; name: string; note?: string; nodes: string[]; pos: XY; size: XY; color?: string }
export interface Workflow { noth: 2; name: string; howToFollow?: string; nodes: WNode[]; edges: WEdge[]; frames?: Frame[] }
export interface Opened { path: string; wf: Workflow; untitled: boolean; recent: string[] }
