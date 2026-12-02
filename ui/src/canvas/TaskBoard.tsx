// Inside a Task node: inputs flow into the work box, the work box flows to the outputs.
// enable gates the work (dashed, from the top-left) and done fires when it finishes (dashed, to the top-right).
import type { Port, Val, WNode } from "../model/types";
import { D_ROW } from "./DecisionBoard";

const LX = 102; // input pins
const RX = 190; // output pins
const BX0 = 116, BX1 = 176; // work box
const show = (v: Val) => (v === true ? "ON" : v === false ? "OFF" : String(v));

export const taskRows = (ins: number, outs: number) => Math.max(ins, outs, 1);

export function TaskBoard({ n, ins, outs, ctrlRow, running, t }: {
  n: WNode; ins: Port[]; outs: Port[]; ctrlRow: number; running: boolean; t: (k: string) => string;
}) {
  const rows = taskRows(ins.length, outs.length);
  const h = rows * D_ROW;
  const y = (i: number) => i * D_ROW + D_ROW / 2;
  const mid = h / 2;
  const match = n.mode === "match";
  const hasEn = n.in?.some((p) => p.id === "en");
  const hasDone = n.out?.some((p) => p.id === "done");
  const outLabel = (p: Port) => {
    if (match && p.when?.length) return `${p.when.map(show).join(" / ")}${p.value !== undefined ? ` → ${show(p.value)}` : ""}`;
    if (p.value !== undefined) return `→ ${show(p.value)}`;
    return p.name ?? t("port.out");
  };
  return (
    <div className="tboard" style={{ height: h }}>
      <svg className="board-wires" width={290} height={h} style={{ top: 0 }}>
        {/* enable → work box, work box → done (control row sits one row above the board) */}
        {hasEn && <path className="ctl" d={`M ${LX - 40} ${-ctrlRow / 2} C ${BX0} ${-ctrlRow / 2}, ${(BX0 + BX1) / 2} ${-4}, ${(BX0 + BX1) / 2} ${mid - 12}`} />}
        {hasDone && <path className="ctl" d={`M ${BX1} ${mid - 6} C ${RX - 10} ${mid - 6}, ${RX - 30} ${-ctrlRow / 2}, ${RX + 50} ${-ctrlRow / 2}`} />}
        {ins.map((p, i) => <path key={p.id} className="flow" d={`M ${LX} ${y(i)} C ${LX + 14} ${y(i)}, ${BX0 - 12} ${mid}, ${BX0} ${mid}`} />)}
        {outs.map((p, i) => (
          <path key={p.id} className={`flow${match ? " cond" : ""}`} d={`M ${BX1} ${mid} C ${BX1 + 12} ${mid}, ${RX - 14} ${y(i)}, ${RX} ${y(i)}`} markerEnd="url(#noth-task-arrow)" />
        ))}
        <defs>
          <marker id="noth-task-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" />
          </marker>
        </defs>
      </svg>
      <div className={`tbox${running ? " on" : ""}`} style={{ left: BX0, width: BX1 - BX0, top: Math.max(0, mid - 14), height: 28 }}>
        {t(match ? "task.match" : "task.all")}
      </div>
      {ins.map((p, i) => (
        <div key={p.id} className="tin" style={{ top: i * D_ROW }}>
          <span className="tlabel">{p.name ?? t("port.in")}</span>
          <span className="tpin" />
        </div>
      ))}
      {outs.map((p, i) => (
        <div key={p.id} className="tout" style={{ top: i * D_ROW }}>
          <span className="tpin" />
          <span className="tlabel" title={outLabel(p)}>{outLabel(p)}</span>
        </div>
      ))}
    </div>
  );
}
