// NOTH Chat: a calm bottom sheet. Collapsed it is a slim bar; expanded it can be resized by its top edge.
import { useEffect, useRef, useState } from "react";
import { useNothChat } from "../chat/noth";
import { modelName, useLlm } from "../llm";
import type { Att } from "../model/llm";
import { useStore, useT } from "../store";
import { Switch } from "../ui/Switch";
import { pickFiles } from "./RunChat";

const H_KEY = "noth.chatHeight";
const loadH = () => { try { return Number(localStorage.getItem(H_KEY)) || 300; } catch { return 300; } };

export function NothChat() {
  const t = useT();
  const c = useNothChat();
  const installed = useLlm((s) => s.installed);
  const catalog = useLlm((s) => s.catalog);
  const on = useLlm((s) => s.on);
  const setPanel = useStore((s) => s.setPanel);
  const [text, setText] = useState("");
  const [att, setAtt] = useState<Att[]>([]);
  const [h, setH] = useState(loadH);
  const list = useRef<HTMLDivElement>(null);

  // Keep a valid model picked.
  useEffect(() => {
    if (!installed.includes(c.model) && installed[0]) c.set({ model: installed[0] });
  }, [installed.join(), c.model]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [c.msgs.length, c.busy]);

  const row = catalog.find((x) => x.id === c.model);
  const ready = on && installed.length > 0;

  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    const y0 = e.clientY, h0 = h;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let last = h0;
    const move = (ev: PointerEvent) => { last = Math.min(Math.max(160, h0 + (y0 - ev.clientY)), window.innerHeight - 140); setH(last); };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      try { localStorage.setItem(H_KEY, String(last)); } catch { /* ignore */ }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const send = async () => {
    if ((!text.trim() && !att.length) || c.busy || !ready) return;
    const [x, a] = [text, att];
    setText("");
    setAtt([]);
    await c.send(x, a);
  };

  if (c.collapsed) {
    return (
      <div className="nchat collapsed" onClick={() => c.set({ collapsed: false })}>
        <span className="nc-dot" />
        <span className="nc-name">NOTH Chat</span>
        <span className="nc-sub">{ready ? modelName(catalog, c.model) : t("nchat.noModel")}</span>
        <span className="spacer" />
        {c.busy && <span className="nc-sub">{t("ai.thinking")}</span>}
        <span className="nc-chev">⌃</span>
      </div>
    );
  }

  return (
    <div className="nchat" style={{ height: h }} onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
      <div className="nc-grip" onPointerDown={resize}><span /></div>
      <header>
        <span className="nc-dot" />
        <span className="nc-name">NOTH Chat</span>
        {ready ? (
          <select className="nc-select" value={c.model} onChange={(e) => c.set({ model: e.target.value })}>
            {installed.map((id) => <option key={id} value={id}>{modelName(catalog, id)}</option>)}
          </select>
        ) : (
          <button className="btn small" onClick={() => setPanel("addModel")}>{installed.length ? t("nchat.turnOn") : t("llm.add")}</button>
        )}
        {row?.think && (
          <label className="nc-toggle"><Switch small on={c.think} onChange={(v) => c.set({ think: v })} label={t("llm.reasoning")} />{t("llm.reasoning")}</label>
        )}
        <label className="nc-toggle"><Switch small on={c.readFlow} onChange={(v) => c.set({ readFlow: v })} label={t("nchat.readFlow")} />{t("nchat.readFlow")}</label>
        <label className="nc-toggle"><Switch small on={c.editFlow} onChange={(v) => c.set({ editFlow: v })} label={t("nchat.editFlow")} />{t("nchat.editFlow")}</label>
        <span className="spacer" />
        <button className="icon-btn" title={t("nchat.clear")} onClick={() => c.clear()}>⟲</button>
        <button className="icon-btn" title={t("nchat.collapse")} onClick={() => c.set({ collapsed: true })}>⌄</button>
      </header>
      <div className="nc-list" ref={list}>
        {!c.msgs.length && <div className="nc-empty">{t("nchat.empty")}</div>}
        {c.msgs.map((m) => (
          <div key={m.id} className={`nmsg ${m.role}${m.err ? " err" : ""}`}>
            {m.reasoning && <details className="reasoning"><summary>{t("nchat.reasoning")}</summary><pre>{m.reasoning}</pre></details>}
            {m.tools && <div className="nc-tools">{m.tools.map((x) => <span key={x}>🔧 {t(`nchat.tool.${x}`)}</span>)}</div>}
            {m.text && <div className="btext">{m.text}</div>}
            {m.files && <div className="bfiles">{m.files.map((f) => <span key={f}>📎 {f}</span>)}</div>}
          </div>
        ))}
        {c.busy && <div className="nmsg assistant typing"><span /><span /><span /></div>}
      </div>
      {att.length > 0 && (
        <div className="rc-att">
          {att.map((a, i) => <span key={i} className="chip">📎 {a.name}<button onClick={() => setAtt(att.filter((_, j) => j !== i))}>✕</button></span>)}
        </div>
      )}
      <div className="nc-input">
        <button className="icon-btn" title={t("chat.attach")} onClick={async () => setAtt([...att, ...(await pickFiles())])}>📎</button>
        <textarea className="textarea" rows={1} value={text} placeholder={ready ? t("nchat.placeholder") : t("nchat.noModel")} disabled={!ready}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } }} />
        <button className="nc-send" onClick={send} disabled={!ready || c.busy || (!text.trim() && !att.length)} aria-label={t("chat.send")}>↑</button>
      </div>
    </div>
  );
}
