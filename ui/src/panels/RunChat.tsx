// The run chat on the right: send text + files into a Run node; LLM nodes' reasoning and Output nodes answer here.
import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { fireRun, useRunChat } from "../chat/run";
import { useDoc } from "../model/doc";
import type { Att } from "../model/llm";
import { useStore, useT } from "../store";
import { Icon } from "../ui/Icon";
import { Composer, FileCards, Md, Quote, ReplyBtn, Thinking } from "./ChatParts";
import { ImageGrid } from "./ImageGrid";
import { clampWidth, loadWidth, RC_DEFAULT, saveWidth } from "./rcwidth";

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
  const reply = useRunChat((s) => s.reply);
  const run = useDoc((s) => s.wf.nodes.find((n) => n.id === runId));
  const list = useRef<HTMLDivElement>(null);
  const last = bubbles.at(-1);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [bubbles.length, last?.reasoning, last?.progress?.image]);
  useEffect(() => { if (runId && !run) useRunChat.getState().close(); }, [runId, run]);
  const [width, setWidth] = useState(() => clampWidth(loadWidth(), window.innerWidth));
  const open = !!(runId && run);
  // Toasts and the download card move left of the open chat.
  useEffect(() => {
    const root = document.documentElement.style;
    if (open) root.setProperty("--rc-w", `${width}px`);
    else root.removeProperty("--rc-w");
    return () => { root.removeProperty("--rc-w"); };
  }, [open, width]);
  useEffect(() => {
    const fit = () => setWidth((w) => clampWidth(w, window.innerWidth));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  /** Drag the left edge to make the chat wider or narrower. */
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = width;
    let w = w0;
    const move = (m: PointerEvent) => { w = clampWidth(w0 + (x0 - m.clientX), window.innerWidth); setWidth(w); };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); saveWidth(w); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  if (!runId || !run) return null;

  return (
    <aside className="runchat" style={{ width }} onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
      <div className="rc-resize" role="separator" aria-orientation="vertical" title={t("chat.resize")} onPointerDown={drag}
        onDoubleClick={() => { setWidth(clampWidth(RC_DEFAULT, window.innerWidth)); saveWidth(RC_DEFAULT); }} />
      <header>
        <span className="rc-title">{run.title || t("kind.run")}</span>
        <span className="badge">{run.id}</span>
        <span className="spacer" />
        <button className="nc-icon" title={t("chat.runNow")} onClick={() => fireRun(run.id)}><Icon name="play" /></button>
        <button className="nc-icon" aria-label={t("detail.close")} onClick={() => useRunChat.getState().close()}><Icon name="close" /></button>
      </header>
      <div className="rc-list" ref={list}>
        {!bubbles.length && <div className="rc-empty">{t("chat.runEmpty")}</div>}
        {bubbles.map((b) => b.from === "llm" ? (
          <div key={b.id} className="rc-step">
            <span className="rc-step-name">{b.title}</span>
            {b.reasoning ? <Thinking text={b.reasoning} live={!!b.live} label={t("nchat.reasoning")} />
              : b.progress ? (
                <div className="gen-progress">
                  <span>{b.progress.steps ? t("image.working", { i: b.progress.image, n: b.progress.count, s: b.progress.step, t: b.progress.steps }) : t("image.finishing", { i: b.progress.image, n: b.progress.count })}</span>
                  <div className="gen-bar"><i style={{ width: `${Math.round((((b.progress.image - 1) + (b.progress.steps ? b.progress.step / b.progress.steps : 0.9)) / Math.max(1, b.progress.count)) * 100)}%` }} /></div>
                </div>
              ) : <div className="dots"><span /><span /><span /></div>}
          </div>
        ) : (
          <div key={b.id} className={`bubble ${b.from}`}>
            {b.text && <ReplyBtn onClick={() => useRunChat.getState().setReply(b.text)} />}
            {b.quote && <Quote text={b.quote} />}
            {b.files && <FileCards files={b.files} />}
            {b.images && <ImageGrid images={b.images} />}
            {b.text && (b.from === "out" ? <div className="btext"><Md text={b.text} /></div> : <div className="btext">{b.text}</div>)}
          </div>
        ))}
      </div>
      <div className="rc-foot">
        <Composer placeholder={t("chat.runPlaceholder")} onPick={pickFiles} onSend={(x, a) => { void useRunChat.getState().send(x, a); }}
          reply={reply} onCancelReply={() => useRunChat.getState().setReply(null)} />
      </div>
    </aside>
  );
}
