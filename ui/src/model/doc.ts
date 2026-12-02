// The open workflow: edits with undo/redo, unsaved state, and AI changes merged in (AI wins).
import { create } from "zustand";
import { KINDS, newNode, nextId } from "./kinds";
import { eq, merge3 } from "./merge";
import { canConnect, normalize } from "./rules";
import type { Frame, Kind, Opened, PortRef, Val, WEdge, WNode, Workflow, XY } from "./types";

// ---- pure edit helpers (also used by tests) ----

export function addNode(wf: Workflow, kind: Kind, pos: XY): Workflow {
  const id = nextId("n", wf.nodes.map((n) => n.id));
  return { ...wf, nodes: [...wf.nodes, newNode(kind, id, pos)] };
}

/** Remove nodes, edges, frames or ports ("node.port"). Attached edges go too; a frame's nodes stay. Unknown ids are ignored. */
export function removeItems(wf: Workflow, ids: string[]): Workflow {
  let nodes = wf.nodes;
  let edges = wf.edges;
  let frames = wf.frames;
  for (const id of ids) {
    if (frames?.some((f) => f.id === id)) {
      frames = frames.filter((f) => f.id !== id);
      continue;
    }
    if (nodes.some((n) => n.id === id)) {
      nodes = nodes.filter((n) => n.id !== id);
      edges = edges.filter((e) => e.from[0] !== id && e.to[0] !== id);
    } else if (edges.some((e) => e.id === id)) {
      edges = edges.filter((e) => e.id !== id);
    } else if (id.includes(".")) {
      const [n, p] = id.split(".", 2);
      nodes = nodes.map((x) =>
        x.id !== n ? x : {
          ...x,
          in: x.in?.filter((q) => q.id !== p),
          out: x.out?.filter((q) => q.id !== p),
          rules: x.rules?.filter((r) => r.out !== p),
        });
      edges = edges.filter((e) => !((e.from[0] === n && e.from[1] === p) || (e.to[0] === n && e.to[1] === p)));
    }
  }
  if (frames) {
    const live = new Set(nodes.map((n) => n.id));
    frames = frames.map((f) => (f.nodes.every((n) => live.has(n)) ? f : { ...f, nodes: f.nodes.filter((n) => live.has(n)) }));
  }
  return frames ? { ...wf, nodes, edges, frames } : { ...wf, nodes, edges };
}

export function connect(wf: Workflow, from: PortRef, to: PortRef): Workflow {
  const c = canConnect(wf, from, to);
  if (!c.ok) throw new Error(c.why);
  const e: WEdge = { id: nextId("e", wf.edges.map((x) => x.id)), from, to, type: c.type };
  return { ...wf, edges: [...wf.edges, e] };
}

export function patchNode(wf: Workflow, id: string, f: Partial<WNode>): Workflow {
  return { ...wf, nodes: wf.nodes.map((n) => (n.id === id ? clean({ ...n, ...f }) : n)) };
}

export function patchEdge(wf: Workflow, id: string, f: Partial<WEdge>): Workflow {
  return { ...wf, edges: wf.edges.map((e) => (e.id === id ? clean({ ...e, ...f }) : e)) };
}

/** Add a port on the side the node kind allows (type from schema/kinds.json). */
export function addPort(wf: Workflow, node: string, side: "in" | "out"): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) => {
      if (n.id !== node) return n;
      const t = side === "in" ? KINDS[n.kind].addIn : KINDS[n.kind].addOut;
      if (!t) return n;
      const ports = n[side] ?? [];
      const id = nextId(side === "in" ? "i" : "o", [...(n.in ?? []), ...(n.out ?? [])].map((p) => p.id));
      return { ...n, [side]: [...ports, { id, type: t }] };
    }),
  };
}

// ---- frames (named groups of nodes) ----

export function addFrame(wf: Workflow, pos: XY, size: XY = [420, 300]): Workflow {
  const frames = wf.frames ?? [];
  const id = nextId("f", frames.map((f) => f.id));
  const f: Frame = { id, name: "Frame", nodes: [], pos: [Math.round(pos[0]), Math.round(pos[1])], size };
  return { ...wf, frames: [...frames, f] };
}

export function patchFrame(wf: Workflow, id: string, f: Partial<Frame>): Workflow {
  return { ...wf, frames: (wf.frames ?? []).map((x) => (x.id === id ? clean({ ...x, ...f }) : x)) };
}

/** Recompute each frame's members: the nodes that fit completely inside it. */
export function refitFrames(wf: Workflow, sizeOf: (n: WNode) => XY): Workflow {
  if (!wf.frames?.length) return wf;
  const frames = wf.frames.map((f) => {
    const [fx, fy] = f.pos, [fw, fh] = f.size;
    const nodes = wf.nodes.filter((n) => {
      const [x, y] = n.pos ?? [0, 0];
      const [w, h] = sizeOf(n);
      return x >= fx && y >= fy && x + w <= fx + fw && y + h <= fy + fh;
    }).map((n) => n.id);
    return nodes.join() === f.nodes.join() ? f : { ...f, nodes };
  });
  return frames.every((f, i) => f === wf.frames![i]) ? wf : { ...wf, frames };
}

/** Move a frame and the nodes inside it. */
export function moveFrame(wf: Workflow, id: string, d: XY): Workflow {
  const f = wf.frames?.find((x) => x.id === id);
  if (!f) return wf;
  const members = new Set(f.nodes);
  return {
    ...wf,
    frames: wf.frames!.map((x) => (x.id === id ? { ...x, pos: [x.pos[0] + d[0], x.pos[1] + d[1]] as XY } : x)),
    nodes: wf.nodes.map((n) => (members.has(n.id) ? { ...n, pos: [(n.pos?.[0] ?? 0) + d[0], (n.pos?.[1] ?? 0) + d[1]] as XY } : n)),
  };
}

// ---- decision wiring: input values (left) connected to outputs (right) ----

const sameVal = (a: Val, b: Val) => normalize(a) === normalize(b);

/** The input values a decision lists on its left: its own list, plus any used by rules. */
export function caseList(n: WNode): Val[] {
  const out: Val[] = [...(n.cases ?? [])];
  for (const r of n.rules ?? []) for (const v of r.when) if (!out.some((x) => sameVal(x, v))) out.push(v);
  return out;
}

function onNode(wf: Workflow, id: string, fn: (n: WNode) => WNode): Workflow {
  return { ...wf, nodes: wf.nodes.map((n) => (n.id === id ? clean(fn(n)) : n)) };
}

export const addCase = (wf: Workflow, id: string, v: Val) =>
  onNode(wf, id, (n) => (caseList(n).some((x) => sameVal(x, v)) ? n : { ...n, cases: [...caseList(n), v] }));

export const renameCase = (wf: Workflow, id: string, from: Val, to: Val) =>
  onNode(wf, id, (n) => ({
    ...n,
    cases: caseList(n).map((x) => (sameVal(x, from) ? to : x)),
    rules: (n.rules ?? []).map((r) => ({ ...r, when: r.when.map((x) => (sameVal(x, from) ? to : x)) })),
  }));

export const removeCase = (wf: Workflow, id: string, v: Val) =>
  onNode(wf, id, (n) => ({
    ...n,
    cases: caseList(n).filter((x) => !sameVal(x, v)),
    rules: (n.rules ?? []).map((r) => ({ ...r, when: r.when.filter((x) => !sameVal(x, v)) })).filter((r) => r.when.length),
  }));

/** Connect input value `v` to output `out` (one rule per output collects its values). */
export const wire = (wf: Workflow, id: string, v: Val, out: string) =>
  onNode(wf, id, (n) => {
    const rules = n.rules ?? [];
    const cases = caseList(n).some((x) => sameVal(x, v)) ? caseList(n) : [...caseList(n), v];
    const i = rules.findIndex((r) => r.out === out && r.send === undefined);
    if (i >= 0) {
      if (rules[i].when.some((x) => sameVal(x, v))) return n;
      return { ...n, cases, rules: rules.map((r, j) => (j === i ? { ...r, when: [...r.when, v] } : r)) };
    }
    return { ...n, cases, rules: [...rules, { when: [v], out }] };
  });

export const unwire = (wf: Workflow, id: string, v: Val, out: string) =>
  onNode(wf, id, (n) => ({
    ...n,
    cases: caseList(n),
    rules: (n.rules ?? []).map((r) => (r.out === out ? { ...r, when: r.when.filter((x) => !sameVal(x, v)) } : r)).filter((r) => r.when.length),
  }));

// ---- task wiring (match mode): result values (left) connected to outputs via each output's `when` ----

export function taskCaseList(n: WNode): Val[] {
  const out: Val[] = [...(n.cases ?? [])];
  for (const p of n.out ?? []) for (const v of p.when ?? []) if (!out.some((x) => sameVal(x, v))) out.push(v);
  return out;
}

/** Map every output's `when`, keeping `cases` as the full left-hand list. */
function onWhens(wf: Workflow, id: string, f: (when: Val[], port: string) => Val[], cases?: (c: Val[]) => Val[]) {
  return onNode(wf, id, (n) => {
    const list = taskCaseList(n);
    return {
      ...n,
      cases: cases ? cases(list) : list,
      out: (n.out ?? []).map((p) => {
        if (p.type === "bool") return p;
        const when = f(p.when ?? [], p.id);
        const { when: _old, ...rest } = p;
        return when.length ? { ...rest, when } : rest;
      }),
    };
  });
}

export const taskAddCase = (wf: Workflow, id: string, v: Val) =>
  onWhens(wf, id, (w) => w, (c) => (c.some((x) => sameVal(x, v)) ? c : [...c, v]));

export const taskRenameCase = (wf: Workflow, id: string, from: Val, to: Val) =>
  onWhens(wf, id, (w) => w.map((x) => (sameVal(x, from) ? to : x)), (c) => c.map((x) => (sameVal(x, from) ? to : x)));

export const taskRemoveCase = (wf: Workflow, id: string, v: Val) =>
  onWhens(wf, id, (w) => w.filter((x) => !sameVal(x, v)), (c) => c.filter((x) => !sameVal(x, v)));

export const taskWire = (wf: Workflow, id: string, v: Val, out: string) =>
  onWhens(wf, id, (w, p) => (p === out && !w.some((x) => sameVal(x, v)) ? [...w, v] : w), (c) => (c.some((x) => sameVal(x, v)) ? c : [...c, v]));

export const taskUnwire = (wf: Workflow, id: string, v: Val, out: string) =>
  onWhens(wf, id, (w, p) => (p === out ? w.filter((x) => !sameVal(x, v)) : w));

export interface Clip { nodes: WNode[]; edges: WEdge[] }

/** Copy nodes plus the edges that run between them. */
export function copyItems(wf: Workflow, ids: string[]): Clip {
  const set = new Set(ids);
  return {
    nodes: wf.nodes.filter((n) => set.has(n.id)),
    edges: wf.edges.filter((e) => set.has(e.from[0]) && set.has(e.to[0])),
  };
}

/** Paste a clip with fresh ids; its top-left node lands at `at`. Returns the new node ids. */
export function pasteItems(wf: Workflow, clip: Clip, at: XY): { wf: Workflow; ids: string[] } {
  if (!clip.nodes.length) return { wf, ids: [] };
  const minX = Math.min(...clip.nodes.map((n) => n.pos?.[0] ?? 0));
  const minY = Math.min(...clip.nodes.map((n) => n.pos?.[1] ?? 0));
  const nodeIds = wf.nodes.map((n) => n.id);
  const edgeIds = wf.edges.map((e) => e.id);
  const map = new Map<string, string>();
  const nodes = clip.nodes.map((n) => {
    const id = nextId("n", nodeIds);
    nodeIds.push(id);
    map.set(n.id, id);
    const pos: XY = [Math.round(at[0] + (n.pos?.[0] ?? 0) - minX), Math.round(at[1] + (n.pos?.[1] ?? 0) - minY)];
    return { ...structuredClone(n), id, pos };
  });
  const edges = clip.edges.map((e) => {
    const id = nextId("e", edgeIds);
    edgeIds.push(id);
    const dx = at[0] - minX, dy = at[1] - minY;
    return {
      ...structuredClone(e), id,
      from: [map.get(e.from[0])!, e.from[1]] as PortRef,
      to: [map.get(e.to[0])!, e.to[1]] as PortRef,
      ...(e.via ? { via: e.via.map(([x, y]) => [Math.round(x + dx), Math.round(y + dy)] as XY) } : {}),
    };
  });
  return { wf: { ...wf, nodes: [...wf.nodes, ...nodes], edges: [...wf.edges, ...edges] }, ids: nodes.map((n) => n.id) };
}

/** Drop undefined / empty-string / empty-array fields so saved files stay small. */
function clean<T extends object>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0 && k !== "nodes" && k !== "edges")) continue;
    out[k] = v;
  }
  return out as T;
}

// ---- store ----

const strip = (w: Workflow) => ({ ...w, howToFollow: undefined });
const isDirty = (wf: Workflow, base: Workflow) => !eq(strip(wf), strip(base));
const HISTORY = 100;

interface Doc {
  wf: Workflow;
  base: Workflow;
  path: string;
  untitled: boolean;
  recent: string[];
  dirty: boolean;
  past: Workflow[];
  future: Workflow[];
  /** Node ids the AI changed in the last merge (briefly highlighted). */
  aiTouched: { ids: string[]; n: number };
  load: (o: Opened) => void;
  edit: (fn: (wf: Workflow) => Workflow) => void;
  undo: () => void;
  redo: () => void;
  /** A save finished: `sent` is what was sent, `wf` what was written (with howToFollow). */
  saved: (sent: Workflow, wf: Workflow) => void;
  external: (theirs: Workflow) => void;
  /** An edit the AI asked for while the file is open: unsaved and undoable, like the user's own. */
  aiEdit: (next: Workflow) => void;
}

const EMPTY: Workflow = { noth: 2, name: "Untitled", nodes: [], edges: [] };

export const useDoc = create<Doc>((set, get) => ({
  wf: EMPTY,
  base: EMPTY,
  path: "",
  untitled: true,
  recent: [],
  dirty: false,
  past: [],
  future: [],
  aiTouched: { ids: [], n: 0 },
  load: (o) => set({ wf: o.wf, base: o.wf, path: o.path, untitled: o.untitled, recent: o.recent, dirty: false, past: [], future: [] }),
  edit: (fn) => {
    const { wf, base, past } = get();
    const next = fn(wf);
    if (next === wf || eq(next, wf)) return;
    set({ wf: next, past: [...past, wf].slice(-HISTORY), future: [], dirty: isDirty(next, base) });
  },
  undo: () => {
    const { wf, base, past, future } = get();
    const prev = past[past.length - 1];
    if (!prev) return;
    set({ wf: prev, past: past.slice(0, -1), future: [wf, ...future], dirty: isDirty(prev, base) });
  },
  redo: () => {
    const { wf, base, past, future } = get();
    const next = future[0];
    if (!next) return;
    set({ wf: next, past: [...past, wf], future: future.slice(1), dirty: isDirty(next, base) });
  },
  saved: (sent, wf) => {
    // Edits made while the save was in flight stay; only the base (what is on disk) moves.
    if (get().wf === sent) set({ wf, base: wf, dirty: false });
    else set({ base: wf, dirty: isDirty(get().wf, wf) });
  },
  aiEdit: (next) => {
    const { wf, base, past, aiTouched } = get();
    const before = new Map(wf.nodes.map((n) => [n.id, n]));
    const ids = next.nodes.filter((n) => !eq(before.get(n.id), n)).map((n) => n.id);
    set({ wf: next, past: [...past, wf].slice(-HISTORY), future: [], dirty: isDirty(next, base), aiTouched: { ids, n: aiTouched.n + 1 } });
  },
  external: (theirs) => {
    const { wf, base, aiTouched } = get();
    const merged = merge3(base, wf, theirs);
    const before = new Map(base.nodes.map((n) => [n.id, n]));
    const ids = theirs.nodes.filter((n) => !eq(before.get(n.id), n)).map((n) => n.id);
    // Undo history is cleared: undoing past the AI's change would silently revert it.
    set({ wf: merged, base: theirs, dirty: isDirty(merged, theirs), past: [], future: [], aiTouched: { ids, n: aiTouched.n + 1 } });
  },
}));
