import type { ELK as ElkT } from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import type { GNode, Graph } from "../types";

let elkP: Promise<ElkT> | null = null;
/** ELK in a Web Worker when available (keeps the UI responsive on big plans); in-thread otherwise (tests). */
function elk(): Promise<ElkT> {
  return (elkP ??=
    typeof Worker !== "undefined"
      ? import("elkjs/lib/elk-api.js").then((m) => new m.default({ workerFactory: () => new Worker(workerUrl) }) as ElkT)
      : import("elkjs/lib/elk.bundled.js").then((m) => new m.default() as ElkT));
}

export const nodeSize = (n: Pick<GNode, "k">) =>
  n.k === "and" || n.k === "or" ? { w: 76, h: 40 } : n.k === "branch" ? { w: 200, h: 60 } : { w: 230, h: 68 };

/** Everything that affects positions (ids, kinds, manual pos, flow edges). Status changes don't. */
export function layoutKey(g: Graph): string {
  return JSON.stringify([
    g.nodes.map((n) => [n.id, n.k, n.pos ?? null]),
    g.edges.filter((e) => e.k === "flow").map((e) => [e.id, e.from, e.to]),
  ]);
}

/** Top→bottom layered layout (flow edges only); manual `pos` wins. Returns top-left positions. */
export async function layout(g: Graph): Promise<Map<string, { x: number; y: number }>> {
  const ids = new Set(g.nodes.map((n) => n.id));
  const res = await (await elk()).layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.layered.spacing.nodeNodeBetweenLayers": "56",
      "elk.spacing.nodeNode": "36",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    },
    children: g.nodes.map((n) => ({ id: n.id, width: nodeSize(n).w, height: nodeSize(n).h })),
    edges: g.edges
      .filter((e) => e.k === "flow" && ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  });
  const out = new Map<string, { x: number; y: number }>();
  for (const c of res.children ?? []) out.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
  for (const n of g.nodes) if (n.pos) out.set(n.id, { x: n.pos[0], y: n.pos[1] });
  return out;
}
