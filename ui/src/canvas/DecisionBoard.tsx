// Wiring board inside Decision and Task nodes: values on the left, outputs on the right, connected by wires you drag.
// Decision: a wire is a rule "when the input is this value → send to that output".
// Task (Match mode): a wire puts the result value in that output's `when`. In ALL mode every output is wired.
import { useEffect, useRef, useState } from "react";
import {
  addCase, caseList, patchNode, removeCase, renameCase, taskAddCase, taskCaseList, taskRemoveCase, taskRenameCase,
  taskUnwire, taskWire, unwire, useDoc, wire,
} from "../model/doc";
import type { Workflow } from "../model/types";
import type { Port, Val, WNode } from "../model/types";
import { useStore } from "../store";

export const D_ROW = 24;
export const D_WIDTH = 290;
const LX = 102; // left pins (input values)
const RX = 190; // right pins (outputs)

const show = (v: Val | undefined) => (v === undefined ? "" : v === true ? "ON" : v === false ? "OFF" : String(v));
const parseVal = (s: string): Val => s.trim();

type W = (w: Workflow) => Workflow;
interface Ops {
  cases: Val[];
  wires: { v: Val; out: string }[];
  all: boolean; // task in ALL mode: one fixed "every output" item, nothing to edit
  add: (v: Val) => W; rename: (a: Val, b: Val) => W; remove: (v: Val) => W;
  wire: (v: Val, out: string) => W; unwire: (v: Val, out: string) => W;
}

export function boardOps(n: WNode, outs: Port[]): Ops {
  const id = n.id;
  if (n.kind === "decision") {
    return {
      cases: caseList(n), all: false,
      wires: (n.rules ?? []).flatMap((r) => r.when.map((v) => ({ v, out: r.out }))),
      add: (v) => (w) => addCase(w, id, v), rename: (a, b) => (w) => renameCase(w, id, a, b), remove: (v) => (w) => removeCase(w, id, v),
      wire: (v, o) => (w) => wire(w, id, v, o), unwire: (v, o) => (w) => unwire(w, id, v, o),
    };
  }
  const all = n.mode !== "match";
  return {
    cases: all ? ["*"] : taskCaseList(n), all,
    wires: all ? outs.map((p) => ({ v: "*", out: p.id })) : outs.flatMap((p) => (p.when ?? []).map((v) => ({ v, out: p.id }))),
    add: (v) => (w) => taskAddCase(w, id, v), rename: (a, b) => (w) => taskRenameCase(w, id, a, b), remove: (v) => (w) => taskRemoveCase(w, id, v),
    wire: (v, o) => (w) => taskWire(w, id, v, o), unwire: (v, o) => (w) => taskUnwire(w, id, v, o),
  };
}

/** Rows the board needs (values / outputs, plus the add row unless it is fixed). */
export const boardRows = (n: WNode, outs: Port[]) => {
  const o = boardOps(n, outs);
  return Math.max(o.cases.length, outs.length, 1) + (o.all ? 0 : 1);
};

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

export function WiringBoard({ n, outs, t }: { n: WNode; outs: Port[]; t: (k: string) => string }) {
  const edit = useDoc((s) => s.edit);
  const openMenu = useStore((s) => s.openMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: "case" | "out"; i: number; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<{ side: "case" | "out"; i: number } | null>(null);
  const o = boardOps(n, outs);
  const cases = o.cases;
  const rows = boardRows(n, outs);
  const y = (i: number) => i * D_ROW + D_ROW / 2;
  const wires = o.wires.map((w) => ({
    ...w, ci: cases.findIndex((c) => show(c).toLowerCase() === show(w.v).toLowerCase()), oi: outs.findIndex((p) => p.id === w.out),
  })).filter((w) => w.ci >= 0 && w.oi >= 0);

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
      const oo = hit?.closest<HTMLElement>("[data-out]")?.dataset.out;
      if (from === "case" && oo !== undefined && outs[Number(oo)]) edit(o.wire(cases[i], outs[Number(oo)].id));
      if (from === "out" && c !== undefined && cases[Number(c)] !== undefined) edit(o.wire(cases[Number(c)], outs[i].id));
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
            <g key={`${w.ci}-${w.oi}`} className="wire nodrag nopan" onClick={(e) => { e.stopPropagation(); if (!o.all) edit(o.unwire(w.v, w.out)); }}>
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

      {o.all && (
        <div className="bcase all" style={{ top: 0 }}><span className="blabel"><i>{t("board.all")}</i></span><span className="bpin left fixed" /></div>
      )}
      {!o.all && cases.map((c, i) => (
        <div key={`c${i}`} className="bcase" style={{ top: i * D_ROW }} data-case={i}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("board.removeValue"), onClick: () => edit(o.remove(c)) }] }); }}>
          {editing?.side === "case" && editing.i === i ? (
            <Inline value={show(c)} onDone={(v) => {
              setEditing(null);
              if (v === null) return;
              edit(v.trim() ? o.rename(c, parseVal(v)) : o.remove(c));
            }} />
          ) : (
            <span className="blabel nodrag" title={t("board.editHint")} onDoubleClick={(e) => { e.stopPropagation(); setEditing({ side: "case", i }); }}>{show(c)}</span>
          )}
          <span className="bpin left nodrag nopan" onPointerDown={(e) => startDrag(e, "case", i)} />
        </div>
      ))}

      {outs.map((p, i) => (
        <div key={p.id} className={`bout${p.id === "else" ? " else" : ""}`} style={{ top: i * D_ROW }} data-out={i}>
          <span className={`bpin right nodrag nopan${o.all ? " fixed" : ""}`} onPointerDown={(e) => { if (!o.all) startDrag(e, "out", i); }} />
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

      {!o.all && (
        <div className="badd" style={{ top: (rows - 1) * D_ROW }}>
        <button className="nodrag" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()} onClick={(e) => {
          e.stopPropagation();
          const v = `${t("board.newValue")}${cases.length + 1}`;
          edit(o.add(v));
          setEditing({ side: "case", i: cases.length });
        }}>＋ {t("board.value")}</button>
        </div>
      )}
    </div>
  );
}
