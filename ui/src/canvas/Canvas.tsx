import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, Controls, MiniMap, MarkerType, applyNodeChanges, useReactFlow,
  type Edge, type NodeChange, type Connection,
} from "@xyflow/react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api } from "../api";
import { useStore, useT } from "../store";
import { Menu, type MenuItem } from "../ui/Menu";
import { NodeCard, type CardNode } from "./NodeCard";
import { Palette } from "./Palette";
import { layout, layoutKey, nodeSize } from "./layout";
import type { GEdge, GraphView, Status } from "../types";

const nodeTypes = { noth: NodeCard };
const STATUS_COLOR: Partial<Record<Status, string>> = { done: "#b5e655", run: "#9b6bff", err: "#ff4d5e", ask: "#ff9f2e" };

function toEdges(v: GraphView): Edge[] {
  const byId = new Map(v.graph.nodes.map((n) => [n.id, n]));
  return v.graph.edges.map((e: GEdge) => {
    const src = byId.get(e.from);
    const flowColor = (src && STATUS_COLOR[src.s]) || "#4a4458";
    const color = e.k === "start" ? "#9b6bff" : e.k === "stop" ? "#ff4d5e" : flowColor;
    return {
      id: e.id,
      source: e.from,
      target: e.to,
      type: "smoothstep",
      label: e.label,
      animated: e.k === "flow" && src?.s === "run",
      style: {
        stroke: color,
        strokeWidth: 1.6,
        strokeDasharray: e.k === "flow" ? undefined : "6 4",
        opacity: e.on ? (src?.s === "off" ? 0.35 : 0.9) : 0.18,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
      data: { k: e.k, on: e.on },
    };
  });
}

export function Canvas() {
  const t = useT();
  const live = useStore((s) => s.view);
  const past = useStore((s) => s.past);
  const pid = useStore((s) => s.pid);
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const focus = useStore((s) => s.focus);
  const run = useStore((s) => s.run);
  const toast = useStore((s) => s.toast);
  const anim = useStore((s) => s.settings.anim);
  const view = past?.view ?? live;
  const readOnly = !!past;
  const [nodes, setNodes] = useState<CardNode[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const { setCenter, getZoom, fitView } = useReactFlow();
  const firstFit = useRef<string | null>(null);
  // Positions are only recomputed when the structure changes (not on status updates).
  const laid = useRef<{ key: string; pos: Map<string, { x: number; y: number }> }>({ key: "", pos: new Map() });

  // Layout whenever the graph changes; keep the previous nodes until the new layout is ready.
  useEffect(() => {
    if (!view) { setNodes([]); return; }
    let alive = true;
    const g = view.graph;
    const ready = new Set(view.ready);
    const added = new Set(view.diff?.added ?? []);
    const changed = new Set(view.diff?.changed ?? []);
    const titles = new Map(g.nodes.map((n) => [n.id, n.title]));
    const key = layoutKey(g);
    const positions = key === laid.current.key
      ? Promise.resolve(laid.current.pos)
      : layout(g).then((pos) => { laid.current = { key, pos }; return pos; });
    positions.then((pos) => {
      if (!alive) return;
      setNodes(g.nodes.map((n) => ({
        id: n.id,
        type: "noth",
        position: pos.get(n.id) ?? { x: 0, y: 0 },
        selected: n.id === selected,
        draggable: !readOnly,
        data: {
          n,
          ready: ready.has(n.id),
          readOnly,
          diff: added.has(n.id) ? "added" : changed.has(n.id) ? "changed" : undefined,
          outputs: g.edges
            .filter((e) => e.from === n.id && e.k === "flow" && e.on)
            .map((e) => ({ to: e.to, label: e.label || titles.get(e.to) || e.to })),
        },
      })));
      const key = `${pid}:${past?.seq ?? "live"}`;
      if (firstFit.current !== key) {
        firstFit.current = key;
        setTimeout(() => fitView({ padding: 0.2, maxZoom: 1.1, duration: 200 }), 30);
      }
    }).catch((err) => toast(`layout: ${err}`, true));
    return () => { alive = false; };
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setNodes((ns) => ns.map((n) => (n.selected === (n.id === selected) ? n : { ...n, selected: n.id === selected })));
  }, [selected]);

  // Follow AI: center on the node that just started.
  useEffect(() => {
    if (!focus) return;
    const n = nodes.find((x) => x.id === focus.id);
    if (!n) return;
    const { w, h } = nodeSize(n.data.n);
    setCenter(n.position.x + w / 2, n.position.y + h / 2, { zoom: Math.max(getZoom(), 0.8), duration: 300 });
  }, [focus, nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Native file drop onto a node → attach absolute paths.
  useEffect(() => {
    if (readOnly) return;
    const un = getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type !== "drop" || !pid) return;
      const dpr = window.devicePixelRatio || 1;
      const el = document.elementFromPoint(ev.payload.position.x / dpr, ev.payload.position.y / dpr);
      const id = el?.closest(".react-flow__node")?.getAttribute("data-id");
      const n = id && useStore.getState().view?.graph.nodes.find((x) => x.id === id);
      if (!n) return;
      const files = [...(n.files ?? []), ...ev.payload.paths.filter((p) => !(n.files ?? []).includes(p))];
      run(api.set(pid, n.id, { files }));
      select(n.id);
    });
    return () => { un.then((f) => f()); };
  }, [pid, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const edges = useMemo(() => (view ? toEdges(view) : []), [view]);

  const onNodesChange = useCallback((ch: NodeChange<CardNode>[]) => {
    setNodes((ns) => applyNodeChanges(ch.filter((c) => c.type !== "remove" && c.type !== "select"), ns));
  }, []);

  const onConnect = useCallback((c: Connection) => {
    if (pid && c.source && c.target) run(api.put(pid, { edges: [{ from: c.source, to: c.target }] }));
  }, [pid, run]);

  const setStatus = (id: string, s: Status) => pid && run(api.set(pid, id, { s }));

  return (
    <div className={`canvas${anim ? " anim" : ""}`}
      onKeyDown={(e) => { if ((e.key === "Delete" || e.key === "Backspace") && (e.target as HTMLElement).tagName !== "INPUT" && (e.target as HTMLElement).tagName !== "TEXTAREA") toast(t("node.noDelete")); }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        onNodeClick={(_, n) => select(n.id)}
        onPaneClick={() => { select(null); setMenu(null); }}
        onNodeDragStop={(_, n) => pid && !readOnly && run(api.set(pid, n.id, { pos: [Math.round(n.position.x), Math.round(n.position.y)] }))}
        onNodeContextMenu={(e, n) => {
          e.preventDefault();
          if (readOnly) return;
          const gn = n.data.n;
          const items: MenuItem[] = gn.k === "task" ? [
            gn.s === "run"
              ? { label: t("node.stop"), onClick: () => pid && run(api.stop(pid, [gn.id])) }
              : { label: t("node.start"), onClick: () => pid && run(api.start(pid, [gn.id])) },
            { label: t("node.markDone"), onClick: () => setStatus(gn.id, "done") },
            { label: t("node.markErr"), onClick: () => setStatus(gn.id, "err") },
            "sep",
          ] : [];
          items.push(gn.s === "off"
            ? { label: t("node.enable"), onClick: () => setStatus(gn.id, "todo") }
            : { label: t("node.disable"), onClick: () => setStatus(gn.id, "off") });
          setMenu({ x: e.clientX, y: e.clientY, items });
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          if (readOnly || !pid) return;
          const on = (edge.data as { on: boolean }).on;
          const put = (x: object) => run(api.put(pid, { edges: [{ id: edge.id, ...x }] }));
          setMenu({ x: e.clientX, y: e.clientY, items: [
            { label: `${(edge.data as { k: string }).k === "flow" ? "✓ " : ""}${t("edge.flow")}`, onClick: () => put({ k: "flow" }) },
            { label: `${(edge.data as { k: string }).k === "start" ? "✓ " : ""}${t("edge.start")}`, onClick: () => put({ k: "start" }) },
            { label: `${(edge.data as { k: string }).k === "stop" ? "✓ " : ""}${t("edge.stop")}`, onClick: () => put({ k: "stop" }) },
            "sep",
            { label: t("edge.label"), onClick: () => {
              const l = window.prompt(t("edge.label"), String(edge.label ?? ""));
              if (l !== null) put({ label: l });
            } },
            { label: on ? t("edge.disable") : t("edge.enable"), onClick: () => put({ on: !on }) },
          ] });
        }}
        nodesConnectable={!readOnly}
        deleteKeyCode={null}
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        colorMode="dark"
      >
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap pannable zoomable position="top-right" nodeColor={(n) => {
          const s = (n.data as { n: { s: Status } }).n.s;
          return s === "todo" ? "#ffffff" : STATUS_COLOR[s] ?? "#5a5a62";
        }} maskColor="rgba(0,0,0,0.6)" style={{ width: 150, height: 100 }} />
      </ReactFlow>
      {!readOnly && <Palette />}
      {view && view.graph.nodes.length === 0 && (
        <div className="empty"><div><b>{t("app.empty.title")}</b>{t("app.empty.body")}</div></div>
      )}
      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
