// Decisions AI node helpers (no React, no Tauri).
import { removeItems } from "./doc";
import { nextId } from "./kinds";
import type { AiCfg, AiMode, Port, WNode, Workflow } from "./types";

export const DEFAULT_AI: AiCfg = { mode: "truefalse", question: "", threshold: 0.8 };
export const MAX_OPTIONS = 10;
export const MIN_OPTIONS = 2;

export interface AiOption { id: string; name: string; means: string }

/** The answers, in output order (true/false, or the choice options). */
export function aiOptions(n: WNode): AiOption[] {
  return (n.out ?? [])
    .filter((p) => p.type !== "bool")
    .map((p) => ({ id: p.id, name: p.name ?? p.id, means: p.means ?? "" }));
}

/** Which output the model's probabilities pick. True/False: P(true) ≥ threshold → "true". */
export function pickOut(n: WNode, probs: number[]): string {
  const opts = aiOptions(n);
  if (n.ai?.mode !== "choice") return probs[0] >= (n.ai?.threshold ?? DEFAULT_AI.threshold!) ? "true" : "false";
  let best = 0;
  for (let i = 1; i < opts.length; i++) if ((probs[i] ?? 0) > (probs[best] ?? 0)) best = i;
  return opts[best]?.id ?? "";
}

const optName = (i: number) => `option ${i}`;

function mapNode(wf: Workflow, id: string, f: (n: WNode) => WNode): Workflow {
  return { ...wf, nodes: wf.nodes.map((n) => (n.id === id ? f(n) : n)) };
}

/** Switch True/False ↔ router. The answer outputs are replaced and their edges removed; done stays. */
export function setAiMode(wf: Workflow, id: string, mode: AiMode): Workflow {
  const n = wf.nodes.find((x) => x.id === id);
  if (!n || n.kind !== "ai" || (n.ai?.mode ?? "truefalse") === mode) return wf;
  const old = aiOptions(n).map((o) => `${id}.${o.id}`);
  const cleared = removeItems(wf, old);
  const bools = (n.out ?? []).filter((p) => p.type === "bool");
  const answers: Port[] = mode === "truefalse"
    ? [{ id: "true", type: "sig", name: "true" }, { id: "false", type: "sig", name: "false" }]
    : [{ id: "o1", type: "sig", name: optName(1) }, { id: "o2", type: "sig", name: optName(2) }];
  const ai: AiCfg = { mode, question: n.ai?.question ?? "", ...(mode === "truefalse" ? { threshold: DEFAULT_AI.threshold } : {}) };
  return mapNode(cleared, id, (x) => ({ ...x, ai, out: [...bools, ...answers] }));
}

/** Router: add an option (at most 10). */
export function addAiOption(wf: Workflow, id: string): Workflow {
  return mapNode(wf, id, (n) => {
    if (n.ai?.mode !== "choice" || aiOptions(n).length >= MAX_OPTIONS) return n;
    const pid = nextId("o", (n.out ?? []).map((p) => p.id));
    return { ...n, out: [...(n.out ?? []), { id: pid, type: "sig", name: optName(aiOptions(n).length + 1) }] };
  });
}

/** Router: remove an option and its edges (at least 2 stay). */
export function removeAiOption(wf: Workflow, id: string, port: string): Workflow {
  const n = wf.nodes.find((x) => x.id === id);
  if (!n || n.ai?.mode !== "choice" || aiOptions(n).length <= MIN_OPTIONS) return wf;
  return removeItems(wf, [`${id}.${port}`]);
}
