// File actions: New / Open / recent / Save / Save As, with the unsaved-changes prompt.
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { useDoc } from "./model/doc";
import type { Opened } from "./model/types";
import { useSim } from "./sim/useSim";
import { tNow, useStore } from "./store";

export const baseName = (p: string) => p.split(/[\\/]/).pop()?.replace(/\.json$/i, "") ?? p;
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Commit the field being typed in (fields save on blur) before reading the document. */
async function flushInput() {
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
    el.blur();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function loaded(o: Opened) {
  useDoc.getState().load(o);
  useSim.getState().reset(o.wf);
  useStore.getState().setSel({ nodes: [], edges: [] });
}

export async function save(): Promise<boolean> {
  await flushInput();
  if (useDoc.getState().untitled) return saveAs();
  // If the AI wrote the file since we last saw it, nothing is written: merge its version in and try again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const d = useDoc.getState();
    const sent = d.wf;
    const r = await useStore.getState().run(api.save(d.path, sent));
    if (!r) return false;
    if ("saved" in r) {
      useDoc.getState().saved(sent, r.saved);
      useStore.getState().toast(tNow("toast.saved"));
      return true;
    }
    useDoc.getState().external(r.conflict);
  }
  useStore.getState().toast(tNow("toast.saveBusy"), true);
  return false;
}

export async function saveAs(): Promise<boolean> {
  await flushInput();
  const d = useDoc.getState();
  const to = await saveDialog({
    defaultPath: `${d.untitled ? d.wf.name || "workflow" : baseName(d.path)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!to) return false;
  const name = d.untitled && d.wf.name === "Untitled" ? baseName(to) : d.wf.name;
  const o = await useStore.getState().run(api.saveAs(d.path, to, { ...useDoc.getState().wf, name }));
  if (!o) return false;
  loaded(o);
  useStore.getState().toast(tNow("toast.saved"));
  return true;
}

/** Before leaving the current document: ask to save if needed. Returns false to stay. Deletes nothing. */
export async function confirmLeave(): Promise<boolean> {
  await flushInput();
  const d = useDoc.getState();
  const needs = d.dirty || (d.untitled && d.wf.nodes.length > 0);
  if (!needs) return true;
  const a = await useStore.getState().confirm(tNow("confirm.unsaved", { name: d.untitled ? d.wf.name : baseName(d.path) }));
  if (a === "cancel") return false;
  if (a === "yes") return save();
  return true;
}

/** Leave the current document for another one. The old untitled buffer is removed only once the new one loaded. */
async function switchTo(load: () => Promise<Opened>) {
  if (!(await confirmLeave())) return;
  const prev = useDoc.getState();
  const o = await useStore.getState().run(load);
  if (!o) return;
  if (prev.untitled && !samePath(prev.path, o.path)) await api.discard(prev.path).catch(() => undefined);
  loaded(o);
}

/** Window close: after confirmLeave, throw away an untitled buffer. */
export async function leaveForClose(): Promise<boolean> {
  if (!(await confirmLeave())) return false;
  const d = useDoc.getState();
  if (d.untitled) await api.discard(d.path).catch(() => undefined);
  return true;
}

export const newFile = () => switchTo(api.newFile);

export async function openPath(path: string) {
  if (samePath(path, useDoc.getState().path)) return;
  await switchTo(() => api.open(path));
}

export async function openFile() {
  const p = await openDialog({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  if (typeof p === "string") await openPath(p);
}

export async function boot() {
  const o = await useStore.getState().run(api.boot());
  if (o) loaded(o);
}

export function externalChange(path: string, wf: Opened["wf"]) {
  if (samePath(path, useDoc.getState().path)) useDoc.getState().external(wf);
}
