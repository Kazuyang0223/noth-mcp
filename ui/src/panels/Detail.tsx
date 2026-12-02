import { useEffect, useRef, useState } from "react";
import { addPort, patchEdge, patchFrame, patchNode, removeItems, useDoc } from "../model/doc";
import type { Port, Rule, Val, WNode, Workflow } from "../model/types";
import { useStore, useT } from "../store";
import { Segmented } from "../ui/Switch";
import { BOOL, SIG, SWATCHES } from "../canvas/EdgeView";
import { AiFields } from "./AiFields";
import { pickFilePaths } from "./RunChat";
import { useRunChat } from "../chat/run";
import { LlmFields } from "./LlmFields";
import { ImageFields } from "./ImageFields";

/**
 * Edit-in-place field. Saves on blur (and Enter for single-line). While focused, outside updates
 * (e.g. the AI editing the same node) don't clobber what the user is typing; when not focused it
 * follows the stored value. Enter during IME composition (Japanese/Chinese input) is ignored.
 * Escape reverts.
 */
export function Field({ value, onCommit, multiline, placeholder }: {
  value: string; onCommit: (v: string) => void; multiline?: boolean; placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const cancel = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value); }, [value]);
  const common = {
    value: draft,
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

/** "a, b、c，d" → ["a","b","c","d"] (ASCII and full-width commas). */
export const splitList = (s: string): Val[] => s.split(/[,、，]/).map((x) => x.trim()).filter(Boolean);
const showVal = (v: Val) => (v === true ? "ON" : v === false ? "OFF" : String(v));
const joinList = (vs?: Val[]) => (vs ?? []).map(showVal).join(", ");
const optVal = (s: string): Val | undefined => (s.trim() === "" ? undefined : s.trim());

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
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, textarea, select")) return;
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

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><label>{label}</label><div>{children}</div></div>;
}

function NodeFields({ n }: { n: WNode }) {
  const t = useT();
  const edit = useDoc((s) => s.edit);
  const patch = (f: Partial<WNode>) => edit((w) => patchNode(w, n.id, f));
  const outs = n.out ?? [];
  const sigOuts = outs.filter((p) => p.type !== "bool");
  const setPort = (id: string, f: Partial<Port>) =>
    patch({ out: outs.map((p) => (p.id === id ? Object.fromEntries(Object.entries({ ...p, ...f }).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as unknown as Port : p)) });
  const rules = n.rules ?? [];
  const setRule = (i: number, f: Partial<Rule>) => patch({ rules: rules.map((r, j) => (j === i ? { ...r, ...f } : r)) });

  return (
    <>
      <Row label={t("detail.title")}>
        <Field key={`${n.id}:title`} value={n.title ?? ""} placeholder={t(`kind.${n.kind}`)} onCommit={(v) => patch({ title: v || undefined })} />
      </Row>

      {n.kind === "task" && (
        <>
          <Row label={t("detail.do")}>
            <Field key={`${n.id}:do`} multiline value={n.do ?? ""} placeholder={t("detail.doHint")} onCommit={(v) => patch({ do: v || undefined })} />
          </Row>
          <Row label={t("detail.mode")}>
            <Segmented value={n.mode ?? "all"} onChange={(mode) => patch({ mode })}
              options={[{ v: "all", label: t("mode.all") }, { v: "match", label: t("mode.match") }]} />
            <div className="hint" style={{ marginTop: 4 }}>{t(n.mode === "match" ? "mode.matchHint" : "mode.allHint")}</div>
          </Row>
          <Row label={t("detail.outputs")}>
            <div className="ports">
              {sigOuts.map((p) => (
                <div className="port-row" key={p.id}>
                  <span className="badge">{p.id}</span>
                  {n.mode === "match" && (
                    <Field key={`${n.id}:${p.id}:when`} value={joinList(p.when)} placeholder={t("detail.when")}
                      onCommit={(v) => setPort(p.id, { when: splitList(v) })} />
                  )}
                  <Field key={`${n.id}:${p.id}:value`} value={p.value === undefined ? "" : showVal(p.value)} placeholder={t("detail.sendHint")}
                    onCommit={(v) => setPort(p.id, { value: optVal(v) })} />
                  <button className="icon-btn" title={t("port.remove")} onClick={() => edit((w) => removeItems(w, [`${n.id}.${p.id}`]))}>✕</button>
                </div>
              ))}
              <button className="btn" onClick={() => edit((w) => addPort(w, n.id, "out"))}>＋ {t("port.addOut")}</button>
            </div>
          </Row>
        </>
      )}

      {n.kind === "decision" && (
        <Row label={t("detail.rules")}>
          <div className="ports">
            <div className="hint">{t("detail.rulesHint")}</div>
            <div className="port-row rule-head"><span>{t("detail.inValue")}</span><span>{t("detail.toPort")}</span><span>{t("detail.outValue")}</span><span /></div>
            {rules.map((r, i) => (
              <div className="port-row" key={i}>
                <Field key={`${n.id}:r${i}:when`} value={joinList(r.when)} placeholder={t("detail.inValue")}
                  onCommit={(v) => setRule(i, { when: splitList(v) })} />
                <select className="input" style={{ width: 90 }} value={r.out} onChange={(e) => setRule(i, { out: e.target.value })}>
                  {sigOuts.filter((p) => p.id !== "else").map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
                </select>
                <Field key={`${n.id}:r${i}:send`} value={r.send === undefined ? "" : showVal(r.send)} placeholder={t("detail.outValueHint")}
                  onCommit={(v) => setRule(i, { send: optVal(v) })} />
                <button className="icon-btn" onClick={() => patch({ rules: rules.filter((_, j) => j !== i) })}>✕</button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 6 }}>
              <button className="btn" disabled={!sigOuts.some((p) => p.id !== "else")}
                onClick={() => patch({ rules: [...rules, { when: [], out: sigOuts.find((p) => p.id !== "else")!.id }] })}>＋ {t("detail.addRule")}</button>
              <button className="btn" onClick={() => edit((w) => addPort(w, n.id, "out"))}>＋ {t("port.addOut")}</button>
            </div>
          </div>
        </Row>
      )}

      {n.kind === "ai" && <AiFields n={n} />}
      {n.kind === "llm" && <LlmFields n={n} />}
      {n.kind === "image" && <ImageFields n={n} />}

      {n.kind === "emit" && (
        <Row label={t("detail.emitValue")}>
          <Field key={`${n.id}:value`} value={n.value === undefined ? "" : showVal(n.value)} placeholder="ON"
            onCommit={(v) => patch({ value: optVal(v) })} />
          <div className="hint" style={{ marginTop: 4 }}>{t("detail.emitHint")}</div>
        </Row>
      )}

      {n.kind === "run" && (
        <Row label={t("detail.signal")}>
          <Segmented value={outs[0]?.type === "bool" ? "bool" : "sig"} options={[{ v: "sig", label: t("edgeType.sig") }, { v: "bool", label: "ON/OFF" }]}
            onChange={(ty) => edit((w: Workflow) => {
              // Changing the output type drops edges that no longer fit.
              const cleared = removeItems(w, w.edges.filter((e) => e.from[0] === n.id).map((e) => e.id));
              return patchNode(cleared, n.id, { out: [{ id: "o1", type: ty }] });
            })} />
          {outs[0]?.type !== "bool" && (
            <div style={{ marginTop: 6 }}>
              <Field key={`${n.id}:value`} value={n.value === undefined ? "" : showVal(n.value)} placeholder={t("detail.runValue")}
                onCommit={(v) => patch({ value: optVal(v) })} />
            </div>
          )}
        </Row>
      )}

      {n.kind === "run" && outs[0]?.type !== "bool" && (
        <Row label={t("run.files")}>
          <div className="ports">
            {(n.files ?? []).map((p) => (
              <div className="port-row" key={p}>
                <span className="file-path" title={p}>{p.split(/[\/]/).pop()}</span>
                <button className="icon-btn" title={t("port.remove")} onClick={() => patch({ files: (n.files ?? []).filter((x) => x !== p) })}>✕</button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 6 }}>
              <button className="btn" onClick={async () => {
                const add = await pickFilePaths();
                if (add.length) patch({ files: [...new Set([...(n.files ?? []), ...add])] });
              }}>＋ {t("run.addFile")}</button>
              <button className="btn" onClick={() => useRunChat.getState().open(n.id)}>{t("chat.openInChat")}</button>
            </div>
            <div className="hint">{t("run.filesHint")}</div>
          </div>
        </Row>
      )}
    </>
  );
}

function FrameFields({ id }: { id: string }) {
  const t = useT();
  const f = useDoc((s) => s.wf.frames?.find((x) => x.id === id));
  const edit = useDoc((s) => s.edit);
  if (!f) return null;
  const color = f.color ?? SIG;
  return (
    <>
      <Row label={t("frame.name")}>
        <Field key={`${id}:name`} value={f.name} placeholder="Frontend" onCommit={(v) => edit((w) => patchFrame(w, id, { name: v.trim() || "Frame" }))} />
      </Row>
      <Row label={t("frame.note")}>
        <Field key={`${id}:note`} multiline value={f.note ?? ""} placeholder={t("frame.noteHint")} onCommit={(v) => edit((w) => patchFrame(w, id, { note: v || undefined }))} />
      </Row>
      <Row label={t("detail.color")}>
        <div className="swatches">
          {SWATCHES.map((c) => (
            <button key={c} className={`sw${c === color ? " on" : ""}`} style={{ background: c }} onClick={() => edit((w) => patchFrame(w, id, { color: c }))} />
          ))}
        </div>
      </Row>
      <Row label={t("frame.members")}>
        <div className="hint">{f.nodes.length ? f.nodes.join(", ") : t("frame.empty")}</div>
      </Row>
    </>
  );
}

function EdgeFields({ id }: { id: string }) {
  const t = useT();
  const e = useDoc((s) => s.wf.edges.find((x) => x.id === id));
  const edit = useDoc((s) => s.edit);
  if (!e) return null;
  const color = e.color ?? (e.type === "bool" ? BOOL : SIG);
  return (
    <Row label={t("detail.color")}>
      <div className="swatches">
        {SWATCHES.map((c) => (
          <button key={c} className={`sw${c === color ? " on" : ""}`} style={{ background: c }} onClick={() => edit((w) => patchEdge(w, id, { color: c }))} />
        ))}
        <input type="color" value={color} onChange={(x) => edit((w) => patchEdge(w, id, { color: x.target.value }))} />
        <button className="btn" onClick={() => edit((w) => patchEdge(w, id, { color: undefined }))}>{t("edge.colorReset")}</button>
      </div>
      <div className="hint" style={{ marginTop: 6 }}>{t("edge.bendHint")}</div>
    </Row>
  );
}

export function Detail() {
  const drag = useDraggable();
  const t = useT();
  const open = useStore((s) => s.detail);
  const setDetail = useStore((s) => s.setDetail);
  const n = useDoc((s) => (open ? s.wf.nodes.find((x) => x.id === open) : undefined));
  const frame = useDoc((s) => (open ? s.wf.frames?.find((x) => x.id === open) : undefined));
  const edgeId = useDoc((s) => (open && !n && !frame && s.wf.edges.some((e) => e.id === open) ? open : undefined));
  if (!n && !frame && !edgeId) return null;

  return (
    <div ref={drag.ref} className={`sheet${drag.pos ? " moved" : ""}`}
      style={drag.pos ? { left: drag.pos.x, top: drag.pos.y } : undefined}
      onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}>
      <header className="drag" onPointerDown={drag.onPointerDown} onDoubleClick={drag.reset} title={t("detail.dragHint")}>
        <span className="badge">{n ? n.id : frame ? frame.id : edgeId}</span>
        <span className="badge">{n ? t(`kind.${n.kind}`) : frame ? t("kind.frame") : t("detail.edge")}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => setDetail(null)} aria-label={t("detail.close")}>✕</button>
      </header>
      {n ? <NodeFields n={n} /> : frame ? <FrameFields id={frame.id} /> : <EdgeFields id={edgeId!} />}
    </div>
  );
}
