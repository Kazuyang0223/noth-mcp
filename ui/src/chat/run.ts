// The run chat (right side): bound to one Run node. What you send starts that Run node; what Output nodes
// show comes back here, and LLM nodes' reasoning streams in while they work. Not saved in the file.
import { create } from "zustand";
import { api } from "../api";
import type { Att } from "../model/llm";
import { useDoc } from "../model/doc";
import type { Val } from "../model/types";
import { useSim } from "../sim/useSim";
import type { Shown } from "../sim/engine";
import { useStore } from "../store";
import { fileViews, llmBus, type FileView } from "./live";
import { withQuote } from "./code";

export interface Bubble {
  id: number;
  from: "user" | "out" | "llm";
  text: string;
  /** user: the message this one replies to */
  quote?: string;
  files?: FileView[];
  node?: string;
  /** llm: the node's title, its reasoning so far, and whether it is still working */
  title?: string;
  reasoning?: string;
  live?: boolean;
  /** llm step of a Gen Image node: how far it is */
  progress?: { image: number; count: number; step: number; steps: number };
  /** out: images an Output node showed */
  images?: Att[];
}

interface RunChat {
  runId: string | null;
  bubbles: Bubble[];
  /** Replying to this message (shown above the input). */
  reply: string | null;
  setReply: (text: string | null) => void;
  open: (runId: string) => void;
  close: () => void;
  /** Send a message (and files) into the bound Run node. */
  send: (text: string, att: Att[]) => Promise<void>;
}

let seq = 0;
const show = (v: Val | null) => (v === null ? "" : v === true ? "ON" : v === false ? "OFF" : String(v));

/** Read a Run node's attached files (errors become a toast; that file is skipped). */
async function nodeFiles(runId: string): Promise<Att[]> {
  const n = useDoc.getState().wf.nodes.find((x) => x.id === runId);
  const out: Att[] = [];
  for (const p of n?.files ?? []) {
    const a = await useStore.getState().run(api.readAttachment(p));
    if (a) out.push(a);
  }
  return out;
}

/** Start a Run node: its own files go with the value; `text` (from the chat) replaces its value. */
export async function fireRun(runId: string, text?: string, extra: Att[] = []) {
  const att = [...(await nodeFiles(runId)), ...extra];
  useSim.getState().fire(useDoc.getState().wf, runId, text === undefined && !att.length ? undefined : { text, att });
}

export const useRunChat = create<RunChat>((set, get) => ({
  runId: null,
  bubbles: [],
  reply: null,
  setReply: (reply) => set({ reply }),
  open: (runId) => set(get().runId === runId ? {} : { runId, bubbles: [], reply: null }),
  close: () => set({ runId: null, bubbles: [], reply: null }),
  send: async (text, att) => {
    const runId = get().runId;
    if (!runId) return;
    const quote = get().reply ?? undefined;
    set({ reply: null, bubbles: [...get().bubbles, { id: ++seq, from: "user", text, files: fileViews(att), ...(quote ? { quote } : {}) }] });
    await fireRun(runId, withQuote(quote, text), att);
  },
}));

/** An Output node showed a value (and maybe images): a bubble while the chat is open. */
export function showOutput(o: Shown) {
  const c = useRunChat.getState();
  if (!c.runId) return;
  const images = o.att?.filter((a) => a.kind === "image");
  useRunChat.setState({
    bubbles: [...c.bubbles, { id: ++seq, from: "out", text: show(o.value), node: o.node, ...(images?.length ? { images } : {}) }],
  });
}
useSim.getState().setOnOutput(showOutput);

// LLM nodes: one bubble per piece of work, with the reasoning as it is written.
llmBus.on((e) => {
  const c = useRunChat.getState();
  if (!c.runId) return;
  const live = (b: Bubble) => b.from === "llm" && b.node === e.node && b.live;
  if (e.phase === "start") {
    useRunChat.setState({ bubbles: [...c.bubbles, { id: ++seq, from: "llm", text: "", node: e.node, title: e.title, reasoning: "", live: true }] });
  } else if (e.phase === "image") {
    const progress = { image: e.image, count: e.count, step: e.step, steps: e.steps };
    useRunChat.setState({ bubbles: c.bubbles.map((b) => (live(b) ? { ...b, progress } : b)) });
  } else if (e.phase === "delta") {
    useRunChat.setState({ bubbles: c.bubbles.map((b) => (live(b) ? { ...b, reasoning: (b.reasoning ?? "") + e.r } : b)) });
  } else {
    useRunChat.setState({
      bubbles: c.bubbles.flatMap((b) => (live(b) ? (b.reasoning?.trim() ? [{ ...b, live: false }] : []) : [b])),
    });
  }
});
