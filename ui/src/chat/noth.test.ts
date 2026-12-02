import { beforeEach, describe, expect, it } from "vitest";
import { addNode, useDoc } from "../model/doc";
import type { Workflow } from "../model/types";
import { setNothDeps, useNothChat, type ChatFn } from "./noth";

const base = (): Workflow => addNode({ noth: 2, name: "t", nodes: [], edges: [] }, "run", [0, 0]);
type Req = { messages: { role: string; content: unknown; tool_call_id?: string }[]; tools: { function: { name: string } }[] };

function fakeChat(replies: ((req: Req) => { content: string; reasoning?: string; tool_calls: { id: string; name: string; arguments: string }[] })[]) {
  const reqs: Req[] = [];
  const fn: ChatFn = async (_model, messages, _think, tools) => {
    const req = { messages: messages as Req["messages"], tools: (tools ?? []) as Req["tools"] };
    reqs.push(req);
    const r = replies[Math.min(reqs.length - 1, replies.length - 1)];
    return r(req);
  };
  return { fn, reqs };
}

describe("NOTH Chat", () => {
  beforeEach(() => {
    useDoc.setState({ wf: base(), past: [], future: [], dirty: false } as never);
    useNothChat.setState({ msgs: [], model: "m", think: false, readFlow: true, editFlow: true, busy: false });
  });

  it("read_flow returns the flow, then the final answer is shown", async () => {
    const { fn, reqs } = fakeChat([
      () => ({ content: "", tool_calls: [{ id: "c1", name: "read_flow", arguments: "{}" }] }),
      () => ({ content: "It has one Run node.", reasoning: "looked", tool_calls: [] }),
    ]);
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("what is in my flow?", []);
    const tool = reqs[1].messages.find((m) => m.role === "tool")!;
    expect(String(tool.content)).toContain("\"run\"");
    const last = useNothChat.getState().msgs.at(-1)!;
    expect(last).toMatchObject({ role: "assistant", text: "It has one Run node.", reasoning: "looked", tools: ["read_flow"] });
  });

  it("reasoning and answer show live while the model writes, then fold into the message", async () => {
    let seen: unknown = null;
    const fn: ChatFn = async (_m, _msgs, _think, _tools, _keep, on) => {
      on?.("Let me ", "");
      on?.("think.", "");
      on?.("", "Hel");
      seen = structuredClone(useNothChat.getState().live);
      on?.("", "lo");
      return { content: "Hello", reasoning: "Let me think.", tool_calls: [] };
    };
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("hi", []);
    expect(seen).toMatchObject({ reasoning: "Let me think.", text: "Hel" });
    expect(useNothChat.getState().live).toBeNull();
    expect(useNothChat.getState().msgs.at(-1)).toMatchObject({ text: "Hello", reasoning: "Let me think." });
  });

  it("a tool call written into the text is not shown live", async () => {
    let seen: unknown = null;
    const fn: ChatFn = async (_m, _msgs, _think, _tools, _keep, on) => {
      on?.("", "Sure.\n<tool_call>\n<function=read_flow>");
      seen = structuredClone(useNothChat.getState().live);
      return { content: "Sure.", tool_calls: [] };
    };
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("hi", []);
    expect((seen as { text: string }).text).toBe("Sure.");
  });

  it("attached files are kept on the message for display (images with a preview)", async () => {
    setNothDeps({ chat: async () => ({ content: "ok", tool_calls: [] }), check: async () => [] });
    await useNothChat.getState().send("look", [{ name: "a.png", kind: "image", data_url: "data:image/png;base64,AA" }, { name: "b.pdf", kind: "text", text: "x" }]);
    expect(useNothChat.getState().msgs[0].files).toEqual([{ name: "a.png", kind: "image", thumb: "data:image/png;base64,AA" }, { name: "b.pdf", kind: "text" }]);
  });

  it("edit_flow lands on screen as one undoable edit", async () => {
    const { fn } = fakeChat([
      () => ({ content: "", tool_calls: [{ id: "c1", name: "edit_flow", arguments: JSON.stringify({ nodes: [{ ref: "a", kind: "task", title: "New" }] }) }] }),
      () => ({ content: "Added.", tool_calls: [] }),
    ]);
    setNothDeps({
      chat: fn,
      check: async () => [],
      apply: async (wf) => ({ wf: addNode(wf, "task", [0, 0]), result: { ids: { a: "n2" } } }),
    });
    await useNothChat.getState().send("add a task", []);
    expect(useDoc.getState().wf.nodes.length).toBe(2);
    expect(useDoc.getState().dirty).toBe(true);
    useDoc.getState().undo();
    expect(useDoc.getState().wf.nodes.length).toBe(1);
  });

  it("with Edit flow OFF the edit tools are not offered", async () => {
    const { fn, reqs } = fakeChat([() => ({ content: "ok", tool_calls: [] })]);
    setNothDeps({ chat: fn, check: async () => [] });
    useNothChat.setState({ editFlow: false });
    await useNothChat.getState().send("hi", []);
    expect(reqs[0].tools.map((t) => t.function.name)).toEqual(["read_flow"]);
    useNothChat.setState({ readFlow: false });
    await useNothChat.getState().send("hi", []);
    expect(reqs[1].tools).toEqual([]);
  });

  it("stops after 8 tool calls and answers without tools", async () => {
    const { fn, reqs } = fakeChat([
      (req) => req.tools.length ? { content: "", tool_calls: [{ id: "c", name: "read_flow", arguments: "{}" }] } : { content: "done", tool_calls: [] },
    ]);
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("loop", []);
    expect(reqs.length).toBe(9);
    expect(reqs[8].tools).toEqual([]);
    expect(useNothChat.getState().msgs.at(-1)!.text).toBe("done");
  });

  it("attachments go into the user message", async () => {
    const { fn, reqs } = fakeChat([() => ({ content: "ok", tool_calls: [] })]);
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("read this", [{ name: "a.txt", kind: "text", text: "BODY" }]);
    const user = reqs[0].messages.filter((m) => m.role === "user").at(-1)!;
    expect(JSON.stringify(user.content)).toContain("BODY");
    expect(useNothChat.getState().msgs[0].files).toEqual([{ name: "a.txt", kind: "text" }]);
  });

  it("an empty answer after tool calls asks once more for the answer (no tools, no reasoning)", async () => {
    const thinks: unknown[] = [];
    const { fn, reqs } = fakeChat([
      () => ({ content: "", tool_calls: [{ id: "c1", name: "read_flow", arguments: "{}" }] }),
      () => ({ content: "", reasoning: "I added it.", tool_calls: [] }),
      () => ({ content: "Added a coding LLM node.", tool_calls: [] }),
    ]);
    const wrapped: ChatFn = (m, msgs, think, tools, keep, on) => { thinks.push(think); return fn(m, msgs, think, tools, keep, on); };
    setNothDeps({ chat: wrapped, check: async () => [] });
    await useNothChat.getState().send("make a coding LLM node", []);
    expect(reqs).toHaveLength(3);
    expect(reqs[2].tools).toEqual([]);
    expect(thinks[2]).toBe(false);
    expect(useNothChat.getState().msgs.at(-1)).toMatchObject({ role: "assistant", text: "Added a coding LLM node.", tools: ["read_flow"] });
  });

  it("when the model still writes nothing, a short note is shown instead of an empty message", async () => {
    const { fn } = fakeChat([
      () => ({ content: "", tool_calls: [{ id: "c1", name: "read_flow", arguments: "{}" }] }),
      () => ({ content: "", tool_calls: [] }),
    ]);
    setNothDeps({ chat: fn, check: async () => [] });
    await useNothChat.getState().send("hi", []);
    expect(useNothChat.getState().msgs.at(-1)!.text.length).toBeGreaterThan(0);
  });

  it("a reply puts the quoted message before the question (for the model) and keeps the quote on the message", async () => {
    const { fn, reqs } = fakeChat([() => ({ content: "Because.", tool_calls: [] })]);
    setNothDeps({ chat: fn, check: async () => [] });
    useNothChat.getState().setReply("Use a loop.");
    await useNothChat.getState().send("Why?", []);
    expect(reqs[0].messages.at(-1)!.content).toBe("> Use a loop.\n\nWhy?");
    expect(useNothChat.getState().msgs.find((m) => m.role === "user")).toMatchObject({ text: "Why?", quote: "Use a loop." });
    expect(useNothChat.getState().reply).toBeNull();
  });
});
