// NOTH Chat (bottom panel): talk with a Local LLM that can read and edit the open flow.
// Its edits land on the screen as unsaved, undoable changes (like MCP edits). Not saved in the file.
import { create } from "zustand";
import { api, type LlmReply, type OnDelta } from "../api";
import { fileViews, visibleText, type FileView } from "./live";
import { withQuote } from "./code";
import type { Att, Msg, Part } from "../model/llm";
import { useDoc } from "../model/doc";
import type { Workflow } from "../model/types";
import { tNow, useStore } from "../store";

export interface NMsg { id: number; role: "user" | "assistant"; text: string; /** the message this one replies to */ quote?: string; reasoning?: string; files?: FileView[]; tools?: string[]; err?: boolean }
/** The answer being written right now. */
export interface Live { reasoning: string; text: string; tools: string[] }

export type ChatFn = (model: string, messages: Msg[], think: boolean | undefined, tools: unknown[] | undefined, keep: boolean, on?: OnDelta) => Promise<LlmReply>;
interface Deps {
  chat: ChatFn;
  apply: (wf: Workflow, op: string, args: unknown) => Promise<{ wf: Workflow; result: unknown }>;
  check: (wf: Workflow) => Promise<unknown[]>;
}
let deps: Deps = {
  chat: (m, msgs, think, tools, keep, on) => api.llmChat(m, msgs, think, tools, keep, on),
  apply: (wf, op, args) => api.apply(wf, op, args),
  check: (wf) => api.check(wf),
};
/** Tests swap the backend calls. */
export function setNothDeps(d: Partial<Deps>) {
  deps = { ...deps, ...d };
}

export const MAX_TOOL_CALLS = 8;

const fn = (name: string, description: string, parameters: object) => ({ type: "function", function: { name, description, parameters } });
const READ = fn("read_flow", "Read the workflow open in NOTH now (unsaved edits included), the selected items, and likely mistakes.", { type: "object", properties: {} });
const EDIT = fn(
  "edit_flow",
  "Add or change nodes, edges and frames on the NOTH screen (unsaved, undoable). New nodes use ref; existing ones use id. " +
    "node{id|ref,kind:task|decision|ai|llm|output|and|or|not|xor|nor|nand|xnor|gate|emit|pulse|memory|run|stop,title,do,after:[ref|id]} " +
    "edge{from:[node,port],to:[node,port]} frame{ref,name,note,nodes:[ref|id]}. Ports: task/llm in i1 out o1; run out o1; output in i1.",
  { type: "object", properties: { nodes: { type: "array", items: { type: "object" } }, edges: { type: "array", items: { type: "object" } }, frames: { type: "array", items: { type: "object" } } } },
);
const DEL = fn("delete_items", "Delete nodes, edges, frames or ports (\"node.port\") by id. Attached edges go too.", {
  type: "object", properties: { ids: { type: "array", items: { type: "string" } } }, required: ["ids"],
});

const SYSTEM =
  "You are NOTH Chat, the assistant inside NOTH, a node editor whose saved file is an instruction sheet an AI follows. " +
  "A flow starts at run nodes; task nodes are work (\"do\"), decision nodes route values, llm nodes run a local model, output nodes show values. " +
  "Answer briefly in the user's language. Read the flow before changing it. Your edits are unsaved and the user can undo them with Ctrl+Z.";

const ANSWER_NOW = "Now answer me in plain text: say briefly what you found or changed. Do not call tools.";

/** The workflow without display-only fields. */
function lean(wf: Workflow) {
  return {
    name: wf.name,
    nodes: wf.nodes.map(({ pos: _p, ...n }) => n),
    edges: wf.edges.map(({ color: _c, via: _v, ...e }) => e),
    frames: (wf.frames ?? []).map(({ pos: _p, size: _s, color: _c, ...f }) => f),
  };
}

async function runTool(name: string, argText: string): Promise<unknown> {
  let args: Record<string, unknown> = {};
  try { args = argText ? JSON.parse(argText) : {}; } catch { return { error: "arguments were not valid JSON" }; }
  const doc = useDoc.getState();
  if (name === "read_flow") {
    const sel = useStore.getState().sel;
    return { flow: lean(doc.wf), selected: [...sel.nodes, ...sel.edges], issues: await deps.check(doc.wf).catch(() => []) };
  }
  if (name === "edit_flow" || name === "delete_items") {
    const op = name === "edit_flow" ? "put" : "del";
    const res = await deps.apply(doc.wf, op, op === "del" ? { ids: args.ids } : args);
    useDoc.getState().aiEdit(res.wf);
    return res.result;
  }
  return { error: `unknown tool ${name}` };
}

let seq = 0;

interface NothChat {
  msgs: NMsg[];
  live: Live | null;
  model: string;
  think: boolean;
  readFlow: boolean;
  editFlow: boolean;
  busy: boolean;
  collapsed: boolean;
  /** Replying to this message (shown above the input). */
  reply: string | null;
  setReply: (text: string | null) => void;
  set: (p: Partial<Pick<NothChat, "model" | "think" | "readFlow" | "editFlow" | "collapsed">>) => void;
  clear: () => void;
  send: (text: string, att: Att[]) => Promise<void>;
}

/** The user's turn as model content: text plus attached files (images only when the model has vision). */
function userContent(text: string, att: Att[], vision: boolean): string | Part[] {
  if (!att.length) return text;
  const parts: Part[] = [{ type: "text", text }];
  for (const a of att) {
    if (a.kind === "text") parts.push({ type: "text", text: `\n[file: ${a.name}]\n${a.text ?? ""}` });
    else if (vision && a.data_url) parts.push({ type: "image_url", image_url: { url: a.data_url } });
    else parts.push({ type: "text", text: `\n[image: ${a.name}] (this model cannot see images)` });
  }
  return parts;
}

/** Earlier turns, as plain text (files and tool details are not repeated). */
let history: Msg[] = [];

export const useNothChat = create<NothChat>((set, get) => ({
  msgs: [],
  live: null,
  model: "",
  think: false,
  readFlow: true,
  editFlow: true,
  busy: false,
  collapsed: true,
  reply: null,
  setReply: (reply) => set({ reply }),
  set: (p) => set(p),
  clear: () => { history = []; set({ msgs: [] }); },
  send: async (text, att) => {
    const { model, think, readFlow, editFlow } = get();
    if (!model || get().busy) return;
    const quote = get().reply ?? undefined;
    const said = withQuote(quote, text);
    set({ busy: true, reply: null, live: { reasoning: "", text: "", tools: [] }, msgs: [...get().msgs, { id: ++seq, role: "user", text, files: fileViews(att), ...(quote ? { quote } : {}) }] });
    const row = (await import("../llm")).useLlm.getState().catalog.find((c) => c.id === model);
    const vision = row?.vision ?? false;
    const tools = [...(readFlow ? [READ] : []), ...(editFlow ? [EDIT, DEL] : [])];
    const msgs: Msg[] = [{ role: "system", content: SYSTEM }, ...history, { role: "user", content: userContent(said, att, vision) }];
    const used: string[] = [];
    let thoughts = "";
    let raw = "";
    const on: OnDelta = (r, c) => {
      thoughts += r;
      raw += c;
      set({ live: { reasoning: thoughts, text: visibleText(raw), tools: [...new Set(used)] } });
    };
    try {
      let calls = 0;
      let reply: LlmReply;
      for (;;) {
        const offer = calls < MAX_TOOL_CALLS ? tools : [];
        raw = "";
        if (thoughts && !thoughts.endsWith("\n\n")) thoughts += "\n\n";
        reply = await deps.chat(model, msgs, think, offer, false, on);
        if (!reply.tool_calls.length || !offer.length) break;
        msgs.push({ role: "assistant", content: reply.content, tool_calls: reply.tool_calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) });
        for (const c of reply.tool_calls) {
          calls++;
          used.push(c.name);
          set({ live: { reasoning: thoughts, text: "", tools: [...new Set(used)] } });
          const out = await runTool(c.name, c.arguments).catch((e) => ({ error: String(e) }));
          msgs.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out) });
        }
      }
      // Some models stop after their tools (or after reasoning) without writing an answer: ask once more, plainly.
      if (!reply.content.trim() && calls > 0) {
        msgs.push({ role: "assistant", content: "" }, { role: "user", content: ANSWER_NOW });
        raw = "";
        reply = await deps.chat(model, msgs, false, [], false, on);
      }
      if (!reply.content.trim()) reply = { ...reply, content: tNow(used.some((u) => u !== "read_flow") ? "nchat.noAnswerEdited" : "nchat.noAnswer") };
      const turn: Msg[] = [
        { role: "user", content: said + (att.length ? `\n(files: ${att.map((a) => a.name).join(", ")})` : "") },
        { role: "assistant", content: reply.content },
      ];
      history = [...history, ...turn].slice(-20);
      set({ msgs: [...get().msgs, { id: ++seq, role: "assistant", text: reply.content, reasoning: thoughts.trim() || reply.reasoning, tools: used.length ? [...new Set(used)] : undefined }] });
    } catch (e) {
      set({ msgs: [...get().msgs, { id: ++seq, role: "assistant", text: String(e), err: true }] });
    } finally {
      set({ busy: false, live: null });
    }
  },
}));
