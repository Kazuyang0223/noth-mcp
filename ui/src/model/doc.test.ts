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

describe("frames", () => {
  async function setup() {
    const m = await import("./doc");
    let w = m.addNode({ noth: 2, name: "f", nodes: [], edges: [] }, "task", [100, 100]);
    w = m.addNode(w, "task", [600, 100]);
    w = m.addFrame(w, [50, 50], [400, 300]);
    return { m, w };
  }
  it("refit puts fully-contained nodes in the frame", async () => {
    const { m, w } = await setup();
    const out = m.refitFrames(w, () => [230, 120]);
    expect(out.frames![0].nodes).toEqual(["n1"]);
  });
  it("moving a frame moves its nodes", async () => {
    const { m, w } = await setup();
    const out = m.moveFrame(m.refitFrames(w, () => [230, 120]), "f1", [10, 20]);
    expect(out.frames![0].pos).toEqual([60, 70]);
    expect(out.nodes[0].pos).toEqual([110, 120]);
    expect(out.nodes[1].pos).toEqual([600, 100]);
  });
  it("deleting a node removes it from frames; deleting a frame keeps nodes", async () => {
    const { m, w } = await setup();
    const fitted = m.refitFrames(w, () => [230, 120]);
    expect(m.removeItems(fitted, ["n1"]).frames![0].nodes).toEqual([]);
    const gone = m.removeItems(fitted, ["f1"]);
    expect(gone.frames).toEqual([]);
    expect(gone.nodes.length).toBe(2);
  });
});

describe("decision wiring", () => {
  it("wire and unwire connect an input value to an output", async () => {
    const m = await import("./doc");
    let w = m.addNode({ noth: 2, name: "d", nodes: [], edges: [] }, "decision", [0, 0]);
    w = m.addCase(w, "n1", "A");
    w = m.addCase(w, "n1", "B");
    w = m.wire(w, "n1", "A", "o1");
    w = m.wire(w, "n1", "B", "o1");
    expect(w.nodes[0].rules).toEqual([{ when: ["A", "B"], out: "o1" }]);
    expect(m.caseList(w.nodes[0])).toEqual(["A", "B"]);
    w = m.unwire(w, "n1", "A", "o1");
    expect(w.nodes[0].rules).toEqual([{ when: ["B"], out: "o1" }]);
    w = m.removeCase(w, "n1", "B");
    expect(w.nodes[0].rules ?? []).toEqual([]);
    expect(m.caseList(w.nodes[0])).toEqual(["A"]);
  });
});

describe("task wiring (match mode)", () => {
  it("wires result values to outputs through each output's when list", async () => {
    const m = await import("./doc");
    let w = m.addNode({ noth: 2, name: "t", nodes: [], edges: [] }, "task", [0, 0]);
    w = m.addPort(w, "n1", "out"); // o2
    w = m.taskAddCase(w, "n1", "ok");
    w = m.taskAddCase(w, "n1", "fail");
    w = m.taskWire(w, "n1", "ok", "o1");
    w = m.taskWire(w, "n1", "fail", "o2");
    w = m.taskWire(w, "n1", "ok", "o2");
    const out = (id: string) => w.nodes[0].out!.find((p) => p.id === id)!;
    expect(out("o1").when).toEqual(["ok"]);
    expect(out("o2").when).toEqual(["fail", "ok"]);
    expect(m.taskCaseList(w.nodes[0])).toEqual(["ok", "fail"]);
    w = m.taskUnwire(w, "n1", "ok", "o2");
    expect(out("o2").when).toEqual(["fail"]);
    w = m.taskRenameCase(w, "n1", "fail", "error");
    expect(out("o2").when).toEqual(["error"]);
    w = m.taskRemoveCase(w, "n1", "error");
    expect(out("o2").when ?? []).toEqual([]);
    expect(m.taskCaseList(w.nodes[0])).toEqual(["ok"]);
  });
});

describe("AI edits on screen", () => {
  it("are unsaved and can be undone", async () => {
    const m = await import("./doc");
    m.useDoc.getState().load({ path: "x.json", wf: { noth: 2, name: "a", nodes: [], edges: [] }, untitled: false, recent: [] });
    const next = m.addNode(m.useDoc.getState().wf, "task", [0, 0]);
    m.useDoc.getState().aiEdit(next);
    expect(m.useDoc.getState().dirty).toBe(true);
    expect(m.useDoc.getState().aiTouched.ids).toEqual(["n1"]);
    m.useDoc.getState().undo();
    expect(m.useDoc.getState().wf.nodes).toEqual([]);
  });
});
