import { describe, expect, it } from "vitest";
import { layout, layoutKey } from "./layout";
import type { GEdge, GNode, Graph } from "../types";

const n = (id: string, extra: Partial<GNode> = {}): GNode => ({ id, k: "task", title: id, s: "todo", by: "ai", ...extra });
const e = (id: string, from: string, to: string, k: GEdge["k"] = "flow"): GEdge => ({ id, from, to, k, on: true });
const g = (nodes: GNode[], edges: GEdge[]): Graph => ({ nodes, edges, next_n: 99, next_e: 99, seq: 0 });

describe("layout", () => {
  it("layout_top_to_bottom", async () => {
    const p = await layout(g([n("n1"), n("n2")], [e("e1", "n1", "n2")]));
    expect(p.get("n2")!.y).toBeGreaterThan(p.get("n1")!.y);
  });

  it("layout_parallel_side_by_side", async () => {
    const p = await layout(g([n("n1"), n("n2"), n("n3")], [e("e1", "n1", "n2"), e("e2", "n1", "n3")]));
    expect(p.get("n2")!.y).toBe(p.get("n3")!.y);
    expect(p.get("n2")!.x).not.toBe(p.get("n3")!.x);
  });

  it("layout_respects_pos", async () => {
    const p = await layout(g([n("n1"), n("n2", { pos: [500, 7] })], [e("e1", "n1", "n2")]));
    expect(p.get("n2")).toEqual({ x: 500, y: 7 });
  });

  it("layout_ignores_start_edges_cycle", async () => {
    const p = await layout(g([n("n1"), n("n2")], [e("e1", "n1", "n2"), e("e2", "n2", "n1", "start")]));
    expect(p.get("n2")!.y).toBeGreaterThan(p.get("n1")!.y);
  });

  it("layout_key_ignores_status_but_not_structure", () => {
    const base = g([n("n1"), n("n2")], [e("e1", "n1", "n2")]);
    const statusOnly = g([n("n1", { s: "done", result: "x" }), n("n2", { s: "run", pct: 30 })], [e("e1", "n1", "n2")]);
    expect(layoutKey(statusOnly)).toBe(layoutKey(base));
    expect(layoutKey(g([n("n1"), n("n2"), n("n3")], [e("e1", "n1", "n2")]))).not.toBe(layoutKey(base));
    expect(layoutKey(g([n("n1"), n("n2", { pos: [1, 2] })], [e("e1", "n1", "n2")]))).not.toBe(layoutKey(base));
    expect(layoutKey(g([n("n1"), n("n2")], [e("e1", "n1", "n2", "start")]))).not.toBe(layoutKey(base));
  });

  it("layout_300_nodes_fast", async () => {
    const nodes = Array.from({ length: 300 }, (_, i) => n(`n${i + 1}`));
    const edges = nodes.slice(1).map((x, i) => e(`e${i}`, `n${Math.floor(i / 3) + 1}`, x.id));
    const t = performance.now();
    const p = await layout(g(nodes, edges));
    expect(p.size).toBe(300);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
