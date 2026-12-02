import { beforeEach, describe, expect, it } from "vitest";
import { addNode, connect, patchNode } from "../model/doc";
import type { Workflow } from "../model/types";
import { advance, answerText, EDGE_MS, fire, init, takeAsks, takeOutputs } from "./engine";
import { useSim } from "./useSim";

const rng0 = () => 0;
/** run1 → image2 → output3 */
function flow(): Workflow {
  let w: Workflow = { noth: 2, name: "t", nodes: [], edges: [] };
  for (const k of ["run", "image", "output"] as const) w = addNode(w, k, [0, 0]);
  w = patchNode(w, "n1", { value: "a cat" });
  w = connect(w, ["n1", "o1"], ["n2", "i1"]);
  w = connect(w, ["n2", "o1"], ["n3", "i1"]);
  return w;
}
const run = (s: ReturnType<typeof init>, w: Workflow, ms: number) => { for (let t = 0; t < ms; t += 50) s = advance(s, w, 50, 1, rng0); return s; };
const img = { name: "1.png", kind: "image" as const, path: "C:/tmp/1.png" };

describe("sim: Gen Image node", () => {
  it("a value arriving asks with kind image", () => {
    const w = flow();
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(s.asks[0]).toMatchObject({ node: "n2", value: "a cat", kind: "image" });
  });

  it("the images travel on to the Output node and are shown with it", () => {
    const w = flow();
    let s = takeAsks(run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100)).state;
    s = run(answerText(s, w, "n2", "a cat", s.epoch, rng0, [img]), w, EDGE_MS + 100);
    expect(s.nodes.n3.shown?.att).toEqual([img]);
    expect(takeOutputs(s).outputs[0]).toMatchObject({ node: "n3", value: "a cat", att: [img] });
  });
});

describe("useSim: Gen Image", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const ticks = (w: Workflow, ms: number) => { for (let t = 0; t < ms; t += 50) useSim.getState().tick(w, 50); };
  beforeEach(() => useSim.getState().setImage(null));

  it("with no image model the node passes a note on instead of images", async () => {
    const w = flow();
    useSim.getState().reset(w);
    const seen: unknown[] = [];
    useSim.getState().setOnOutput((o) => seen.push([o.value, o.att]));
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    ticks(w, EDGE_MS + 200);
    expect(String((seen[0] as unknown[])[0])).toContain("image");
    expect((seen[0] as unknown[])[1]).toBeUndefined();
  });

  it("a failed generation passes on why it failed", async () => {
    const w = flow();
    useSim.getState().setImage(async () => { throw new Error("4K needs the upscaler"); });
    useSim.getState().reset(w);
    const seen: unknown[] = [];
    useSim.getState().setOnOutput((o) => seen.push(o.value));
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    ticks(w, EDGE_MS + 200);
    expect(String(seen[0])).toContain("4K needs the upscaler");
  });

  it("the runner's images reach the output; reset cancels the job being made", async () => {
    const w = flow();
    let cancels = 0;
    useSim.getState().setImage(async () => ({ text: "a cat", images: [img] }), () => { cancels++; });
    useSim.getState().reset(w);
    const seen: unknown[] = [];
    useSim.getState().setOnOutput((o) => seen.push(o.att));
    useSim.getState().fire(w, "n1");
    ticks(w, EDGE_MS + 100);
    await flush();
    ticks(w, EDGE_MS + 200);
    expect(seen[0]).toEqual([img]);
    useSim.getState().reset(w);
    expect(cancels).toBeGreaterThan(0);
  });
});
