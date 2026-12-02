// The run chat on the right: send text + files into a Run node; LLM nodes' reasoning and Output nodes answer here.
import { useEffect, useRef } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { fireRun, useRunChat } from "../chat/run";
import { useDoc } from "../model/doc";
import type { Att } from "../model/llm";
import { useStore, useT } from "../store";
import { Icon } from "../ui/Icon";
import { Composer, FileCards, Md, Thinking } from "./ChatParts";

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
  const list = useRef<HTMLDivElement>(null);
  const last = bubbles.at(-1);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [bubbles.length, last?.reasoning]);
  useEffect(() => { if (runId && !run) useRunChat.getState().close(); }, [runId, run]);
  if (!runId || !run) return null;

  return (
    <aside className="runchat" onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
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
              : <div className="dots"><span /><span /><span /></div>}
          </div>
        ) : (
          <div key={b.id} className={`bubble ${b.from}`}>
            {b.files && <FileCards files={b.files} />}
            {b.text && (b.from === "out" ? <div className="btext"><Md text={b.text} /></div> : <div className="btext">{b.text}</div>)}
          </div>
        ))}
      </div>
      <div className="rc-foot">
        <Composer placeholder={t("chat.runPlaceholder")} onPick={pickFiles} onSend={(x, a) => { void useRunChat.getState().send(x, a); }} />
      </div>
    </aside>
  );
}
