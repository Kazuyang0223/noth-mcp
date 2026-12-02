// Decisions AI node helpers (no React, no Tauri).
import type { AiCfg, WNode } from "./types";

export const DEFAULT_AI: AiCfg = { mode: "yesno", question: "", threshold: 0.8 };
export const MAX_OPTIONS = 10;
export const MIN_OPTIONS = 2;

export interface AiOption { id: string; name: string; means: string }

/** The answers, in output order (yes/no, or the choice options). */
export function aiOptions(n: WNode): AiOption[] {
  return (n.out ?? [])
    .filter((p) => p.type !== "bool")
    .map((p) => ({ id: p.id, name: p.name ?? p.id, means: p.means ?? "" }));
}

/** Which output the model's probabilities pick. yes/no: P(yes) ≥ threshold → "yes". */
export function pickOut(n: WNode, probs: number[]): string {
  const opts = aiOptions(n);
  if (n.ai?.mode !== "choice") return probs[0] >= (n.ai?.threshold ?? DEFAULT_AI.threshold!) ? "yes" : "no";
  let best = 0;
  for (let i = 1; i < opts.length; i++) if ((probs[i] ?? 0) > (probs[best] ?? 0)) best = i;
  return opts[best]?.id ?? "";
}
