// Three-way merge of the user's unsaved workflow with the file the AI just wrote. AI wins conflicts.
import { nextId } from "./kinds";
import type { WEdge, WNode, Workflow } from "./types";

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
function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[]) {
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
      out.push(fields(b, m, t));
    }
  }
  for (const m of mine) if (!B.has(m.id) && !T.has(m.id)) out.push(m);
  return { out, clashed };
}

export function merge3(base: Workflow, mine: Workflow, theirs: Workflow): Workflow {
  const nodes = mergeList<WNode>(base.nodes, mine.nodes, theirs.nodes);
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
  // Drop edges whose endpoints are gone (e.g. the AI deleted a node the user had wired) and duplicates.
  const live = new Map(nodes.out.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const kept = edges.out.filter((e) => {
    const f = live.get(e.from[0]), t = live.get(e.to[0]);
    if (!f?.out?.some((p) => p.id === e.from[1]) || !t?.in?.some((p) => p.id === e.to[1])) return false;
    const key = `${e.from.join(".")}>${e.to.join(".")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const out: Workflow = { noth: 2, name: eq(theirs.name, base.name) ? mine.name : theirs.name, nodes: nodes.out, edges: kept };
  if (theirs.howToFollow) out.howToFollow = theirs.howToFollow;
  return out;
}
