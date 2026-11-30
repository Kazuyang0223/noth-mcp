import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { useStore, useT } from "../store";
import { api } from "../api";
import type { GNode } from "../types";

export type CardData = {
  n: GNode;
  ready: boolean;
  diff?: "added" | "changed";
  readOnly: boolean;
  outputs: { to: string; label: string }[];
};
export type CardNode = Node<CardData, "noth">;

function Choices({ n, outputs }: { n: GNode; outputs: CardData["outputs"] }) {
  const pid = useStore((s) => s.pid);
  const run = useStore((s) => s.run);
  if (!pid) return null;
  return (
    <div className="choices">
      {outputs.map((o) => (
        <button key={o.to} className="nodrag" onClick={(e) => { e.stopPropagation(); run(api.pick(pid, n.id, [o.to])); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const NodeCard = memo(function NodeCard({ data, selected }: NodeProps<CardNode>) {
  const t = useT();
  const { n, ready, diff, readOnly, outputs } = data;
  const cls = [
    "node",
    `s-${n.s}`,
    n.k === "and" || n.k === "or" ? "gate" : n.k === "branch" ? "branch" : "",
    selected ? "selected" : "",
    diff ? `diff-${diff}` : "",
  ].join(" ");
  const handles = (
    <>
      <Handle type="target" position={Position.Top} isConnectable={!readOnly} />
      <Handle type="source" position={Position.Bottom} isConnectable={!readOnly} />
    </>
  );

  if (n.k === "and" || n.k === "or") {
    return (
      <div className={cls} title={`${n.id} · ${t(`status.${n.s}`)}`}>
        {handles}
        {n.title || t(`kind.${n.k}`)}
      </div>
    );
  }

  const badges = [
    ...(ready ? [<span key="next" className="badge next">{t("badge.next")}</span>] : []),
    ...(n.paused ? [<span key="p" className="badge">{t("badge.paused")}</span>] : []),
    ...(n.drift ?? []).map((d) => <span key={d} className="badge drift">{t(`drift.${d}`)}</span>),
    ...(n.files?.length ? [<span key="f" className="badge">📎 {n.files.length}</span>] : []),
    ...(n.tags ?? []).map((tag) => <span key={`t-${tag}`} className="badge">#{tag}</span>),
  ];

  return (
    <div className={cls}>
      {handles}
      <div className="head">
        <span className="dot" />
        {n.k === "branch" && <span className="kind">◇</span>}
        <span className="title">{n.title || "—"}</span>
        <span className="id">{n.id}</span>
      </div>
      {badges.length > 0 && <div className="meta">{badges}</div>}
      {n.s === "ask" && n.q && <div className="q">{n.q}</div>}
      {n.s === "err" && n.err && <div className="q" style={{ color: "var(--err)" }}>{n.err}</div>}
      {n.k === "branch" && n.s === "ask" && !readOnly && <Choices n={n} outputs={outputs} />}
      {typeof n.pct === "number" && n.s !== "done" && (
        <div className="bar"><i style={{ width: `${n.pct}%` }} /></div>
      )}
    </div>
  );
});
