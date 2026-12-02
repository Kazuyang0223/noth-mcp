import { memo, useRef, useState } from "react";
import { useReactFlow, type Edge, type EdgeProps } from "@xyflow/react";
import { patchEdge, removeItems, useDoc } from "../model/doc";
import type { WEdge, XY } from "../model/types";
import { useSim } from "../sim/useSim";
import { useStore, useT } from "../store";
import { edgePath, insertIndex } from "./path";
import { bulkTargets } from "./selection";

export const SIG = "#9b6bff";
export const BOOL = "#4dd6ff";
export const SWATCHES = ["#9b6bff", "#4dd6ff", "#b5e655", "#ff9f2e", "#ff4d5e", "#ff6bd5", "#ffe14d", "#ffffff"];

export type FlowEdge = Edge<{ e: WEdge }, "noth">;

export function colorMenu(edgeId: string, t: (k: string) => string) {
  const edit = useDoc.getState().edit;
  return [
    ...SWATCHES.map((c) => ({ label: `● ${c}`, color: c, onClick: () => edit((w) => patchEdge(w, edgeId, { color: c })) })),
    { label: t("edge.colorReset"), onClick: () => edit((w) => patchEdge(w, edgeId, { color: undefined })) },
  ];
}

export const EdgeView = memo(function EdgeView({ id, sourceX, sourceY, targetX, targetY, data, selected }: EdgeProps<FlowEdge>) {
  const t = useT();
  const e = data!.e;
  const { screenToFlowPosition } = useReactFlow();
  const ref = useRef<SVGPathElement>(null);
  const [draft, setDraft] = useState<XY[] | null>(null);
  const via = draft ?? e.via ?? [];
  const src: XY = [sourceX, sourceY];
  const dst: XY = [targetX, targetY];
  const d = edgePath(src, dst, via);
  const color = e.color ?? (e.type === "bool" ? BOOL : SIG);
  const flights = useSim((s) => s.state.flights);
  const now = useSim((s) => s.state.t);
  const mine = flights.filter((f) => f.edge === id);

  const menu = (x: number, y: number) => {
    const edit = useDoc.getState().edit;
    const bulk = bulkTargets(useStore.getState().sel, id);
    useStore.getState().openMenu({ x, y, items: [
      ...(bulk ? [{ label: t("sel.delete", { n: bulk.length }), onClick: () => edit((w) => removeItems(w, bulk)) }] : []),
      { label: t("edge.delete"), onClick: () => edit((w) => removeItems(w, [id])) },
      ...(e.via?.length ? [{ label: t("edge.straighten"), onClick: () => edit((w) => patchEdge(w, id, { via: undefined })) }] : []),
      "sep",
      ...colorMenu(id, t),
    ] });
  };

  /** Right-drag: on the line adds a bend point; on a bend point moves it. Right-click without moving: menu. */
  const onDown = (ev: React.PointerEvent, at?: number) => {
    if (ev.button !== 2) return;
    ev.preventDefault();
    ev.stopPropagation();
    const start = [ev.clientX, ev.clientY];
    const pts: XY[] = [...(e.via ?? [])];
    let idx = at;
    let moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - start[0], m.clientY - start[1]) < 4) return;
      const p = screenToFlowPosition({ x: m.clientX, y: m.clientY });
      const xy: XY = [Math.round(p.x), Math.round(p.y)];
      if (!moved) {
        moved = true;
        if (idx === undefined) { idx = insertIndex([src, ...pts, dst], xy); pts.splice(idx, 0, xy); }
      }
      pts[idx!] = xy;
      setDraft([...pts]);
    };
    const up = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      setDraft(null);
      if (moved) useDoc.getState().edit((w) => patchEdge(w, id, { via: pts }));
      else menu(u.clientX, u.clientY);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  const len = ref.current?.getTotalLength() ?? 0;
  return (
    <g className={`nedge${selected ? " selected" : ""}`} onContextMenu={(x) => x.preventDefault()}>
      <path d={d} className="nedge-hit nopan" onPointerDown={(x) => onDown(x)} />
      <path ref={ref} d={d} className="nedge-line" stroke={color} strokeDasharray={e.type === "bool" ? "6 5" : undefined} />
      {len > 0 && mine.map((f) => {
        const k = Math.max(0, Math.min(1, (now - f.t0) / (f.t1 - f.t0)));
        const p = ref.current!.getPointAtLength(len * k);
        return <circle key={f.id} cx={p.x} cy={p.y} r={f.pulse ? 5 : 4.5} className="signal" fill={color} style={{ color }} />;
      })}
      {via.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r={5} className="via nopan" stroke={color}
          onPointerDown={(x) => onDown(x, i)}
          onDoubleClick={(x) => { x.stopPropagation(); useDoc.getState().edit((w) => patchEdge(w, id, { via: (e.via ?? []).filter((_, j) => j !== i) })); }} />
      ))}
    </g>
  );
});
