import { caseList } from "../model/doc";
import type { WNode, XY } from "../model/types";

/** On-screen node size: the measured size when the canvas has rendered it, else an estimate. */
const measured = new Map<string, XY>();
export const setMeasured = (id: string, s: XY) => measured.set(id, s);

export function estimateSize(n: WNode): XY {
  const m = measured.get(n.id);
  if (m) return m;
  const w = n.kind === "task" || n.kind === "ai" || n.kind === "llm" ? 230 : n.kind === "decision" ? 290 : 150;
  const rows = n.kind === "decision"
    ? 1 + Math.max(caseList(n).length, (n.out ?? []).length) + 1
    : Math.max((n.in ?? []).length, (n.out ?? []).length, 1);
  return [w, 34 + rows * 22 + 30];
}
