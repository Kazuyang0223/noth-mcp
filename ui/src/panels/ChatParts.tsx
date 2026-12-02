// Pieces both chats share: attached-file cards, the reasoning block, and the composer capsule.
import { useEffect, useRef, useState } from "react";
import type { FileView } from "../chat/live";
import { blocks, inline } from "../chat/md";
import { codeFilesOf } from "../chat/code";
import { CodeCard } from "./CodeView";
import type { Att } from "../model/llm";
import { useT } from "../store";
import { Icon } from "../ui/Icon";

function Spans({ s }: { s: string }) {
  return <>{inline(s).map((x, i) => (x.t === "b" ? <strong key={i}>{x.v}</strong> : x.t === "code" ? <code key={i}>{x.v}</code> : <span key={i}>{x.v}</span>))}</>;
}

/** A reply, with simple Markdown (headings, lists, bold). Code blocks become code files (view / download). */
export function Md({ text }: { text: string }) {
  const bs = blocks(text);
  const files = codeFilesOf(bs);
  let code = 0;
  const skip = new Set(files.map((f) => f.nameLine));
  return (
    <div className="md">
      {bs.map((b, i) => {
        if (skip.has(i)) return null;
        if (b.t === "ul" || b.t === "ol") {
          const items = b.items.map((it, j) => <li key={j}><Spans s={it} /></li>);
          return b.t === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
        }
        if (b.t === "pre") return <CodeCard key={i} f={files[code++]} />;
        if (b.t === "h") return <div key={i} className="mh"><Spans s={b.v} /></div>;
        return <p key={i}><Spans s={b.v} /></p>;
      })}
    </div>
  );
}

const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toUpperCase().slice(0, 4) : "FILE");

/** Attached files: images as previews, other files as small cards. */
export function FileCards({ files, onRemove }: { files: FileView[]; onRemove?: (i: number) => void }) {
  return (
    <div className="fcards">
      {files.map((f, i) => (
        <div key={`${f.name}-${i}`} className={`fcard${f.thumb ? " img" : ""}`} title={f.name}>
          {f.thumb ? <img src={f.thumb} alt={f.name} /> : (
            <>
              <span className="fext">{ext(f.name)}</span>
              <span className="fname">{f.name}</span>
            </>
          )}
          {onRemove && <button className="fx" aria-label="remove" onClick={() => onRemove(i)}><Icon name="close" size={10} /></button>}
        </div>
      ))}
    </div>
  );
}

/** Reasoning: open and following along while it is written, folded once the answer is done. */
export function Thinking({ text, live, label }: { text: string; live: boolean; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(live);
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => setOpen(live), [live]);
  useEffect(() => { if (live && pre.current) pre.current.scrollTop = pre.current.scrollHeight; }, [text, live]);
  return (
    <div className={`think${live ? " live" : ""}${open ? " open" : ""}`}>
      <button className="think-head" onClick={() => setOpen(!open)}>
        <Icon name="spark" size={13} />
        <span>{live ? t("chat.thinking") : label}</span>
        <Icon name={open ? "up" : "down"} size={12} />
      </button>
      {open && text && <pre ref={pre}>{text}</pre>}
    </div>
  );
}

/** A small quote of the message a user message replies to. */
export function Quote({ text }: { text: string }) {
  return <div className="mquote"><Icon name="reply" size={11} /><span>{text}</span></div>;
}

/** The reply button shown when hovering a message. */
export function ReplyBtn({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button className="msg-reply" title={t("chat.reply")} aria-label={t("chat.reply")} onClick={onClick}><Icon name="reply" size={13} /></button>;
}

export const toView = (a: Att): FileView => (a.kind === "image" && a.data_url ? { name: a.name, kind: "image", thumb: a.data_url } : { name: a.name, kind: a.kind });

/** The input capsule: attached files on top, then attach / text / send. Enter sends, Shift+Enter makes a new line. */
export function Composer({ placeholder, disabled, busy, onPick, onSend, reply, onCancelReply }: {
  placeholder: string;
  /** The message being replied to (shown above the input). */
  reply?: string | null;
  onCancelReply?: () => void;
  disabled?: boolean;
  busy?: boolean;
  onPick: () => Promise<Att[]>;
  onSend: (text: string, att: Att[]) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [att, setAtt] = useState<Att[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);
  useEffect(() => { if (reply) ta.current?.focus(); }, [reply]);
  const can = !disabled && !busy && (text.trim() !== "" || att.length > 0);
  const send = () => {
    if (!can) return;
    onSend(text, att);
    setText("");
    setAtt([]);
  };
  return (
    <div className={`composer${disabled ? " off" : ""}`}>
      {reply && (
        <div className="cmp-reply">
          <Icon name="reply" size={13} />
          <span>{reply}</span>
          <button className="fx" aria-label={t("chat.cancelReply")} title={t("chat.cancelReply")} onClick={onCancelReply}><Icon name="close" size={10} /></button>
        </div>
      )}
      {att.length > 0 && <FileCards files={att.map(toView)} onRemove={(i) => setAtt(att.filter((_, j) => j !== i))} />}
      <div className="cmp-row">
        <button className="cmp-btn" title={t("chat.attach")} disabled={disabled} onClick={async () => setAtt([...att, ...(await onPick())])}>
          <Icon name="clip" />
        </button>
        <textarea ref={ta} rows={1} value={text} placeholder={placeholder} disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } }} />
        <button className="cmp-send" onClick={send} disabled={!can} aria-label={t("chat.send")}><Icon name="send" /></button>
      </div>
    </div>
  );
}
