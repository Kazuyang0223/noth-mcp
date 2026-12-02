// Right-click Copy / Cut / Paste / Select all for text boxes and selected chat text (the system clipboard, through Tauri).
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { tNow, useStore } from "../store";
import type { MenuItem } from "./Menu";

const TEXT_INPUTS = new Set(["text", "number", "search", "url", "email", ""]);

/** Which edit menu a right-click gets: "field" in a text box, "text" on selected text, none otherwise. */
export function menuKind(el: { tag: string; type?: string; disabled?: boolean; readOnly?: boolean }, selected: string): "field" | "text" | null {
  if (el.tag === "TEXTAREA" || (el.tag === "INPUT" && TEXT_INPUTS.has(el.type ?? ""))) return el.disabled ? null : "field";
  return selected ? "text" : null;
}

/** Copy text to the system clipboard (the browser way first, Tauri's as the fallback). */
export async function copyText(s: string) {
  try { await writeText(s); } catch { await navigator.clipboard.writeText(s).catch(() => undefined); }
}

async function pasteText(): Promise<string> {
  try { return await readText(); } catch { return await navigator.clipboard.readText().catch(() => ""); }
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Put text into a box as if typed (React sees it; Ctrl+Z undoes it). */
function insert(el: Field, start: number, end: number, s: string) {
  el.focus();
  try { el.setSelectionRange(start, end); } catch { /* number boxes have no selection */ }
  if (!document.execCommand("insertText", false, s)) {
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    set?.call(el, el.value.slice(0, start) + s + el.value.slice(end));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function fieldItems(el: Field): MenuItem[] {
  let start = 0, end = 0;
  try { start = el.selectionStart ?? el.value.length; end = el.selectionEnd ?? start; } catch { start = end = el.value.length; }
  const picked = el.value.slice(start, end);
  const items: MenuItem[] = [];
  if (picked && !el.readOnly) items.push({ label: tNow("edit.cut"), onClick: () => { void copyText(picked); insert(el, start, end, ""); } });
  if (picked) items.push({ label: tNow("edit.copy"), onClick: () => { void copyText(picked); } });
  if (!el.readOnly) items.push({ label: tNow("edit.paste"), onClick: () => { void pasteText().then((s) => { if (s) insert(el, start, end, s); }); } });
  items.push({ label: tNow("edit.selectAll"), onClick: () => { el.focus(); el.select(); } });
  return items;
}

/** Install the right-click edit menu once (the canvas keeps its own node/edge menus). */
export function startEditMenu() {
  window.addEventListener("contextmenu", (e) => {
    const el = e.target as HTMLElement | null;
    if (!el) return;
    const box = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    if (!box && el.closest(".react-flow")) return; // the canvas has its own menus
    const selected = window.getSelection()?.toString() ?? "";
    const kind = menuKind({ tag: el.tagName, type: (el as HTMLInputElement).type, disabled: (el as HTMLInputElement).disabled, readOnly: (el as HTMLInputElement).readOnly }, selected);
    if (!kind) return;
    e.preventDefault();
    e.stopPropagation();
    const items = kind === "field" ? fieldItems(el as Field) : [{ label: tNow("edit.copy"), onClick: () => { void copyText(selected); } }];
    useStore.getState().openMenu({ x: e.clientX, y: e.clientY, items });
  }, true);
}
