// File actions: New / Open / recent / Save / Save As, with the unsaved-changes prompt.
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { useDoc } from "./model/doc";
import type { Opened } from "./model/types";
import { useSim } from "./sim/useSim";
import { tNow, useStore } from "./store";

export const baseName = (p: string) => p.split(/[\\/]/).pop()?.replace(/\.json$/i, "") ?? p;
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function loaded(o: Opened) {
  useDoc.getState().load(o);
  useSim.getState().reset(o.wf);
  useStore.getState().setSel({ nodes: [], edges: [] });
}

export async function save(): Promise<boolean> {
  const d = useDoc.getState();
  if (d.untitled) return saveAs();
  const r = await useStore.getState().run(api.save(d.path, d.wf));
  if (!r) return false;
  useDoc.getState().saved(r);
  useStore.getState().toast(tNow("toast.saved"));
  return true;
}

export async function saveAs(): Promise<boolean> {
  const d = useDoc.getState();
  const to = await saveDialog({
    defaultPath: `${d.untitled ? d.wf.name || "workflow" : baseName(d.path)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!to) return false;
  const name = d.untitled && d.wf.name === "Untitled" ? baseName(to) : d.wf.name;
  const o = await useStore.getState().run(api.saveAs(d.path, to, { ...d.wf, name }));
  if (!o) return false;
  loaded(o);
  useStore.getState().toast(tNow("toast.saved"));
  return true;
}

/** Before leaving the current document: ask to save if needed. Returns false to stay. */
export async function confirmLeave(): Promise<boolean> {
  const d = useDoc.getState();
  const needs = d.dirty || (d.untitled && d.wf.nodes.length > 0);
  if (needs) {
    const a = await useStore.getState().confirm(tNow("confirm.unsaved", { name: d.untitled ? d.wf.name : baseName(d.path) }));
    if (a === "cancel") return false;
    if (a === "yes" && !(await save())) return false;
  }
  const after = useDoc.getState();
  if (after.untitled) await api.discard(after.path).catch(() => undefined);
  return true;
}

export async function newFile() {
  if (!(await confirmLeave())) return;
  const o = await useStore.getState().run(api.newFile());
  if (o) loaded(o);
}

export async function openPath(path: string) {
  if (samePath(path, useDoc.getState().path)) return;
  if (!(await confirmLeave())) return;
  const o = await useStore.getState().run(api.open(path));
  if (o) loaded(o);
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
