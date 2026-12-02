import { describe, expect, it } from "vitest";
import { addNode } from "./doc";
import { aiOptions, pickOut } from "./ai";
import type { Workflow } from "./types";

const base = (): Workflow => addNode({ noth: 2, name: "t", nodes: [], edges: [] }, "ai", [0, 0]);

describe("ai helpers", () => {
  it("new ai node is yes/no with threshold 0.8", () => {
    const n = base().nodes[0];
    expect(n.ai).toEqual({ mode: "yesno", question: "", threshold: 0.8 });
    expect(n.out!.map((p) => p.id)).toEqual(["done", "yes", "no"]);
  });

  it("pickOut yes/no uses the threshold", () => {
    const n = base().nodes[0];
    expect(pickOut(n, [0.79, 0.21])).toBe("no");
    expect(pickOut(n, [0.8, 0.2])).toBe("yes");
  });

  it("pickOut choice takes the most likely option", () => {
    const n = { ...base().nodes[0], ai: { mode: "choice" as const, question: "" },
      out: [{ id: "done", type: "bool" as const }, { id: "o1", type: "sig" as const }, { id: "o2", type: "sig" as const }, { id: "o3", type: "sig" as const }] };
    expect(pickOut(n, [0.1, 0.7, 0.2])).toBe("o2");
  });

  it("aiOptions lists the answers in order with their meaning", () => {
    const n = { ...base().nodes[0], out: [{ id: "done", type: "bool" as const }, { id: "yes", type: "sig" as const, name: "yes", means: "safe" }, { id: "no", type: "sig" as const, name: "no" }] };
    expect(aiOptions(n)).toEqual([{ id: "yes", name: "yes", means: "safe" }, { id: "no", name: "no", means: "" }]);
  });
});
