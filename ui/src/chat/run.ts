// The run chat (right side): bound to one Run node. What you send starts that Run node; what Output nodes
// show comes back here. Nothing else (LLM work, reasoning) appears in it. Not saved in the file.
import { create } from "zustand";
import { api } from "../api";
import type { Att } from "../model/llm";
import { useDoc } from "../model/doc";
import type { Val } from "../model/types";
import { useSim } from "../sim/useSim";
import { useStore } from "../store";

export interface Bubble { id: number; from: "user" | "out"; text: string; files?: string[]; node?: string }

interface RunChat {
  runId: string | null;
  bubbles: Bubble[];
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
  open: (runId) => set(get().runId === runId ? {} : { runId, bubbles: [] }),
  close: () => set({ runId: null, bubbles: [] }),
  send: async (text, att) => {
    const runId = get().runId;
    if (!runId) return;
    set({ bubbles: [...get().bubbles, { id: ++seq, from: "user", text, files: att.length ? att.map((a) => a.name) : undefined }] });
    await fireRun(runId, text, att);
  },
}));

// Output nodes post here while the chat is open.
useSim.getState().setOnOutput((o) => {
  const c = useRunChat.getState();
  if (!c.runId) return;
  useRunChat.setState({ bubbles: [...c.bubbles, { id: ++seq, from: "out", text: show(o.value), node: o.node }] });
});
