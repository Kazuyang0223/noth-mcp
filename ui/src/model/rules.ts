// Mirrors crates/noth-core/src/validate.rs; both are checked against schema/rule-cases.json.
import { isJoin } from "./kinds";
import type { EType, PortRef, PType, Val, WNode, Workflow } from "./types";

export type Check = { ok: true; type: EType } | { ok: false; why: string };

export function resolved(wf: Workflow, node: string): EType | undefined {
  return wf.edges.find((e) => e.from[0] === node || e.to[0] === node)?.type;
}

function effective(wf: Workflow, n: WNode, t: PType): PType {
  return t === "any" && isJoin(n.kind) ? resolved(wf, n.id) ?? "any" : t;
}

export function canConnect(wf: Workflow, from: PortRef, to: PortRef): Check {
  const fn = wf.nodes.find((n) => n.id === from[0]);
  const tn = wf.nodes.find((n) => n.id === to[0]);
  if (!fn || !tn) return { ok: false, why: "node not found" };
  const fp = (fn.out ?? []).find((p) => p.id === from[1]);
  const tp = (tn.in ?? []).find((p) => p.id === to[1]);
  if (!fp) return { ok: false, why: `${from.join(".")} is not an output port` };
  if (!tp) return { ok: false, why: `${to.join(".")} is not an input port` };
  if (wf.edges.some((e) => e.from[0] === from[0] && e.from[1] === from[1] && e.to[0] === to[0] && e.to[1] === to[1]))
    return { ok: false, why: "already connected" };
  const a = effective(wf, fn, fp.type);
  const b = effective(wf, tn, tp.type);
  if (a === "any" && b === "any") return { ok: true, type: "sig" };
  if (a === "any") return { ok: true, type: b as EType };
  if (b === "any") return { ok: true, type: a as EType };
  if (a === b) return { ok: true, type: a };
  return { ok: false, why: `cannot connect ${a} to ${b} (signal edges and ON/OFF edges do not mix)` };
}

/** true = "ON" = "true", false = "OFF" = "false"; strings trimmed, case-insensitive; numbers numeric. */
export function normalize(v: Val | null | undefined): string {
  if (v === null || v === undefined) return "";
  if (v === true) return "on";
  if (v === false) return "off";
  if (typeof v === "number") return String(v);
  const s = v.trim().toLowerCase();
  if (s === "true" || s === "on") return "on";
  if (s === "false" || s === "off") return "off";
  const n = Number(s);
  return s !== "" && Number.isFinite(n) ? String(n) : s;
}

export const matches = (a: Val | null | undefined, b: Val | null | undefined) => normalize(a) === normalize(b);
