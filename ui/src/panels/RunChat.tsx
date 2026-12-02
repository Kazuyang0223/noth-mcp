// The run chat on the right: send text + files into a Run node; Output nodes answer here.
import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { fireRun, useRunChat } from "../chat/run";
import { useDoc } from "../model/doc";
import type { Att } from "../model/llm";
import { useStore, useT } from "../store";

/** Ask for files; returns their paths. */
export async function pickFilePaths(): Promise<string[]> {
  const picked = await openDialog({ multiple: true, directory: false });
  return picked === null ? [] : Array.isArray(picked) ? picked : [picked];
}

/** Ask for files and read them (shared with NOTH Chat). */
export async function pickFiles(): Promise<Att[]> {
  const paths = await pickFilePaths();
  const out: Att[] = [];
  for (const p of paths) {
    const a = await useStore.getState().run(api.readAttachment(p));
    if (a) out.push(a);
  }
  return out;
}

export function RunChat() {
  const t = useT();
  const runId = useRunChat((s) => s.runId);
  const bubbles = useRunChat((s) => s.bubbles);
  const run = useDoc((s) => s.wf.nodes.find((n) => n.id === runId));
  const [text, setText] = useState("");
  const [att, setAtt] = useState<Att[]>([]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [bubbles.length]);
  useEffect(() => { if (runId && !run) useRunChat.getState().close(); }, [runId, run]);
  if (!runId || !run) return null;

  const send = async () => {
    if (!text.trim() && !att.length) return;
    const [x, a] = [text, att];
    setText("");
    setAtt([]);
    await useRunChat.getState().send(x, a);
  };

  return (
    <aside className="runchat" onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
      <header>
        <span className="rc-title">▶ {run.title || t("kind.run")}</span>
        <span className="badge">{run.id}</span>
        <span className="spacer" />
        <button className="icon-btn" title={t("chat.runNow")} onClick={() => fireRun(run.id)}>▶</button>
        <button className="icon-btn" aria-label={t("detail.close")} onClick={() => useRunChat.getState().close()}>✕</button>
      </header>
      <div className="rc-list" ref={list}>
        {!bubbles.length && <div className="rc-empty">{t("chat.runEmpty")}</div>}
        {bubbles.map((b) => (
          <div key={b.id} className={`bubble ${b.from}`}>
            {b.text && <div className="btext">{b.text}</div>}
            {b.files && <div className="bfiles">{b.files.map((f) => <span key={f}>📎 {f}</span>)}</div>}
          </div>
        ))}
      </div>
      {att.length > 0 && (
        <div className="rc-att">
          {att.map((a, i) => <span key={i} className="chip">📎 {a.name}<button onClick={() => setAtt(att.filter((_, j) => j !== i))}>✕</button></span>)}
        </div>
      )}
      <div className="rc-input">
        <button className="icon-btn" title={t("chat.attach")} onClick={async () => setAtt([...att, ...(await pickFiles())])}>📎</button>
        <textarea className="textarea" rows={2} value={text} placeholder={t("chat.runPlaceholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } }} />
        <button className="btn primary" onClick={send} disabled={!text.trim() && !att.length}>{t("chat.send")}</button>
      </div>
    </aside>
  );
}
