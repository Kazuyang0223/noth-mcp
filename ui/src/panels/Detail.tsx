import { useEffect, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { useStore, useT } from "../store";
import { Segmented } from "../ui/Switch";
import type { Fields, GNode, Status } from "../types";

const STATUSES: Status[] = ["todo", "run", "done", "err", "ask", "off"];

/**
 * Edit-in-place field. Saves on blur (and Enter for single-line). While focused, outside updates
 * (e.g. the AI editing the same node) don't clobber what the user is typing; when not focused it
 * follows the stored value. Enter during IME composition (Japanese/Chinese input) is ignored.
 * Escape reverts.
 */
export function Field({ value, onCommit, multiline, readOnly, placeholder }: {
  value: string; onCommit: (v: string) => void; multiline?: boolean; readOnly?: boolean; placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const cancel = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value); }, [value]);
  const common = {
    value: draft,
    readOnly,
    placeholder,
    onFocus: () => { focused.current = true; cancel.current = false; },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
    onBlur: () => {
      focused.current = false;
      if (cancel.current) { setDraft(value); return; }
      if (draft !== value) onCommit(draft);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") { cancel.current = true; e.currentTarget.blur(); }
      else if (e.key === "Enter" && !multiline) e.currentTarget.blur();
    },
  };
  return multiline ? <textarea className="textarea" {...common} /> : <input className="input" {...common} />;
}

function Text({ n, f, multiline, readOnly, placeholder, save }: {
  n: GNode; f: "title" | "body" | "result" | "err"; multiline?: boolean; readOnly: boolean; placeholder?: string;
  save: (f: Fields) => void;
}) {
  return <Field key={`${n.id}:${f}`} value={n[f] ?? ""} multiline={multiline} readOnly={readOnly} placeholder={placeholder}
    onCommit={(v) => save({ [f]: v })} />;
}

type Pos = { x: number; y: number } | null;
const POS_KEY = "noth.detailPos";
const loadPos = (): Pos => { try { return JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); } catch { return null; } };
const savePos = (p: Pos) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* ignore */ } };

/**
 * Lets the panel be dragged by its header within its container. Position is remembered;
 * null means the default bottom-center spot. Kept inside the visible area on resize.
 */
function useDraggable() {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos>(loadPos);
  const clamp = (x: number, y: number) => {
    const el = ref.current, box = el?.parentElement;
    if (!el || !box) return { x, y };
    return {
      x: Math.min(Math.max(0, x), Math.max(0, box.clientWidth - el.offsetWidth)),
      y: Math.min(Math.max(0, y), Math.max(0, box.clientHeight - 40)),
    };
  };
  useEffect(() => {
    const fit = () => setPos((p) => (p ? clamp(p.x, p.y) : p));
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, textarea")) return;
    const el = ref.current, box = el?.parentElement;
    if (!el || !box) return;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const dx = e.clientX - (r.left - b.left), dy = e.clientY - (r.top - b.top);
    const header = e.currentTarget;
    header.setPointerCapture(e.pointerId);
    let last: Pos = null;
    const move = (ev: PointerEvent) => { last = clamp(ev.clientX - dx, ev.clientY - dy); setPos(last); };
    const up = () => {
      header.removeEventListener("pointermove", move);
      header.removeEventListener("pointerup", up);
      if (last) savePos(last);
    };
    header.addEventListener("pointermove", move);
    header.addEventListener("pointerup", up);
  };
  const reset = () => { setPos(null); savePos(null); };
  return { ref, pos, onPointerDown, reset };
}

export function Detail() {
  const drag = useDraggable();
  const t = useT();
  const pid = useStore((s) => s.pid);
  const past = useStore((s) => s.past);
  const live = useStore((s) => s.view);
  const view = past?.view ?? live;
  const id = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const run = useStore((s) => s.run);
  const [answer, setAnswer] = useState("");
  useEffect(() => setAnswer(""), [id]); // a draft answer belongs to one node
  const n = view?.graph.nodes.find((x) => x.id === id);
  if (!n || !pid) return null;
  const readOnly = !!past;
  const gate = n.k === "and" || n.k === "or";
  const save = (f: Fields) => run(api.set(pid, n.id, f));
  const outputs = view!.graph.edges.filter((e) => e.from === n.id && e.k === "flow" && e.on);
  const title = (to: string) => view!.graph.nodes.find((x) => x.id === to)?.title || to;

  return (
    <div ref={drag.ref} className={`sheet${drag.pos ? " moved" : ""}`}
      style={drag.pos ? { left: drag.pos.x, top: drag.pos.y } : undefined}
      onKeyDown={(e) => e.stopPropagation()}>
      <header className="drag" onPointerDown={drag.onPointerDown} onDoubleClick={drag.reset} title={t("detail.dragHint")}>
        <span className="badge">{n.id}</span>
        <span className="badge">{t(`kind.${n.k}`)}</span>
        <span className="hint">{t("detail.by")}: {n.by}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => select(null)} aria-label={t("detail.close")}>✕</button>
      </header>

      {!gate && (
        <div className="field"><label>{t("detail.title")}</label><Text n={n} f="title" readOnly={readOnly} save={save} /></div>
      )}

      <div className="field">
        <label>{t("detail.status")}</label>
        <div>
          {gate || readOnly ? <span className="badge">{t(`status.${n.s}`)}</span> : (
            <Segmented value={n.s} onChange={(s) => save({ s })}
              options={STATUSES.map((s) => ({ v: s, label: t(`status.${s}`) }))} />
          )}
        </div>
      </div>

      {n.k === "branch" && (
        <div className="field">
          <label>{t("detail.mode")}</label>
          <div>
            <Segmented value={n.mode ?? "user"} onChange={(m) => !readOnly && run(api.put(pid, { nodes: [{ id: n.id, mode: m }] }))}
              options={[{ v: "user", label: t("mode.user") }, { v: "ai", label: t("mode.ai") }]} />
          </div>
        </div>
      )}

      {n.k === "branch" && outputs.length > 0 && (
        <div className="field">
          <label>{t("detail.choose")}</label>
          <div className="choices" style={{ marginTop: 0 }}>
            {outputs.map((e) => (
              <button key={e.id} disabled={readOnly} style={n.picked?.includes(e.to) ? { background: "rgba(255,159,46,0.25)" } : undefined}
                onClick={() => run(api.pick(pid, n.id, [e.to]))}>
                {e.label || title(e.to)}
              </button>
            ))}
          </div>
        </div>
      )}

      {n.q && (
        <div className="field">
          <label>{t("detail.question")}</label>
          <div>
            <div style={{ color: "var(--ask)", paddingTop: 4 }}>{n.q}</div>
            {n.a ? <div style={{ marginTop: 4 }}>→ {n.a}</div> : !readOnly && n.k !== "branch" && (
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <input className="input" placeholder={t("detail.answer")} value={answer} onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && answer.trim()) { run(api.answer(pid, n.id, answer.trim())); setAnswer(""); } }} />
                <button className="btn primary" disabled={!answer.trim()}
                  onClick={() => { run(api.answer(pid, n.id, answer.trim())); setAnswer(""); }}>{t("detail.send")}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {!gate && (
        <>
          <div className="field"><label>{t("detail.body")}</label><Text n={n} f="body" multiline readOnly={readOnly} save={save} /></div>
          <div className="field"><label>{t("detail.result")}</label><Text n={n} f="result" multiline readOnly={readOnly} save={save} /></div>
          {(n.s === "err" || n.err) && (
            <div className="field"><label>{t("detail.error")}</label><Text n={n} f="err" readOnly={readOnly} save={save} /></div>
          )}
          <div className="field">
            <label>{t("detail.tags")}</label>
            <Field key={`${n.id}:tags`} value={(n.tags ?? []).join(", ")} readOnly={readOnly} placeholder={t("detail.tagsHint")}
              onCommit={(v) => {
                // accept ASCII and full-width commas (common with Japanese/Chinese input)
                const tags = v.split(/[,、，]/).map((s) => s.trim()).filter(Boolean);
                if (tags.join(",") !== (n.tags ?? []).join(",")) save({ tags });
              }} />
          </div>
          <div className="field">
            <label>{t("detail.files")}</label>
            <div className="files">
              {(n.files ?? []).map((f) => (
                <div key={f} className="file">
                  {/* Reveal in Explorer rather than open: paths come from the AI and may be executables. */}
                  <span onClick={() => run(revealItemInDir(f))}>📎 {f}</span>
                  {!readOnly && <button className="icon-btn" style={{ height: 20 }} onClick={() => save({ files: (n.files ?? []).filter((x) => x !== f) })}>✕</button>}
                </div>
              ))}
              <span className="hint">{t("detail.filesHint")}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
