// Generated images in the run chat: a grid, a large view on click, Download and Save all.
import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import type { Att } from "../model/llm";
import { useStore, useT } from "../store";
import { Icon } from "../ui/Icon";
import { remember } from "./lru";

const cache = new Map<string, string>();

/** The picture of an image attachment: its data URL, or its file read once (and remembered). */
export function useImageSrc(a: Att | undefined): string | undefined {
  const [src, setSrc] = useState(() => a?.data_url ?? (a?.path ? cache.get(a.path) : undefined));
  useEffect(() => {
    if (!a || a.data_url || !a.path) { setSrc(a?.data_url); return; }
    const hit = cache.get(a.path);
    if (hit) { setSrc(hit); return; }
    let alive = true;
    api.readAttachment(a.path).then((r) => {
      if (!r.data_url) return;
      remember(cache, a.path!, r.data_url, 24);
      if (alive) setSrc(r.data_url);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [a?.path, a?.data_url]); // eslint-disable-line react-hooks/exhaustive-deps
  return src;
}

async function download(a: Att, label: string) {
  if (!a.path) return;
  const ext = a.name.split(".").pop() ?? "png";
  const to = await saveDialog({ defaultPath: a.name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (to) await useStore.getState().run(api.saveFile(a.path, to).then(() => useStore.getState().toast(label)));
}

function Thumb({ a, onOpen }: { a: Att; onOpen: () => void }) {
  const t = useT();
  const src = useImageSrc(a);
  return (
    <div className="gimg">
      <button className="gimg-open" onClick={onOpen} aria-label={a.name}>
        {src ? <img src={src} alt={a.name} /> : <span className="gimg-wait" />}
      </button>
      <button className="gimg-dl" title={t("image.download")} onClick={() => download(a, a.name)}><Icon name="download" size={14} /></button>
    </div>
  );
}

function Lightbox({ a, onClose }: { a: Att; onClose: () => void }) {
  const t = useT();
  const src = useImageSrc(a);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="lightbox" onClick={onClose} role="dialog" aria-label={a.name}>
      {src && <img src={src} alt={a.name} onClick={(e) => e.stopPropagation()} />}
      <div className="lb-bar" onClick={(e) => e.stopPropagation()}>
        <span className="lb-name">{a.name}</span>
        <button className="nc-icon" title={t("image.download")} aria-label={t("image.download")} onClick={() => download(a, a.name)}><Icon name="download" /></button>
        <button className="nc-icon" onClick={onClose} aria-label={t("detail.close")}><Icon name="close" /></button>
      </div>
    </div>
  );
}

export function ImageGrid({ images }: { images: Att[] }) {
  const t = useT();
  const [open, setOpen] = useState<Att | null>(null);
  const saveAll = async () => {
    const dir = await openDialog({ directory: true, multiple: false });
    if (typeof dir !== "string") return;
    const n = await useStore.getState().run(api.saveFiles(images.flatMap((a) => (a.path ? [a.path] : [])), dir));
    if (n !== undefined) useStore.getState().toast(t("image.saved", { n }));
  };
  return (
    <div className="gimgs">
      <div className={`gimg-grid n${Math.min(images.length, 4)}`}>
        {images.map((a) => <Thumb key={a.path ?? a.name} a={a} onOpen={() => setOpen(a)} />)}
      </div>
      {images.length > 1 && <button className="btn small gimg-all" onClick={saveAll}><Icon name="download" size={13} /> {t("image.saveAll")}</button>}
      {open && <Lightbox a={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
