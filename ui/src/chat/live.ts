// Shared by both chats: what is shown of attached files, live text cleanup, and LLM-node progress.
import type { Att } from "../model/llm";

/** An attached file as shown in a chat (images keep a preview). */
export interface FileView { name: string; kind: "text" | "image"; thumb?: string }

export const fileViews = (att: Att[]): FileView[] | undefined =>
  att.length ? att.map((a) => (a.kind === "image" && a.data_url ? { name: a.name, kind: "image", thumb: a.data_url } : { name: a.name, kind: a.kind })) : undefined;

/** The part of a reply being written that is shown: tool calls written into the text are hidden. */
export const visibleText = (text: string) => text.split("<tool_call>")[0].trimEnd();

/** LLM nodes report their work here while a flow runs (the run chat shows it). */
export type LlmEvent =
  | { node: string; phase: "start"; title: string }
  | { node: string; phase: "delta"; r: string }
  | { node: string; phase: "image"; image: number; count: number; step: number; steps: number }
  | { node: string; phase: "end" };

const subs = new Set<(e: LlmEvent) => void>();
export const llmBus = {
  on(f: (e: LlmEvent) => void) {
    subs.add(f);
    return () => subs.delete(f);
  },
  emit(e: LlmEvent) {
    for (const f of subs) f(e);
  },
};
