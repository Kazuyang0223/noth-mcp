import { beforeEach, describe, expect, it } from "vitest";
import { addNode, connect, patchNode } from "../model/doc";
import type { Workflow } from "../model/types";
import { EDGE_MS } from "./engine";
import { useSim } from "./useSim";

/** run1 → ai2 and run3 → ai4 (both ask at the same moment). */
function two(): Workflow {
  let w: Workflow = { noth: 2, name: "t", nodes: [], edges: [] };
  for (const k of ["run", "ai", "run", "ai"] as const) w = addNode(w, k, [0, 0]);
  w = patchNode(w, "n1", { value: "a" });
  w = patchNode(w, "n3", { value: "b" });
  w = connect(w, ["n1", "o1"], ["n2", "i1"]);
  w = connect(w, ["n3", "o1"], ["n4", "i1"]);
  return w;
}

const flush = () => new Promise((r) => setTimeout(r, 0));
/** tick() advances at most 100 ms per frame. */
const ticks = (w: Workflow, ms: number) => { for (let t = 0; t < ms; t += 50) useSim.getState().tick(w, 50); };

describe("useSim: Decisions AI", () => {
  beforeEach(() => {
    useSim.getState().setDecider(null);
    useSim.getState().reset(two());
  });

  it("asks the model one question at a time", async () => {
    const w = two();
    const calls: string[] = [];
    const pending: ((out: string) => void)[] = [];
    useSim.getState().setDecider((n) => {
      calls.push(n.id);
      return new Promise((res) => pending.push(res));
    });
    useSim.getState().fire(w, "n1");
    useSim.getState().fire(w, "n3");
    ticks(w, EDGE_MS + 100);
    await flush();
    expect(calls).toEqual(["n2"]);
    expect(useSim.getState().state.nodes.n2.status).toBe("run");
    expect(useSim.getState().state.nodes.n4.status).toBe("wait");
    pending[0]("yes");
    await flush();
    expect(calls).toEqual(["n2", "n4"]);
    expect(useSim.getState().state.nodes.n2.status).toBe("done");
    pending[1]("no");
    await flush();
    expect(useSim.getState().state.nodes.n4.status).toBe("done");
  });

  it("without a model (OFF or not installed) it picks at random without asking", async () => {
    const w = two();
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    expect(useSim.getState().state.nodes.n2.status).toBe("done");
  });

  it("a failed answer falls back to random", async () => {
    const w = two();
    useSim.getState().setDecider(() => Promise.reject(new Error("boom")));
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    await flush();
    expect(useSim.getState().state.nodes.n2.status).toBe("done");
  });

  it("stop drops questions still waiting", async () => {
    const w = two();
    const calls: string[] = [];
    useSim.getState().setDecider((n) => { calls.push(n.id); return new Promise(() => undefined); });
    useSim.getState().fire(w, "n1");
    useSim.getState().fire(w, "n3");
    ticks(w, EDGE_MS + 100);
    await flush();
    useSim.getState().reset(w);
    await flush();
    expect(calls).toEqual(["n2"]);
    expect(useSim.getState().state.nodes.n4.status).toBe("idle");
  });
});

describe("useSim: after a reset", () => {
  it("a new run is not held up by a question from the old run", async () => {
    const w = two();
    const calls: string[] = [];
    useSim.getState().setDecider((n) => { calls.push(n.id); return new Promise(() => undefined); });
    useSim.getState().reset(w);
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    useSim.getState().reset(w);
    useSim.getState().fire(w, "n3");
    ticks(w, EDGE_MS + 100);
    await flush();
    expect(calls).toEqual(["n2", "n4"]);
  });
});
