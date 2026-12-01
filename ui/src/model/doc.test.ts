import { beforeEach, describe, expect, it } from "vitest";
import { addNode, connect, removeItems, useDoc } from "./doc";
import type { Workflow } from "./types";

const empty = (): Workflow => ({ noth: 2, name: "d", nodes: [], edges: [] });

function twoTasks() {
  let w = addNode(empty(), "run", [0, 0]);
  w = addNode(w, "task", [0, 100]);
  w = connect(w, ["n1", "o1"], ["n2", "i1"]);
  return w;
}

describe("doc", () => {
  beforeEach(() => useDoc.getState().load({ path: "x.json", wf: empty(), untitled: false, recent: [] }));

  it("undo/redo restores", () => {
    const d = useDoc.getState();
    d.edit((w) => addNode(w, "task", [0, 0]));
    expect(useDoc.getState().wf.nodes.length).toBe(1);
    expect(useDoc.getState().dirty).toBe(true);
    useDoc.getState().undo();
    expect(useDoc.getState().wf.nodes.length).toBe(0);
    expect(useDoc.getState().dirty).toBe(false);
    useDoc.getState().redo();
    expect(useDoc.getState().wf.nodes.length).toBe(1);
  });

  it("delete node cascades edges", () => {
    const w = removeItems(twoTasks(), ["n1"]);
    expect(w.nodes.map((n) => n.id)).toEqual(["n2"]);
    expect(w.edges).toEqual([]);
  });

  it("delete port cascades edges", () => {
    const w = removeItems(twoTasks(), ["n2.i1"]);
    expect(w.nodes[1].in!.some((p) => p.id === "i1")).toBe(false);
    expect(w.edges).toEqual([]);
  });

  it("connect rejects sig→bool with reason", () => {
    const w = twoTasks();
    expect(() => connect(w, ["n1", "o1"], ["n2", "en"])).toThrow(/sig|bool|ON\/OFF/i);
  });

  it("external merge does not mark dirty when equal", () => {
    const theirs = twoTasks();
    useDoc.getState().external(theirs);
    expect(useDoc.getState().dirty).toBe(false);
    expect(useDoc.getState().wf.nodes.length).toBe(2);
  });

  it("external merge keeps user edits dirty", () => {
    useDoc.getState().edit((w) => addNode(w, "memory", [0, 0]));
    useDoc.getState().external(twoTasks());
    const s = useDoc.getState();
    expect(s.dirty).toBe(true);
    expect(s.wf.nodes.map((n) => n.kind).sort()).toEqual(["memory", "run", "task"]);
  });

  it("saved() keeps edits made while the save was in flight", () => {
    useDoc.getState().edit((w) => addNode(w, "task", [0, 0]));
    const sent = useDoc.getState().wf;
    useDoc.getState().edit((w) => addNode(w, "memory", [0, 0]));
    useDoc.getState().saved(sent, sent);
    const s = useDoc.getState();
    expect(s.wf.nodes.length).toBe(2);
    expect(s.dirty).toBe(true);
  });
});

describe("copy/paste", () => {
  it("pastes copies with new ids at the given point, keeping inner edges", async () => {
    const { copyItems, pasteItems } = await import("./doc");
    let w = addNode({ noth: 2, name: "c", nodes: [], edges: [] }, "run", [100, 100]);
    w = addNode(w, "task", [400, 150]);
    w = addNode(w, "task", [700, 150]);
    w = connect(w, ["n1", "o1"], ["n2", "i1"]);
    w = connect(w, ["n2", "o1"], ["n3", "i1"]);
    const clip = copyItems(w, ["n1", "n2"]);
    expect(clip.edges.length).toBe(1); // n2→n3 leaves the selection, so it is not copied
    const { wf: out, ids } = pasteItems(w, clip, [1000, 500]);
    expect(ids).toEqual(["n4", "n5"]);
    const n4 = out.nodes.find((n) => n.id === "n4")!;
    expect(n4.pos).toEqual([1000, 500]);
    expect(out.nodes.find((n) => n.id === "n5")!.pos).toEqual([1300, 550]);
    expect(out.edges.some((e) => e.from[0] === "n4" && e.to[0] === "n5")).toBe(true);
    expect(out.edges.length).toBe(3);
  });
});
