// NOTH Chat: a calm bottom sheet. Collapsed it is a small capsule; expanded it can be resized by its top edge.
import { useEffect, useRef, useState } from "react";
import { useNothChat } from "../chat/noth";
import { modelName, useLlm } from "../llm";
import { useStore, useT } from "../store";
import { Icon } from "../ui/Icon";
import { Composer, FileCards, Md, Quote, ReplyBtn, Thinking } from "./ChatParts";
import { pickFiles } from "./RunChat";

const H_KEY = "noth.chatHeight";
const loadH = () => { try { return Number(localStorage.getItem(H_KEY)) || 340; } catch { return 340; } };

function Pill({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return <button className={`pill${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}><span className="pdot" />{label}</button>;
}

export function NothChat() {
  const t = useT();
  const c = useNothChat();
  const installed = useLlm((s) => s.installed);
  const catalog = useLlm((s) => s.catalog);
  const on = useLlm((s) => s.on);
  const setPanel = useStore((s) => s.setPanel);
  const [h, setH] = useState(loadH);
  const list = useRef<HTMLDivElement>(null);

  // Keep a valid model picked.
  useEffect(() => {
    if (!installed.includes(c.model) && installed[0]) c.set({ model: installed[0] });
  }, [installed.join(), c.model]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [c.msgs.length, c.live?.text, c.live?.reasoning, c.live?.tools.length]);

  const row = catalog.find((x) => x.id === c.model);
  const ready = on && installed.length > 0;

  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    const y0 = e.clientY, h0 = h;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let last = h0;
    const move = (ev: PointerEvent) => { last = Math.min(Math.max(200, h0 + (y0 - ev.clientY)), window.innerHeight - 140); setH(last); };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      try { localStorage.setItem(H_KEY, String(last)); } catch { /* ignore */ }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  if (c.collapsed) {
    return (
      <div className="nchat-dock">
        <button className="nchat-capsule" onClick={() => c.set({ collapsed: false })}>
          <Icon name="chat" />
          <span className="cap-text">{ready ? t("nchat.placeholderShort") : t("nchat.noModelShort")}</span>
          {c.busy ? <span className="cap-sub live">{t("chat.thinking")}</span> : ready && <span className="cap-sub">{modelName(catalog, c.model)}</span>}
          <Icon name="up" size={14} />
        </button>
      </div>
    );
  }

  const live = c.live;
  return (
    <div className="nchat" style={{ height: h }} onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
      <div className="nc-grip" onPointerDown={resize}><span /></div>
      <header className="nc-head">
        <span className="nc-name">NOTH Chat</span>
        {ready ? (
          <select className="nc-model" value={c.model} onChange={(e) => c.set({ model: e.target.value })}>
            {installed.map((id) => <option key={id} value={id}>{modelName(catalog, id)}</option>)}
          </select>
        ) : (
          <button className="pill on" onClick={() => setPanel("addModel")}>{installed.length ? t("nchat.turnOn") : t("llm.add")}</button>
        )}
        <span className="spacer" />
        <div className="nc-pills">
          {row?.think && <Pill on={c.think} label={t("llm.reasoning")} onClick={() => c.set({ think: !c.think })} />}
          <Pill on={c.readFlow} label={t("nchat.readFlow")} onClick={() => c.set({ readFlow: !c.readFlow })} />
          <Pill on={c.editFlow} label={t("nchat.editFlow")} onClick={() => c.set({ editFlow: !c.editFlow })} />
        </div>
        <button className="nc-icon" title={t("nchat.clear")} onClick={() => c.clear()} disabled={c.busy}><Icon name="newchat" /></button>
        <button className="nc-icon" title={t("nchat.collapse")} onClick={() => c.set({ collapsed: true })}><Icon name="down" /></button>
      </header>
      <div className="nc-list" ref={list}>
        <div className="nc-col">
          {!c.msgs.length && <div className="nc-empty">{t("nchat.empty")}</div>}
          {c.msgs.map((m) => (
            <div key={m.id} className={`nmsg ${m.role}${m.err ? " err" : ""}`}>
              {m.text && !m.err && <ReplyBtn onClick={() => c.setReply(m.text)} />}
              {m.quote && <Quote text={m.quote} />}
              {m.reasoning && <Thinking text={m.reasoning} live={false} label={t("nchat.reasoning")} />}
              {m.tools && <ToolRow tools={m.tools} />}
              {m.files && <FileCards files={m.files} />}
              {m.text && (m.role === "assistant" && !m.err ? <Md text={m.text} /> : <div className="btext">{m.text}</div>)}
            </div>
          ))}
          {live && (
            <div className="nmsg assistant">
              {live.reasoning && <Thinking text={live.reasoning} live={!live.text} label={t("nchat.reasoning")} />}
              {live.tools.length > 0 && <ToolRow tools={live.tools} />}
              {live.text ? <div className="btext">{live.text}<span className="caret" /></div>
                : !live.reasoning && <div className="dots"><span /><span /><span /></div>}
            </div>
          )}
        </div>
      </div>
      <div className="nc-foot">
        <Composer placeholder={ready ? t("nchat.placeholder") : t("nchat.noModel")} disabled={!ready} busy={c.busy}
          onPick={pickFiles} onSend={(x, a) => { void c.send(x, a); }} reply={c.reply} onCancelReply={() => c.setReply(null)} />
      </div>
    </div>
  );
}

function ToolRow({ tools }: { tools: string[] }) {
  const t = useT();
  return <div className="nc-tools">{tools.map((x) => <span key={x}><Icon name="tool" size={12} />{t(`nchat.tool.${x}`)}</span>)}</div>;
}
