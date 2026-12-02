// Three-way merge of the user's unsaved workflow with the file the AI just wrote. AI wins conflicts.
import { nextId } from "./kinds";
import { canConnect } from "./rules";
import type { Frame, WEdge, WNode, Workflow } from "./types";

export function eq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const A = a as Record<string, unknown>, B = b as Record<string, unknown>;
  const ka = Object.keys(A).filter((k) => A[k] !== undefined);
  const kb = Object.keys(B).filter((k) => B[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => eq(A[k], B[k]));
}

/** Per field: keep the user's value unless the AI changed that field. */
function fields<T extends object>(b: T, m: T, t: T): T {
  const out: Record<string, unknown> = {};
  const B = b as Record<string, unknown>, M = m as Record<string, unknown>, T = t as Record<string, unknown>;
  for (const k of new Set([...Object.keys(B), ...Object.keys(M), ...Object.keys(T)])) {
    const v = eq(T[k], B[k]) ? M[k] : T[k];
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));

/** Merge one collection. Also returns user-added items whose id clashed with an AI addition. */
function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[], tie: (b: T, m: T, t: T, merged: T) => T = (_b, _m, _t, x) => x) {
  const B = byId(base), M = byId(mine), T = byId(theirs);
  const out: T[] = [];
  const clashed: T[] = [];
  for (const t of theirs) {
    const b = B.get(t.id), m = M.get(t.id);
    if (!b) {
      if (m && !eq(m, t)) clashed.push(m);
      out.push(t);
    } else if (!m) {
      if (!eq(t, b)) out.push(t); // the user deleted it but the AI changed it: AI wins
    } else {
      out.push(tie(b, m, t, fields(b, m, t)));
    }
  }
  for (const m of mine) if (!B.has(m.id) && !T.has(m.id)) out.push(m);
  return { out, clashed };
}

/** Decisions AI: the mode and its answer outputs only make sense together, so if the AI touched either, take both. */
const aiTie = (b: WNode, _m: WNode, t: WNode, x: WNode): WNode =>
  t.kind === "ai" && (!eq(t.ai, b.ai) || !eq(t.out, b.out)) ? { ...x, ai: t.ai, out: t.out } : x;

export function merge3(base: Workflow, mine: Workflow, theirs: Workflow): Workflow {
  const nodes = mergeList<WNode>(base.nodes, mine.nodes, theirs.nodes, aiTie);
  const rename = new Map<string, string>();
  for (const n of nodes.clashed) {
    const id = nextId("n", [...nodes.out.map((x) => x.id), ...mine.nodes.map((x) => x.id)]);
    rename.set(n.id, id);
    nodes.out.push({ ...n, id });
  }
  const remap = (e: WEdge): WEdge => ({
    ...e,
    from: [rename.get(e.from[0]) ?? e.from[0], e.from[1]],
    to: [rename.get(e.to[0]) ?? e.to[0], e.to[1]],
  });
  // User-added edges follow renamed user nodes.
  const baseIds = new Set(base.edges.map((e) => e.id));
  const mineEdges = mine.edges.map((e) => (baseIds.has(e.id) ? e : remap(e)));
  const edges = mergeList<WEdge>(base.edges, mineEdges, theirs.edges);
  for (const e of edges.clashed) {
    const id = nextId("e", [...edges.out.map((x) => x.id), ...mine.edges.map((x) => x.id)]);
    edges.out.push({ ...e, id });
  }
  // Keep only edges that are still valid against the merged nodes, adding the AI's first: this drops edges whose
  // endpoints are gone, duplicates, and user edges that now break a type rule (so the result can always be saved).
  const theirIds = new Set(theirs.edges.map((e) => e.id));
  const ordered = [...edges.out.filter((e) => theirIds.has(e.id)), ...edges.out.filter((e) => !theirIds.has(e.id))];
  const kept: WEdge[] = [];
  for (const e of ordered) {
    const c = canConnect({ noth: 2, name: "", nodes: nodes.out, edges: kept }, e.from, e.to);
    if (c.ok) kept.push({ ...e, type: c.type });
  }
  const rank = new Map(edges.out.map((e, i) => [e.id, i]));
  kept.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const out: Workflow = { noth: 2, name: eq(theirs.name, base.name) ? mine.name : theirs.name, nodes: nodes.out, edges: kept };
  if (base.frames || mine.frames || theirs.frames) {
    const mineFrames = (mine.frames ?? []).map((f) => ({ ...f, nodes: f.nodes.map((n) => rename.get(n) ?? n) }));
    const fr = mergeList<Frame>(base.frames ?? [], mineFrames, theirs.frames ?? []);
    for (const f of fr.clashed) fr.out.push({ ...f, id: nextId("f", [...fr.out.map((x) => x.id), ...mineFrames.map((x) => x.id)]) });
    const ids = new Set(nodes.out.map((n) => n.id));
    out.frames = fr.out.map((f) => ({ ...f, nodes: f.nodes.filter((n) => ids.has(n)) }));
  }
  if (theirs.howToFollow) out.howToFollow = theirs.howToFollow;
  return out;
}
