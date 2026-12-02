import { useCallback, useEffect, useRef, useState } from "react";
import {
  ReactFlow, Controls, MiniMap, SelectionMode, applyEdgeChanges, applyNodeChanges, useReactFlow,
  type Connection, type EdgeChange, type NodeChange, type OnSelectionChangeParams,
} from "@xyflow/react";
import { connect, copyItems, moveFrame, pasteItems, patchNode, refitFrames, removeItems, useDoc, type Clip } from "../model/doc";
import { canConnect } from "../model/rules";
import type { Workflow } from "../model/types";
import { useStore, useT } from "../store";
import { Menu } from "../ui/Menu";
import { EdgeView, type FlowEdge } from "./EdgeView";
import { FrameView, type FrameNode } from "./FrameView";
import { NodeCard, type CardNode } from "./NodeCard";
import { estimateSize, setMeasured } from "./size";
import { Palette } from "./Palette";
import { bulkTargets } from "./selection";

const nodeTypes = { noth: NodeCard, frame: FrameView };
type AnyNode = CardNode | FrameNode;
const edgeTypes = { noth: EdgeView };

function toNodes(wf: Workflow, prev: AnyNode[], touched: Set<string>): AnyNode[] {
  const sel = new Set(prev.filter((n) => n.selected).map((n) => n.id));
  // Frames first and below everything; only their title bar drags them.
  const frames: FrameNode[] = (wf.frames ?? []).map((f) => ({
    id: f.id,
    type: "frame",
    position: { x: f.pos[0], y: f.pos[1] },
    width: f.size[0],
    height: f.size[1],
    style: { width: f.size[0], height: f.size[1] },
    zIndex: -1,
    dragHandle: ".frame-title",
    selected: sel.has(f.id),
    data: { f },
  }));
  return [...frames, ...wf.nodes.map((n): CardNode => ({
    id: n.id,
    type: "noth",
    position: { x: n.pos?.[0] ?? 0, y: n.pos?.[1] ?? 0 },
    selected: sel.has(n.id),
    data: { n, touched: touched.has(n.id) },
  }))];
}

function toEdges(wf: Workflow, prev: FlowEdge[]): FlowEdge[] {
  const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
  return wf.edges.map((e) => ({
    id: e.id,
    type: "noth",
    source: e.from[0],
    sourceHandle: e.from[1],
    target: e.to[0],
    targetHandle: e.to[1],
    selected: sel.has(e.id),
    data: { e },
  }));
}

/** Copied nodes (in-app clipboard). */
let clip: Clip | null = null;

const typing = (el: EventTarget | null) => {
  const tag = (el as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement | null)?.isContentEditable;
};

export function Canvas() {
  const t = useT();
  const wf = useDoc((s) => s.wf);
  const path = useDoc((s) => s.path);
  const edit = useDoc((s) => s.edit);
  const aiTouched = useDoc((s) => s.aiTouched);
  const anim = useStore((s) => s.settings.anim);
  const menu = useStore((s) => s.menu);
  const openMenu = useStore((s) => s.openMenu);
  const setSel = useStore((s) => s.setSel);
  const toast = useStore((s) => s.toast);
  const [nodes, setNodes] = useState<AnyNode[]>([]);
  const [edges, setEdges] = useState<FlowEdge[]>([]);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const { fitView, screenToFlowPosition } = useReactFlow();
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const pendingSel = useRef<string[] | null>(null);
  // First click selects; clicking the same item again opens its details.
  const lastClick = useRef<string | null>(null);
  const clickItem = useCallback((id: string) => {
    if (lastClick.current === id) useStore.getState().setDetail(id);
    else lastClick.current = id;
  }, []);
  const fitted = useRef("");

  useEffect(() => {
    const sel = pendingSel.current;
    pendingSel.current = null;
    setNodes((p) => {
      const ns = toNodes(wf, p, touched);
      return sel ? ns.map((n) => ({ ...n, selected: sel.includes(n.id) })) : ns;
    });
    setEdges((p) => toEdges(wf, p));
  }, [wf, touched]);

  // Fit once per opened file.
  useEffect(() => {
    if (fitted.current === path) return;
    fitted.current = path;
    setTimeout(() => fitView({ padding: 0.2, maxZoom: 1.1, duration: 200 }), 50);
  }, [path, fitView]);

  // Flash the nodes the AI just changed.
  useEffect(() => {
    if (!aiTouched.ids.length) return;
    setTouched(new Set(aiTouched.ids));
    const h = setTimeout(() => setTouched(new Set()), 1600);
    return () => clearTimeout(h);
  }, [aiTouched]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      // Text selected in a chat or panel: Ctrl+C / Delete belong to that text, not to the nodes.
      if ((window.getSelection()?.toString() ?? "") !== "") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "c") {
        const ns = useStore.getState().sel.nodes;
        if (ns.length) { e.preventDefault(); clip = copyItems(useDoc.getState().wf, ns); }
        return;
      }
      if (mod && e.key.toLowerCase() === "v" && clip) {
        e.preventDefault();
        const box = document.querySelector(".canvas")?.getBoundingClientRect();
        const m = mouse.current ?? (box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: 0, y: 0 });
        const p = screenToFlowPosition(m);
        const c = clip;
        let pasted: string[] = [];
        edit((w) => { const r = pasteItems(w, c, [p.x, p.y]); pasted = r.ids; return r.wf; });
        pendingSel.current = pasted; // selected when the nodes are rebuilt from the document
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const { nodes: ns, edges: es } = useStore.getState().sel;
        if (ns.length || es.length) { e.preventDefault(); edit((w) => removeItems(w, [...es, ...ns])); }
      } else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); useDoc.getState().undo(); }
      else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); useDoc.getState().redo(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [edit, screenToFlowPosition]);

  const onNodesChange = useCallback((ch: NodeChange<AnyNode>[]) => {
    setNodes((ns) => {
      const extra: NodeChange<AnyNode>[] = [];
      for (const c of ch) {
        if (c.type === "dimensions" && c.dimensions && !c.id.startsWith("f")) setMeasured(c.id, [c.dimensions.width, c.dimensions.height]);
        // Dragging a frame carries its member nodes along.
        if (c.type !== "position" || !c.position) continue;
        const f = ns.find((n) => n.id === c.id && n.type === "frame") as FrameNode | undefined;
        if (!f) continue;
        const dx = c.position.x - f.position.x, dy = c.position.y - f.position.y;
        for (const m of f.data.f.nodes) {
          const mn = ns.find((n) => n.id === m);
          if (mn && !ch.some((x) => x.type === "position" && x.id === m)) {
            extra.push({ type: "position", id: m, position: { x: mn.position.x + dx, y: mn.position.y + dy }, dragging: c.dragging });
          }
        }
      }
      return applyNodeChanges([...ch.filter((c) => c.type !== "remove"), ...extra], ns);
    });
  }, []);
  const onEdgesChange = useCallback((ch: EdgeChange<FlowEdge>[]) => {
    setEdges((es) => applyEdgeChanges(ch.filter((c) => c.type === "select"), es));
  }, []);
  const onSelectionChange = useCallback(({ nodes: ns, edges: es }: OnSelectionChangeParams) => {
    const ids = [...ns, ...es].map((x) => x.id);
    if (ids.length !== 1 || ids[0] !== lastClick.current) lastClick.current = null;
    setSel({ nodes: ns.map((n) => n.id), edges: es.map((e) => e.id) });
  }, [setSel]);

  /** Right-click on a box selection (or one of its items): delete everything in it. */
  const bulkMenu = (e: { clientX: number; clientY: number }, clicked?: string) => {
    const ids = bulkTargets(useStore.getState().sel, clicked);
    if (!ids) return false;
    openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("sel.delete", { n: ids.length }), onClick: () => edit((w) => removeItems(w, ids)) }] });
    return true;
  };

  const isValid = useCallback((c: Connection | FlowEdge) => {
    if (!c.sourceHandle || !c.targetHandle) return false;
    return canConnect(useDoc.getState().wf, [c.source, c.sourceHandle], [c.target, c.targetHandle]).ok;
  }, []);

  const onConnect = useCallback((c: Connection) => {
    if (!c.sourceHandle || !c.targetHandle) return;
    try {
      const w = connect(useDoc.getState().wf, [c.source, c.sourceHandle], [c.target, c.targetHandle]);
      edit(() => w);
    } catch (err) {
      toast(String((err as Error).message), true);
    }
  }, [edit, toast]);

  return (
    <div className={`canvas${anim ? " anim" : ""}`} onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => { mouse.current = { x: e.clientX, y: e.clientY }; }}
      onPointerLeave={() => { mouse.current = null; }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={onSelectionChange}
        onConnect={onConnect}
        isValidConnection={isValid}
        onPaneClick={() => { openMenu(null); lastClick.current = null; useStore.getState().setDetail(null); }}
        onNodeClick={(_, n) => clickItem(n.id)}
        onEdgeClick={(_, e) => clickItem(e.id)}
        onNodeDragStop={(_, __, dragged) => edit((w) => {
          let out = w;
          const carried = new Set<string>();
          for (const n of dragged) {
            const f = out.frames?.find((x) => x.id === n.id);
            if (!f) continue;
            const d: [number, number] = [Math.round(n.position.x) - f.pos[0], Math.round(n.position.y) - f.pos[1]];
            if (d[0] || d[1]) out = moveFrame(out, f.id, d);
            f.nodes.forEach((m) => carried.add(m));
          }
          for (const n of dragged) {
            const node = out.nodes.find((x) => x.id === n.id);
            if (!node || carried.has(n.id)) continue;
            const p: [number, number] = [Math.round(n.position.x), Math.round(n.position.y)];
            if (p[0] !== (node.pos?.[0] ?? 0) || p[1] !== (node.pos?.[1] ?? 0)) out = patchNode(out, n.id, { pos: p });
          }
          return refitFrames(out, estimateSize);
        })}
        onSelectionContextMenu={(e) => { e.preventDefault(); bulkMenu(e); }}
        onNodeContextMenu={(e, n) => {
          e.preventDefault();
          if (bulkMenu(e, n.id)) return;
          openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t(n.type === "frame" ? "frame.delete" : "node.delete"), onClick: () => edit((w) => removeItems(w, [n.id])) }] });
        }}
        deleteKeyCode={null}
        selectionOnDrag
        panOnDrag={[1, 2]}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode="Control"
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        colorMode="dark"
      >
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap pannable zoomable position="top-right" nodeColor={() => "#2c2836"} maskColor="rgba(0,0,0,0.6)" style={{ width: 150, height: 100 }} />
      </ReactFlow>
      <Palette />
      {wf.nodes.length === 0 && (
        <div className="empty"><div><b>{t("app.empty.title")}</b>{t("app.empty.body")}</div></div>
      )}
      {menu && <Menu {...menu} onClose={() => openMenu(null)} />}
    </div>
  );
}
