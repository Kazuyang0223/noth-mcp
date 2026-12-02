// Code files the AI wrote: a card in the chat (View / Download) and a large viewer.
import { useEffect, useState } from "react";
import { create } from "zustand";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { extOf, type CodeFile } from "../chat/code";
import { useStore, useT } from "../store";
import { copyText } from "../ui/editmenu";
import { Icon } from "../ui/Icon";

export const useCodeView = create<{ file: CodeFile | null }>(() => ({ file: null }));

/** Ask where to save, then write the file. */
export async function downloadCode(f: CodeFile) {
  const ext = f.name.includes(".") ? f.name.split(".").pop()! : extOf(f.lang);
  const to = await saveDialog({ defaultPath: f.name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (to) await useStore.getState().run(api.saveText(to, f.text).then(() => useStore.getState().toast(f.name)));
}

const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toUpperCase().slice(0, 4) : "CODE");

export function CodeCard({ f }: { f: CodeFile }) {
  const t = useT();
  return (
    <div className="codecard">
      <span className="fext">{ext(f.name)}</span>
      <div className="cc-main">
        <span className="cc-name">{f.name}</span>
        <small>{t("code.lines", { n: f.lines })}</small>
      </div>
      <button className="btn small" onClick={() => useCodeView.setState({ file: f })}><Icon name="eye" size={13} /> {t("code.view")}</button>
      <button className="nc-icon" title={t("image.download")} aria-label={t("image.download")} onClick={() => { void downloadCode(f); }}><Icon name="download" /></button>
    </div>
  );
}

export function CodeViewer() {
  const t = useT();
  const f = useCodeView((s) => s.file);
  const [copied, setCopied] = useState(false);
  const close = () => useCodeView.setState({ file: null });
  useEffect(() => {
    if (!f) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [f]);
  if (!f) return null;
  return (
    <div className="lightbox" onClick={close} role="dialog" aria-label={f.name}>
      <div className="codeview" onClick={(e) => e.stopPropagation()}>
        <header>
          <span className="fext">{ext(f.name)}</span>
          <span className="cv-name">{f.name}</span>
          <small>{t("code.lines", { n: f.lines })}</small>
          <span className="spacer" />
          <button className="nc-icon" title={t("edit.copy")} aria-label={t("edit.copy")}
            onClick={() => { void copyText(f.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}>
            <Icon name={copied ? "check" : "copy"} />
          </button>
          <button className="nc-icon" title={t("image.download")} aria-label={t("image.download")} onClick={() => { void downloadCode(f); }}><Icon name="download" /></button>
          <button className="nc-icon" aria-label={t("detail.close")} onClick={close}><Icon name="close" /></button>
        </header>
        <pre className="cv-body">
          {f.text.split("\n").map((l, i) => <div key={i} className="cv-line"><span className="cv-no">{i + 1}</span><code>{l || " "}</code></div>)}
        </pre>
      </div>
    </div>
  );
}
