import { describe, expect, it } from "vitest";
import { addNode } from "./doc";
import { aiOptions, pickOut } from "./ai";
import type { Workflow } from "./types";

const base = (): Workflow => addNode({ noth: 2, name: "t", nodes: [], edges: [] }, "ai", [0, 0]);

describe("ai helpers", () => {
  it("new ai node is True/False with threshold 0.8", () => {
    const n = base().nodes[0];
    expect(n.ai).toEqual({ mode: "truefalse", question: "", threshold: 0.8 });
    expect(n.out!.map((p) => p.id)).toEqual(["done", "true", "false"]);
  });

  it("pickOut True/False uses the threshold", () => {
    const n = base().nodes[0];
    expect(pickOut(n, [0.79, 0.21])).toBe("false");
    expect(pickOut(n, [0.8, 0.2])).toBe("true");
  });

  it("pickOut choice takes the most likely option", () => {
    const n = { ...base().nodes[0], ai: { mode: "choice" as const, question: "" },
      out: [{ id: "done", type: "bool" as const }, { id: "o1", type: "sig" as const }, { id: "o2", type: "sig" as const }, { id: "o3", type: "sig" as const }] };
    expect(pickOut(n, [0.1, 0.7, 0.2])).toBe("o2");
  });

  it("aiOptions lists the answers in order with their meaning", () => {
    const n = { ...base().nodes[0], out: [{ id: "done", type: "bool" as const }, { id: "true", type: "sig" as const, name: "true", means: "safe" }, { id: "false", type: "sig" as const, name: "false" }] };
    expect(aiOptions(n)).toEqual([{ id: "true", name: "true", means: "safe" }, { id: "false", name: "false", means: "" }]);
  });
});

import { addAiOption, removeAiOption, setAiMode } from "./ai";
import { connect } from "./doc";

describe("ai edits", () => {
  const withEdges = (): Workflow => {
    let w = addNode(addNode(base(), "task", [0, 0]), "task", [0, 0]); // n1 ai, n2 task, n3 task
    w = connect(w, ["n1", "true"], ["n2", "i1"]);
    w = connect(w, ["n1", "done"], ["n3", "en"]);
    return w;
  };

  it("switching to choice gives two named options and drops edges on the old answers only", () => {
    const w = setAiMode(withEdges(), "n1", "choice");
    const n = w.nodes[0];
    expect(n.ai!.mode).toBe("choice");
    expect(aiOptions(n).map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(aiOptions(n).every((o) => o.name.length > 0)).toBe(true);
    expect(w.edges.map((e) => e.from[1])).toEqual(["done"]);
    expect(n.ai!.question).toBe("");
  });

  it("switching back to True/False restores true and false", () => {
    let w = setAiMode(withEdges(), "n1", "choice");
    w = connect(w, ["n1", "o2"], ["n2", "i1"]);
    w = setAiMode(w, "n1", "truefalse");
    expect(aiOptions(w.nodes[0]).map((o) => o.id)).toEqual(["true", "false"]);
    expect(w.nodes[0].ai!.threshold).toBe(0.8);
    expect(w.edges.map((e) => e.from[1])).toEqual(["done"]);
  });

  it("same mode is a no-op", () => {
    const w = withEdges();
    expect(setAiMode(w, "n1", "truefalse")).toBe(w);
  });

  it("addAiOption stops at 10", () => {
    let w = setAiMode(base(), "n1", "choice");
    for (let i = 0; i < 12; i++) w = addAiOption(w, "n1");
    expect(aiOptions(w.nodes[0]).length).toBe(10);
  });

  it("removeAiOption keeps at least 2 and drops the option's edges", () => {
    let w = setAiMode(addNode(base(), "task", [0, 0]), "n1", "choice");
    w = addAiOption(w, "n1");
    w = connect(w, ["n1", "o3"], ["n2", "i1"]);
    w = removeAiOption(w, "n1", "o3");
    expect(aiOptions(w.nodes[0]).length).toBe(2);
    expect(w.edges).toEqual([]);
    w = removeAiOption(w, "n1", "o2");
    expect(aiOptions(w.nodes[0]).length).toBe(2);
  });
});
