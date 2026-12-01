import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { addPort, removeItems, useDoc } from "../model/doc";
import { KINDS, isLogic } from "../model/kinds";
import type { Port, Val, WNode } from "../model/types";
import { useSim } from "../sim/useSim";
import { useStore, useT } from "../store";

export const GLYPH: Record<string, string> = {
  task: "▭", decision: "◇", and: "∧", or: "∨", not: "¬", xor: "⊕", nor: "⊽", nand: "⊼", xnor: "⊙",
  gate: "⧖", emit: "◉", pulse: "⌁", memory: "◫", run: "▶", stop: "■",
};

export type CardData = { n: WNode; touched: boolean };
export type CardNode = Node<CardData, "noth">;

const HEAD = 34;
const ROW = 22;
const show = (v: Val) => (v === true ? "ON" : v === false ? "OFF" : String(v));

function outLabel(n: WNode, p: Port, t: (k: string) => string): string {
  if (p.id === "else") return t("port.else");
  if (p.id === "done") return t("port.done");
  if (n.kind === "decision") {
    const when = (n.rules ?? []).filter((r) => r.out === p.id).flatMap((r) => r.when).map(show);
    return when.length ? when.join(" / ") : p.name ?? t("port.out");
  }
  if (n.kind === "task" && n.mode === "match" && p.when?.length) return p.when.map(show).join(" / ");
  if (p.value !== undefined) return `→ ${show(p.value)}`;
  return p.name ?? (p.type === "bool" ? "ON/OFF" : t("port.out"));
}

function inLabel(p: Port, t: (k: string) => string): string {
  if (p.id === "en") return t("port.enable");
  if (p.id === "on") return t("port.open");
  return p.name ?? (p.type === "bool" ? "ON/OFF" : t("port.in"));
}

/**
 * Decision body: arrows fan out from the input to one row per output, each row reading
 * "input values → value sent". The "else" row comes first.
 */
function DecisionRoutes({ n, outs, t }: { n: WNode; outs: Port[]; t: (k: string) => string }) {
  const FAN = 30;
  const h = outs.length * ROW;
  return (
    <div className="routes" style={{ height: h }}>
      <svg className="fan" width={FAN} height={h}>
        {outs.map((p, i) => {
          const y = i * ROW + ROW / 2;
          return <path key={p.id} d={`M 0 ${ROW / 2} C ${FAN / 2} ${ROW / 2}, ${FAN / 2} ${y}, ${FAN - 4} ${y}`} className={p.id === "else" ? "else" : ""} markerEnd="url(#noth-arrow)" />;
        })}
        <defs>
          <marker id="noth-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" />
          </marker>
        </defs>
      </svg>
      {outs.map((p) => {
        const rules = (n.rules ?? []).filter((r) => r.out === p.id);
        const when = p.id === "else" ? t("port.else") : rules.flatMap((r) => r.when).map(show).join(" / ") || "—";
        const sends = p.id === "else" ? [] : [...new Set(rules.map((r) => (r.send === undefined ? t("dec.pass") : show(r.send))))];
        return (
          <div className="route" key={p.id} style={{ paddingLeft: FAN + 2 }}>
            <span className={`when${p.id === "else" ? " else" : ""}`}>{when}</span>
            <span className="arrow">→</span>
            <span className="send">{sends.length ? sends.join(" | ") : t("dec.pass")}</span>
          </div>
        );
      })}
    </div>
  );
}

export const NodeCard = memo(function NodeCard({ id, data, selected }: NodeProps<CardNode>) {
  const t = useT();
  const { n } = data;
  const sim = useSim((s) => s.state.nodes[id]);
  const status = sim?.status ?? "idle";
  const lit = n.kind === "memory" ? sim?.mem : isLogic(n.kind) ? sim?.on : undefined;
  const ins = n.in ?? [];
  // Decision: "else" is always listed first.
  const outs = n.kind === "decision" ? [...(n.out ?? [])].sort((a, b) => (a.id === "else" ? -1 : b.id === "else" ? 1 : 0)) : n.out ?? [];
  const rows = Math.max(ins.length, outs.length, 1);
  const def = KINDS[n.kind];
  const small = n.kind !== "task" && n.kind !== "decision";
  const edit = useDoc((s) => s.edit);
  const openMenu = useStore((s) => s.openMenu);

  const portMenu = (e: React.MouseEvent, p: Port) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("port.remove"), onClick: () => edit((w) => removeItems(w, [`${id}.${p.id}`])) }] });
  };

  const handle = (p: Port, side: "in" | "out", i: number) => (
    <Handle
      key={`${side}-${p.id}`}
      id={p.id}
      type={side === "in" ? "target" : "source"}
      position={side === "in" ? Position.Left : Position.Right}
      className={`port t-${p.type}`}
      style={{ top: HEAD + i * ROW + ROW / 2 }}
      onContextMenu={(e) => portMenu(e, p)}
    />
  );

  const cls = ["node", `k-${n.kind}`, `s-${status}`, small ? "small" : "", selected ? "selected" : "", lit ? "lit" : "", data.touched ? "touched" : ""].join(" ");
  const simAct = (e: React.MouseEvent) => {
    e.stopPropagation();
    const wf = useDoc.getState().wf;
    if (n.kind === "run") useSim.getState().fire(wf, id);
    else useSim.getState().reset(wf);
  };

  return (
    <div className={cls} style={{ minHeight: HEAD + rows * ROW + 8 }}>
      <div className="head">
        <span className="glyph">{GLYPH[n.kind]}</span>
        <span className="title">{n.title || t(`kind.${n.kind}`)}</span>
        <span className="id">{id}</span>
        {(n.kind === "run" || n.kind === "stop") && (
          <button className={`simbtn nodrag ${n.kind}`} onClick={simAct} title={t(n.kind === "run" ? "sim.run" : "sim.stop")}>
            {n.kind === "run" ? "▶" : "■"}
          </button>
        )}
      </div>
      {n.kind === "decision" ? <DecisionRoutes n={n} outs={outs} t={t} /> : Array.from({ length: rows }, (_, i) => (
        <div className="prow" key={i}>
          <span className="pin">{ins[i] ? inLabel(ins[i], t) : ""}</span>
          <span className="pout">{outs[i] ? outLabel(n, outs[i], t) : ""}</span>
        </div>
      ))}
      {ins.map((p, i) => handle(p, "in", i))}
      {outs.map((p, i) => handle(p, "out", i))}
      {n.kind === "task" && n.do && <div className="do">{n.do}</div>}
      {(def.addIn || def.addOut) && (
        <div className="adders nodrag">
          {def.addIn ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "in")); }} title={t("port.addIn")}>＋ {t("port.in")}</button> : <span />}
          {def.addOut ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "out")); }} title={t("port.addOut")}>{t("port.out")} ＋</button> : <span />}
        </div>
      )}
    </div>
  );
});
