// Inside a Decision node: input values on the left, outputs on the right, connected by wires you drag.
// Each wire is a rule "when the input is this value → send to that output".
import { useEffect, useRef, useState } from "react";
import { addCase, caseList, patchNode, removeCase, renameCase, unwire, useDoc, wire } from "../model/doc";
import type { Port, Val, WNode } from "../model/types";
import { useStore } from "../store";

export const D_ROW = 24;
export const D_WIDTH = 290;
const LX = 102; // left pins (input values)
const RX = 190; // right pins (outputs)

const show = (v: Val | undefined) => (v === undefined ? "" : v === true ? "ON" : v === false ? "OFF" : String(v));
const parseVal = (s: string): Val => s.trim();

/** Rows the board needs (values / outputs, plus the add row). */
export const boardRows = (n: WNode, outs: number) => Math.max(caseList(n).length, outs) + 1;

function Inline({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const el = useRef<HTMLInputElement>(null);
  // Focus after the node has handled the click (it would otherwise take focus back), and select the text.
  useEffect(() => {
    const h = setTimeout(() => { el.current?.focus(); el.current?.select(); }, 30);
    return () => clearTimeout(h);
  }, []);
  const done = useRef(false);
  const finish = (x: string | null) => { if (!done.current) { done.current = true; onDone(x); } };
  return (
    <input ref={el} className="board-edit nodrag" value={v} onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v)} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") finish(v);
        if (e.key === "Escape") finish(null);
      }} />
  );
}

export function DecisionBoard({ n, outs, t }: { n: WNode; outs: Port[]; t: (k: string) => string }) {
  const edit = useDoc((s) => s.edit);
  const openMenu = useStore((s) => s.openMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: "case" | "out"; i: number; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<{ side: "case" | "out"; i: number } | null>(null);
  const cases = caseList(n);
  const rows = boardRows(n, outs.length);
  const y = (i: number) => i * D_ROW + D_ROW / 2;
  const wires = (n.rules ?? []).flatMap((r) =>
    r.when.map((v) => ({ v, out: r.out, ci: cases.findIndex((c) => show(c).toLowerCase() === show(v).toLowerCase()), oi: outs.findIndex((p) => p.id === r.out) })),
  ).filter((w) => w.ci >= 0 && w.oi >= 0);

  /** Client point → board-local point (the canvas may be zoomed). */
  const local = (cx: number, cy: number) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const k = r.width / el.offsetWidth || 1;
    return { x: (cx - r.left) / k, y: (cy - r.top) / k };
  };

  const startDrag = (e: React.PointerEvent, from: "case" | "out", i: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = local(e.clientX, e.clientY);
    setDrag({ from, i, x: p.x, y: p.y });
    const move = (m: PointerEvent) => { const q = local(m.clientX, m.clientY); setDrag({ from, i, x: q.x, y: q.y }); };
    const up = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      setDrag(null);
      const hit = document.elementFromPoint(u.clientX, u.clientY) as HTMLElement | null;
      const c = hit?.closest<HTMLElement>("[data-case]")?.dataset.case;
      const o = hit?.closest<HTMLElement>("[data-out]")?.dataset.out;
      if (from === "case" && o !== undefined && outs[Number(o)]) edit((w) => wire(w, n.id, cases[i], outs[Number(o)].id));
      if (from === "out" && c !== undefined && cases[Number(c)] !== undefined) edit((w) => wire(w, n.id, cases[Number(c)], outs[i].id));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const setOutValue = (p: Port, v: string) =>
    edit((w) => patchNode(w, n.id, { out: (n.out ?? []).map((x) => (x.id === p.id ? (v.trim() ? { ...x, value: parseVal(v) } : { id: x.id, type: x.type, ...(x.name ? { name: x.name } : {}) }) : x)) }));

  return (
    <div className="board" ref={ref} style={{ height: rows * D_ROW }}>
      <svg className="board-wires" width={D_WIDTH} height={rows * D_ROW}>
        {wires.map((w) => {
          const d = `M ${LX} ${y(w.ci)} C ${LX + 26} ${y(w.ci)}, ${RX - 26} ${y(w.oi)}, ${RX} ${y(w.oi)}`;
          return (
            <g key={`${w.ci}-${w.oi}`} className="wire nodrag nopan" onClick={(e) => { e.stopPropagation(); edit((x) => unwire(x, n.id, w.v, w.out)); }}>
              <path d={d} className="wire-hit" />
              <path d={d} className="wire-line" />
            </g>
          );
        })}
        {drag && (
          <path className="wire-line drafting"
            d={`M ${drag.from === "case" ? LX : RX} ${y(drag.i)} L ${drag.x} ${drag.y}`} />
        )}
      </svg>

      {cases.map((c, i) => (
        <div key={`c${i}`} className="bcase" style={{ top: i * D_ROW }} data-case={i}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("board.removeValue"), onClick: () => edit((w) => removeCase(w, n.id, c)) }] }); }}>
          {editing?.side === "case" && editing.i === i ? (
            <Inline value={show(c)} onDone={(v) => {
              setEditing(null);
              if (v === null) return;
              edit((w) => (v.trim() ? renameCase(w, n.id, c, parseVal(v)) : removeCase(w, n.id, c)));
            }} />
          ) : (
            <span className="blabel nodrag" title={t("board.editHint")} onDoubleClick={(e) => { e.stopPropagation(); setEditing({ side: "case", i }); }}>{show(c)}</span>
          )}
          <span className="bpin left nodrag nopan" onPointerDown={(e) => startDrag(e, "case", i)} />
        </div>
      ))}

      {outs.map((p, i) => (
        <div key={p.id} className={`bout${p.id === "else" ? " else" : ""}`} style={{ top: i * D_ROW }} data-out={i}>
          <span className="bpin right nodrag nopan" onPointerDown={(e) => startDrag(e, "out", i)} />
          {editing?.side === "out" && editing.i === i ? (
            <Inline value={show(p.value)} onDone={(v) => { setEditing(null); if (v !== null) setOutValue(p, v); }} />
          ) : (
            <span className="blabel nodrag" title={t("board.outHint")} onDoubleClick={(e) => { e.stopPropagation(); setEditing({ side: "out", i }); }}>
              {p.id === "else" ? <i>{t("port.else")}</i> : null}
              {p.value !== undefined ? <b>{show(p.value)}</b> : p.id === "else" ? null : <span className="muted">{t("dec.pass")}</span>}
            </span>
          )}
        </div>
      ))}

      <div className="badd" style={{ top: (rows - 1) * D_ROW }}>
        <button className="nodrag" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()} onClick={(e) => {
          e.stopPropagation();
          const v = `${t("board.newValue")}${cases.length + 1}`;
          edit((w) => addCase(w, n.id, v));
          setEditing({ side: "case", i: cases.length });
        }}>＋ {t("board.value")}</button>
      </div>
    </div>
  );
}
