import { describe, expect, it } from "vitest";
import { merge3 } from "./merge";
import type { Workflow } from "./types";

const base: Workflow = {
  noth: 2, name: "m",
  nodes: [
    { id: "n1", kind: "run", out: [{ id: "o1", type: "sig" }] },
    { id: "n2", kind: "task", title: "A", do: "a", in: [{ id: "i1", type: "sig" }], out: [{ id: "o1", type: "sig" }] },
    { id: "n3", kind: "task", title: "B", in: [{ id: "i1", type: "sig" }], out: [{ id: "o1", type: "sig" }] },
  ],
  edges: [{ id: "e1", from: ["n1", "o1"], to: ["n2", "i1"], type: "sig" }],
};
const clone = (w: Workflow): Workflow => JSON.parse(JSON.stringify(w));
const node = (w: Workflow, id: string) => w.nodes.find((n) => n.id === id);

describe("merge3", () => {
  it("keeps user edits on other nodes", () => {
    const mine = clone(base); node(mine, "n3")!.title = "B (user)";
    const theirs = clone(base); node(theirs, "n2")!.title = "A (ai)";
    const m = merge3(base, mine, theirs);
    expect(node(m, "n2")!.title).toBe("A (ai)");
    expect(node(m, "n3")!.title).toBe("B (user)");
  });

  it("ai wins same field, user keeps other fields of that node", () => {
    const mine = clone(base); node(mine, "n2")!.title = "user"; node(mine, "n2")!.do = "user do";
    const theirs = clone(base); node(theirs, "n2")!.title = "ai";
    const m = merge3(base, mine, theirs);
    expect(node(m, "n2")!.title).toBe("ai");
    expect(node(m, "n2")!.do).toBe("user do");
  });

  it("ai delete removes user-edited node and its edges", () => {
    const mine = clone(base); node(mine, "n2")!.title = "user";
    const theirs = clone(base); theirs.nodes = theirs.nodes.filter((n) => n.id !== "n2"); theirs.edges = [];
    const m = merge3(base, mine, theirs);
    expect(node(m, "n2")).toBeUndefined();
    expect(m.edges).toEqual([]);
  });

  it("user delete + ai change restores", () => {
    const mine = clone(base); mine.nodes = mine.nodes.filter((n) => n.id !== "n3");
    const theirs = clone(base); node(theirs, "n3")!.title = "ai";
    expect(node(merge3(base, mine, theirs), "n3")!.title).toBe("ai");
  });

  it("user delete without ai change stays deleted", () => {
    const mine = clone(base); mine.nodes = mine.nodes.filter((n) => n.id !== "n3");
    expect(node(merge3(base, mine, clone(base)), "n3")).toBeUndefined();
  });

  it("id clash renumbers mine and remaps edges", () => {
    const mine = clone(base);
    mine.nodes.push({ id: "n4", kind: "task", title: "mine", in: [{ id: "i1", type: "sig" }] });
    mine.edges.push({ id: "e2", from: ["n3", "o1"], to: ["n4", "i1"], type: "sig" });
    const theirs = clone(base);
    theirs.nodes.push({ id: "n4", kind: "task", title: "ai", in: [{ id: "i1", type: "sig" }] });
    theirs.edges.push({ id: "e2", from: ["n2", "o1"], to: ["n4", "i1"], type: "sig" });
    const m = merge3(base, mine, theirs);
    expect(node(m, "n4")!.title).toBe("ai");
    const mineNode = m.nodes.find((n) => n.title === "mine")!;
    expect(mineNode.id).toBe("n5");
    const e = m.edges.find((x) => x.to[0] === "n5")!;
    expect(e.from).toEqual(["n3", "o1"]);
    expect(e.id).not.toBe("e2");
    expect(m.edges.find((x) => x.id === "e2")!.from).toEqual(["n2", "o1"]);
  });

  it("drops user edges that became invalid so the result can be saved", () => {
    const b: Workflow = { noth: 2, name: "v", nodes: [
      { id: "r", kind: "run", out: [{ id: "o1", type: "sig" }] },
      { id: "m", kind: "memory", in: [{ id: "i1", type: "bool" }], out: [{ id: "o1", type: "bool" }] },
      { id: "a", kind: "and", in: [{ id: "i1", type: "any" }, { id: "i2", type: "any" }], out: [{ id: "o1", type: "any" }] },
    ], edges: [] };
    const mine = clone(b); mine.edges.push({ id: "e1", from: ["m", "o1"], to: ["a", "i1"], type: "bool" });
    const theirs = clone(b); theirs.edges.push({ id: "e1", from: ["r", "o1"], to: ["a", "i2"], type: "sig" });
    const m = merge3(b, mine, theirs);
    expect(new Set(m.edges.filter((e) => e.from[0] === "a" || e.to[0] === "a").map((e) => e.type)).size).toBe(1);
    expect(m.edges.some((e) => e.from[0] === "r")).toBe(true);
  });
});
