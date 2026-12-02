import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api", () => ({ api: { readAttachment: vi.fn(async (p: string) => ({ name: p.split("/").pop(), kind: "text", text: `body of ${p}` })) } }));

import { addNode, connect, patchNode, useDoc } from "../model/doc";
import type { Workflow } from "../model/types";
import { EDGE_MS } from "../sim/engine";
import { useSim } from "../sim/useSim";
import { llmBus } from "./live";
import { fireRun, showOutput, useRunChat } from "./run";

function flow(): Workflow {
  let w: Workflow = { noth: 2, name: "t", nodes: [], edges: [] };
  for (const k of ["run", "output", "run"] as const) w = addNode(w, k, [0, 0]);
  w = patchNode(w, "n1", { value: "default", files: ["C:/a/notes.txt"] });
  w = connect(w, ["n1", "o1"], ["n2", "i1"]);
  return w;
}
const ticks = (w: Workflow, ms: number) => { for (let t = 0; t < ms; t += 50) useSim.getState().tick(w, 50); };

describe("run chat", () => {
  beforeEach(() => {
    const w = flow();
    useDoc.setState({ wf: w });
    useSim.getState().reset(w);
    useRunChat.getState().close();
  });

  it("a reply sends the quoted message first and shows the quote on the bubble", async () => {
    const spy = vi.spyOn(useSim.getState(), "fire");
    useRunChat.getState().open("n1");
    useRunChat.getState().setReply("It is 42.");
    await useRunChat.getState().send("Why?", []);
    expect(spy.mock.calls[0][2]!.text).toBe("> It is 42.\n\nWhy?");
    expect(useRunChat.getState().bubbles[0]).toMatchObject({ text: "Why?", quote: "It is 42." });
    expect(useRunChat.getState().reply).toBeNull();
    spy.mockRestore();
  });

  it("send fires the bound run node with the text, the node's files and the attachments", async () => {
    const spy = vi.spyOn(useSim.getState(), "fire");
    useRunChat.getState().open("n1");
    await useRunChat.getState().send("hello", [{ name: "x.md", kind: "text", text: "x" }]);
    const b = useRunChat.getState().bubbles;
    expect(b[0]).toMatchObject({ from: "user", text: "hello", files: [{ name: "x.md", kind: "text" }] });
    const input = spy.mock.calls[0][2]!;
    expect(input.text).toBe("hello");
    expect(input.att!.map((a) => a.name)).toEqual(["notes.txt", "x.md"]);
    spy.mockRestore();
  });

  it("an LLM node's reasoning streams into the open chat", () => {
    useRunChat.getState().open("n1");
    llmBus.emit({ node: "n9", title: "Summarise", phase: "start" });
    llmBus.emit({ node: "n9", phase: "delta", r: "Reading " });
    llmBus.emit({ node: "n9", phase: "delta", r: "the text." });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "llm", title: "Summarise", reasoning: "Reading the text.", live: true });
    llmBus.emit({ node: "n9", phase: "end" });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "llm", live: false });
  });

  it("an LLM step with no reasoning leaves no bubble once done", () => {
    useRunChat.getState().open("n1");
    llmBus.emit({ node: "n9", title: "Summarise", phase: "start" });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "llm", live: true });
    llmBus.emit({ node: "n9", phase: "end" });
    expect(useRunChat.getState().bubbles.length).toBe(0);
  });

  it("image progress shows on the step bubble", () => {
    useRunChat.getState().open("n1");
    llmBus.emit({ node: "n9", title: "Poster", phase: "start" });
    llmBus.emit({ node: "n9", phase: "image", image: 1, count: 2, step: 3, steps: 8 });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "llm", title: "Poster", progress: { image: 1, count: 2, step: 3, steps: 8 } });
  });

  it("an Output node's images become an image bubble", () => {
    useRunChat.getState().open("n1");
    const img = { name: "1.png", kind: "image" as const, path: "C:/tmp/1.png" };
    showOutput({ node: "n2", value: "a cat", seq: 1, att: [img, { name: "x.txt", kind: "text" as const, text: "t" }] });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "out", images: [img], text: "a cat" });
  });

  it("a photo the user attached does not hide the answer that reaches Output", () => {
    useRunChat.getState().open("n1");
    const photo = { name: "me.png", kind: "image" as const, data_url: "data:image/png;base64,AA" };
    showOutput({ node: "n2", value: "It is a dog.", seq: 1, att: [photo] });
    expect(useRunChat.getState().bubbles.at(-1)).toMatchObject({ from: "out", text: "It is a dog." });
  });

  it("values shown by Output nodes become chat bubbles, in order", async () => {
    const w = flow();
    useRunChat.getState().open("n1");
    await useRunChat.getState().send("one", []);
    ticks(w, EDGE_MS + 100);
    await fireRun("n1", "two");
    ticks(w, EDGE_MS + 100);
    expect(useRunChat.getState().bubbles.filter((x) => x.from === "out").map((x) => x.text)).toEqual(["one", "two"]);
  });

  it("closing clears the binding; opening another run node rebinds and starts fresh", () => {
    useRunChat.getState().open("n1");
    useRunChat.setState({ bubbles: [{ id: 1, from: "user", text: "x" }] });
    useRunChat.getState().open("n3");
    expect(useRunChat.getState()).toMatchObject({ runId: "n3", bubbles: [] });
    useRunChat.getState().close();
    expect(useRunChat.getState().runId).toBeNull();
  });
});
