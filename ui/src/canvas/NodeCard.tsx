import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { addPort, removeItems, useDoc } from "../model/doc";
import { KINDS, isLogic } from "../model/kinds";
import type { EType, Port, PType, Val, WNode } from "../model/types";
import { useSim } from "../sim/useSim";
import { useStore, useT } from "../store";

export const GLYPH: Record<string, string> = {
  task: "▭", decision: "◇", and: "∧", or: "∨", not: "¬", xor: "⊕", nor: "⊽", nand: "⊼", xnor: "⊙",
  pulse: "⌁", memory: "◫", run: "▶", stop: "■",
};

export type CardData = { n: WNode; join?: EType; touched: boolean };
export type CardNode = Node<CardData, "noth">;

const HEAD = 34;
const ROW = 22;
const show = (v: Val) => (v === true ? "ON" : v === false ? "OFF" : String(v));

function portType(p: Port, join?: EType): PType {
  return p.type === "any" && join ? join : p.type;
}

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
  return p.name ?? (p.type === "bool" ? "ON/OFF" : t("port.in"));
}

export const NodeCard = memo(function NodeCard({ id, data, selected }: NodeProps<CardNode>) {
  const t = useT();
  const { n, join } = data;
  const sim = useSim((s) => s.state.nodes[id]);
  const status = sim?.status ?? "idle";
  const lit = n.kind === "memory" ? sim?.mem : isLogic(n.kind) && join !== "sig" ? sim?.on : undefined;
  const ins = n.in ?? [];
  const outs = n.out ?? [];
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
      className={`port t-${portType(p, join)}`}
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
      {Array.from({ length: rows }, (_, i) => (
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
