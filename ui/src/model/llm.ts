// LLM node helpers (no React, no Tauri): attachments and the messages sent to the local model.
import type { Val, WNode } from "./types";

/** An attached file, as read by the app: text (incl. PDF/Word text) or an image (data URL). */
/** `path`: a file NOTH made itself (generated images); its pixels are read only when needed. */
export interface Att { name: string; kind: "text" | "image"; text?: string; data_url?: string; path?: string }

export type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface Msg { role: "system" | "user" | "assistant" | "tool"; content: string | Part[]; tool_call_id?: string; tool_calls?: unknown[] }

const SYSTEM =
  "You are one step in a NOTH workflow. Follow the instructions using the input you are given. " +
  "Reply with the result only: no preamble, no questions back.";

const show = (v: Val | null) => (v === null ? "" : v === true ? "ON" : v === false ? "OFF" : String(v));

/** Messages for an LLM node: its instructions, the value it received, and attached files. Images only for vision models. */
export function llmMessages(n: WNode, value: Val | null, att: Att[] | undefined, vision: boolean): Msg[] {
  const parts: Part[] = [{ type: "text", text: `Instructions:\n${n.do?.trim() || "(none)"}\n\nInput:\n${show(value)}` }];
  for (const a of att ?? []) {
    if (a.kind === "text") parts.push({ type: "text", text: `\n[file: ${a.name}]\n${a.text ?? ""}` });
    else if (vision && a.data_url) {
      parts.push({ type: "text", text: `\n[image: ${a.name}]` });
      parts.push({ type: "image_url", image_url: { url: a.data_url } });
    } else parts.push({ type: "text", text: `\n[image: ${a.name}] (this model cannot see images)` });
  }
  return [{ role: "system", content: SYSTEM }, { role: "user", content: parts }];
}
