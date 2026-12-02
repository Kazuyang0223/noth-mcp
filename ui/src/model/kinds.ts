import defs from "../../../schema/kinds.json";
import type { Kind, Port, PType, WNode, XY } from "./types";
import { DEFAULT_IMAGE } from "./imagecfg";

export interface KindDef { in: Port[]; out: Port[]; addIn: PType | null; addOut: PType | null; mode?: "all" | "match" }
export const KINDS = defs as unknown as Record<Kind, KindDef>;
export const ALL_KINDS = Object.keys(KINDS) as Kind[];
export const isJoin = (k: Kind) => k === "and" || k === "or";
export const isLogic = (k: Kind) => ["and", "or", "not", "xor", "nor", "nand", "xnor"].includes(k);

const clonePorts = (p: Port[]) => p.map((x) => ({ ...x }));

export function newNode(kind: Kind, id: string, pos: XY): WNode {
  const d = KINDS[kind];
  const n: WNode = { id, kind, in: clonePorts(d.in), out: clonePorts(d.out), pos: [Math.round(pos[0]), Math.round(pos[1])] };
  if (d.mode) n.mode = d.mode;
  if (kind === "ai") n.ai = { mode: "truefalse", question: "", threshold: 0.8 };
  if (kind === "llm") n.llm = { model: "" };
  if (kind === "image") n.image = { ...DEFAULT_IMAGE };
  return n;
}

/** Next free "<prefix><n>" id. */
export function nextId(prefix: string, ids: Iterable<string>): string {
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

/** Node categories (palette groups and node colors). */
export type Category = "flow" | "logic" | "signal" | "ai" | "organize";
export const GROUPS: { key: Category; kinds: (Kind | "frame")[] }[] = [
  { key: "flow", kinds: ["run", "task", "decision", "output", "stop"] },
  { key: "ai", kinds: ["ai", "llm", "image"] },
  { key: "logic", kinds: ["and", "or", "not", "xor", "nor", "nand", "xnor"] },
  { key: "signal", kinds: ["gate", "pulse", "emit", "memory"] },
  { key: "organize", kinds: ["frame"] },
];
export const categoryOf = (k: Kind | "frame"): Category => GROUPS.find((g) => g.kinds.includes(k))?.key ?? "flow";
