// Signal-flow simulation for the Run button. Pure: (state, workflow) → new state. Never touches the file.
//
// Signals ride edges for EDGE_MS; a task works for TASK_MS. Arrivals at the same instant form one batch.
// ON/OFF semantics: a pulse (from run, done, pulse) is ON only within its batch; a level (from memory or a
// gate fed by levels) stays until it changes. Gates compute from the latched values and emit on change.
import { isJoin, isLogic } from "../model/kinds";
import { matches, truthy } from "../model/rules";
import type { Att } from "../model/llm";
import type { Kind, Val, WNode, Workflow } from "../model/types";

export const EDGE_MS = 600;
export const TASK_MS = 1000;
export const CAP = 500; // deliveries per simulated second

export type Status = "idle" | "run" | "done" | "off" | "wait";
/** `att`: files that travel with the value (signal edges only). */
export interface Flight { id: number; edge: string; value: Val | null; pulse: boolean; t0: number; t1: number; att?: Att[] }
export interface NState {
  status: Status;
  until?: number;
  enabled: boolean;
  /** memory: held value */
  mem: boolean;
  /** bool inputs: latched values */
  latch: Record<string, boolean>;
  /** sig and: inputs received since last firing */
  got: Record<string, Val | null>;
  /** bool output last sent (gates) */
  on?: boolean;
  /** task: value being worked on, and one queued arrival */
  input?: Val | null;
  queued?: { v: Val | null; att?: Att[] };
  /** files that came with `input` */
  att?: Att[];
  /** gate: latest value waiting for ON */
  held?: { v: Val | null; pulse: boolean; att?: Att[] };
  /** ai: waiting for (or getting) the model's answer about `input` */
  asking?: boolean;
  /** output: latest value shown and how many arrived */
  shown?: { v: Val | null; n: number; att?: Att[] };
}
/** A value an Output node showed (the run chat reads these). */
export interface Shown { node: string; value: Val | null; seq: number; att?: Att[] }
/** A Decisions AI question waiting to be sent to the model. */
export interface Ask { node: string; value: Val | null; epoch: number; kind: "ai" | "llm" | "image"; att?: Att[] }

/** Nodes that wait for a model's answer. */
const asker = (k: Kind) => k === "ai" || k === "llm" || k === "image";
export interface SimState {
  t: number;
  seq: number;
  flights: Flight[];
  nodes: Record<string, NState>;
  window: number[];
  halted?: "cap";
  stopped?: boolean;
  /** Changes on every reset: answers from an older run are ignored. */
  epoch: number;
  /** Questions not yet handed to the model (see takeAsks). */
  asks: Ask[];
  /** Values Output nodes showed, not yet read (see takeOutputs). */
  outputs: Shown[];
}

const fresh = (): NState => ({ status: "idle", enabled: true, mem: false, latch: {}, got: {} });

let EPOCH = 0;

export function init(wf: Workflow): SimState {
  const nodes: Record<string, NState> = {};
  for (const n of wf.nodes) nodes[n.id] = fresh();
  return { t: 0, seq: 0, flights: [], nodes, window: [], epoch: ++EPOCH, asks: [], outputs: [] };
}

export const idle = (s: SimState) =>
  s.flights.length === 0 && !Object.values(s.nodes).some((n) => n.status === "run" || n.asking);

type Rng = () => number;
const pick = <T,>(xs: T[], rng: Rng): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];

/** Mutable working copy for one advance/fire call. */
class Run {
  s: SimState;
  constructor(s: SimState, readonly wf: Workflow, readonly rng: Rng) {
    this.s = {
      ...s,
      flights: [...s.flights],
      window: [...s.window],
      asks: [...(s.asks ?? [])],
      outputs: [...(s.outputs ?? [])],
      epoch: s.epoch ?? 0,
      nodes: Object.fromEntries(
        Object.entries(s.nodes).map(([k, v]) => [k, { ...v, latch: { ...v.latch }, got: { ...v.got } }]),
      ),
    };
    // The workflow may have changed while running: forget deleted nodes, and drop "running" on non-tasks
    // (a node id can be reused by a different kind after a merge).
    const live = new Map(wf.nodes.map((n) => [n.id, n]));
    for (const id of Object.keys(this.s.nodes)) {
      const n = live.get(id);
      if (!n) delete this.s.nodes[id];
      else if (!asker(n.kind) && this.s.nodes[id].asking) this.s.nodes[id] = { ...this.s.nodes[id], status: "idle", asking: false };
      else if (n.kind !== "task" && !asker(n.kind) && this.s.nodes[id].status === "run") this.s.nodes[id] = { ...this.s.nodes[id], status: "idle", until: undefined };
    }
    for (const n of wf.nodes) this.s.nodes[n.id] ??= fresh(); // nodes added while running
  }
  node(id: string) { return this.wf.nodes.find((n) => n.id === id); }
  ns(id: string) { return (this.s.nodes[id] ??= fresh()); }

  /** Files travelling with the value being handled now. */
  carry: Att[] | undefined;

  emit(node: string, port: string, value: Val | null, pulse: boolean) {
    for (const e of this.wf.edges) {
      if (e.from[0] === node && e.from[1] === port) {
        // ON/OFF edges carry ON/OFF only: other values are read as ON unless they mean OFF.
        const v = e.type === "bool" && typeof value !== "boolean" ? truthy(value) : value;
        const f: Flight = { id: ++this.s.seq, edge: e.id, value: v, pulse, t0: this.s.t, t1: this.s.t + EDGE_MS };
        if (e.type !== "bool" && this.carry?.length) f.att = this.carry;
        this.s.flights.push(f);
      }
    }
  }

  startTask(n: WNode, v: Val | null) {
    const st = this.ns(n.id);
    st.status = "run";
    st.until = this.s.t + TASK_MS;
    st.input = v;
    st.att = this.carry;
  }

  finishTask(n: WNode) {
    const st = this.ns(n.id);
    st.status = "done";
    st.until = undefined;
    const input = st.input ?? null;
    this.carry = st.att;
    const sigs = (n.out ?? []).filter((p) => p.type !== "bool");
    if (n.mode === "match") {
      const hits = sigs.filter((p) => (p.when ?? []).some((w) => input !== null && matches(w, input)));
      if (hits.length) for (const p of hits) this.emit(n.id, p.id, p.value ?? input, false);
      else if (sigs.length) {
        const p = pick(sigs, this.rng);
        const w = p.when?.length ? pick(p.when, this.rng) : input;
        this.emit(n.id, p.id, p.value ?? w, false);
      }
    } else {
      for (const p of sigs) this.emit(n.id, p.id, p.value ?? input, false);
    }
    for (const p of n.out ?? []) if (p.type === "bool") this.emit(n.id, p.id, true, true);
    if (st.queued) {
      const q = st.queued;
      st.queued = undefined;
      this.carry = q.att;
      this.startTask(n, q.v);
    }
  }

  /** ai: wait for the model (useSim sends the question, then calls answer). */
  ask(n: WNode, v: Val | null) {
    const st = this.ns(n.id);
    st.status = "wait";
    st.asking = true;
    st.input = v;
    st.att = this.carry;
    const a: Ask = { node: n.id, value: v, epoch: this.s.epoch, kind: n.kind === "llm" || n.kind === "image" ? n.kind : "ai" };
    if (this.carry?.length) a.att = this.carry;
    this.s.asks.push(a);
  }

  gate(n: WNode): boolean | undefined {
    const ins = (n.in ?? []).filter((p) => this.wf.edges.some((e) => e.to[0] === n.id && e.to[1] === p.id));
    if (!ins.length) return undefined;
    const v = ins.map((p) => !!this.ns(n.id).latch[p.id]);
    const any = v.some(Boolean), all = v.every(Boolean), odd = v.filter(Boolean).length % 2 === 1;
    switch (n.kind) {
      case "and": return all;
      case "or": return any;
      case "not": return !v[0];
      case "xor": return odd;
      case "nor": return !any;
      case "nand": return !all;
      case "xnor": return !odd;
    }
    return undefined;
  }

  /** Decision: send the value to every output wired to it, else to "else"; then ON on "done". */
  route(n: WNode, st: NState, f: Flight): boolean {
        const rules = n.rules ?? [];
        const hit = f.value === null ? [] : rules.filter((r) => r.when.some((w) => matches(w, f.value)));
        // value sent: the rule's own, else the output port's, else what was received
        const portVal = (out: string) => n.out?.find((p) => p.id === out)?.value;
        const send = (out: string, own?: Val) => this.emit(n.id, out, own ?? portVal(out) ?? f.value, false);
        if (hit.length) for (const r of hit) send(r.out, r.send);
        else if (f.value === null && rules.length) {
          const r = pick(rules, this.rng);
          send(r.out, r.send);
        } else if (n.out?.some((p) => p.id === "else")) send("else");
        st.status = "done";
        if (n.out?.some((p) => p.id === "done")) this.emit(n.id, "done", true, true);
        return true;
  }

  /** Deliver one arrival. Returns false when the run was stopped. */
  deliver(f: Flight, touched: Map<string, boolean>): boolean {
    this.carry = f.att;
    const e = this.wf.edges.find((x) => x.id === f.edge);
    if (!e) return true;
    const n = this.node(e.to[0]);
    if (!n) return true;
    const st = this.ns(n.id);
    const port = e.to[1];
    // and/or with only signal inputs join; any ON/OFF input (or any other gate kind) makes it logic.
    const sigOnly = this.wf.edges.filter((x) => x.to[0] === n.id).every((x) => x.type === "sig");
    if (isLogic(n.kind) && !(isJoin(n.kind) && sigOnly)) {
      const on = e.type === "bool" ? f.value === true : truthy(f.value);
      const pulse = f.pulse || e.type === "sig"; // an arriving value is a momentary ON/OFF
      st.latch[port] = on;
      touched.set(n.id, (touched.get(n.id) ?? false) || (pulse && on));
      return true;
    }
    switch (n.kind) {
      case "task":
      case "decision":
      case "ai":
      case "llm":
      case "image":
        if (port === "en") {
          st.enabled = f.value === true;
          if (!st.enabled) { st.status = "off"; st.until = undefined; st.queued = undefined; st.asking = false; }
          else if (st.status === "off") st.status = "idle";
          return true;
        }
        if (!st.enabled) return true;
        if (n.kind === "decision") return this.route(n, st, f);
        if (asker(n.kind)) {
          if (st.asking) st.queued = { v: f.value, att: f.att };
          else this.ask(n, f.value);
          return true;
        }
        if (st.status === "run") st.queued = { v: f.value, att: f.att };
        else this.startTask(n, f.value);
        return true;
      case "and": {
        st.got[port] = f.value;
        const wired = (n.in ?? []).filter((p) => this.wf.edges.some((x) => x.to[0] === n.id && x.to[1] === p.id));
        if (wired.every((p) => p.id in st.got)) {
          st.got = {};
          st.status = "done";
          this.emit(n.id, "o1", f.value, false);
        }
        return true;
      }
      case "or":
        st.status = "done";
        this.emit(n.id, "o1", f.value, false);
        return true;
      case "gate":
        if (port === "on") {
          if (f.value === true && st.held) {
            this.carry = st.held.att;
            this.emit(n.id, "o1", st.held.v, st.held.pulse);
            st.held = undefined;
            st.status = "done";
          }
        } else {
          st.held = { v: f.value, pulse: f.pulse, att: f.att };
          st.status = "wait"; // holding a value until ON
        }
        return true;
      case "emit":
        if (f.value === true) {
          st.status = "done";
          this.emit(n.id, "o1", n.value ?? true, false);
        }
        return true;
      case "pulse":
        st.status = "done";
        this.emit(n.id, "o1", true, true);
        return true;
      case "memory":
        if (f.value === true) {
          st.mem = !st.mem;
          st.on = st.mem;
          this.emit(n.id, "o1", st.mem, false);
        }
        return true;
      case "output":
        st.shown = { v: f.value, n: (st.shown?.n ?? 0) + 1, ...(f.att?.length ? { att: f.att } : {}) };
        st.status = "done";
        this.s.outputs.push({ node: n.id, value: f.value, seq: ++this.s.seq, ...(f.att?.length ? { att: f.att } : {}) });
        return true;
      case "stop":
        this.s = { ...init(this.wf), seq: this.s.seq, t: this.s.t, stopped: true };
        return false;
    }
    return true;
  }

  /** Process everything due at time t (one batch). */
  step(t: number) {
    this.s.t = t;
    for (const n of this.wf.nodes) {
      const st = this.s.nodes[n.id];
      if (n.kind === "task" && st?.status === "run" && st.until !== undefined && st.until <= t) this.finishTask(n);
    }
    const due = this.s.flights.filter((f) => f.t1 <= t);
    if (!due.length) return;
    this.s.flights = this.s.flights.filter((f) => f.t1 > t);
    const touched = new Map<string, boolean>();
    for (const f of due) {
      this.s.window.push(t);
      if (!this.deliver(f, touched)) return;
    }
    this.s.window = this.s.window.filter((x) => x > t - 1000);
    if (this.s.window.length > CAP) { this.s.halted = "cap"; return; }
    for (const [id, pulsed] of touched) {
      const n = this.node(id)!;
      const st = this.ns(id);
      const r = this.gate(n);
      if (r === undefined) continue;
      if (pulsed) {
        if (r) this.emit(id, "o1", true, true);
        st.status = r ? "done" : st.status;
      } else if (st.on !== r) {
        this.emit(id, "o1", r, false);
      }
      st.on = r;
    }
    // Pulses last one batch: drop them and settle gate outputs silently.
    for (const f of due) {
      const e = this.wf.edges.find((x) => x.id === f.edge);
      if (!e || !(f.pulse || e.type === "sig")) continue;
      if (touched.has(e.to[0])) this.ns(e.to[0]).latch[e.to[1]] = false;
    }
    for (const [id, pulsed] of touched) if (pulsed) this.ns(id).on = this.gate(this.node(id)!);
  }

  nextDue(): number | undefined {
    let t: number | undefined;
    for (const f of this.s.flights) if (t === undefined || f.t1 < t) t = f.t1;
    for (const n of this.wf.nodes) {
      const st = this.s.nodes[n.id];
      if (n.kind === "task" && st?.status === "run" && st.until !== undefined && (t === undefined || st.until < t)) t = st.until;
    }
    return t;
  }
}

/**
 * Click on a run node: send its signal (sig: its value; bool: an ON pulse).
 * `input` (from the run chat): this text replaces the node's value, and these files travel with it.
 */
export function fire(s: SimState, wf: Workflow, runId: string, rng: Rng, input?: { text?: string; att?: Att[] }): SimState {
  if (s.halted) return s;
  const r = new Run({ ...s, stopped: false }, wf, rng);
  const n = r.node(runId);
  if (!n) return s;
  r.carry = input?.att;
  for (const p of n.out ?? []) {
    if (p.type === "bool") r.emit(n.id, p.id, true, true);
    else r.emit(n.id, p.id, input?.text ?? p.value ?? n.value ?? null, false);
  }
  r.ns(n.id).status = "done";
  return r.s;
}

/** Advance simulated time by dtMs × speed. */
export function advance(s: SimState, wf: Workflow, dtMs: number, speed: number, rng: Rng): SimState {
  if (s.halted) return s;
  const r = new Run(s, wf, rng);
  const target = s.t + dtMs * speed;
  for (let guard = 0; ; guard++) {
    const t = r.nextDue();
    if (guard > 100_000) { r.s.halted = "cap"; return r.s; }
    if (t === undefined || t > target) break;
    r.step(t);
    if (r.s.halted || r.s.stopped) return r.s;
  }
  r.s.t = target;
  return r.s;
}

/** Hand the waiting questions to the caller (useSim queues them for the model). */
export function takeAsks(s: SimState): { state: SimState; asks: Ask[] } {
  if (!s.asks?.length) return { state: s, asks: [] };
  return { state: { ...s, asks: [] }, asks: s.asks };
}

/** Hand the values Output nodes showed to the caller (the run chat). */
export function takeOutputs(s: SimState): { state: SimState; outputs: Shown[] } {
  if (!s.outputs?.length) return { state: s, outputs: [] };
  return { state: { ...s, outputs: [] }, outputs: s.outputs };
}

/** The model started on this node's question: show it as running. */
export function started(s: SimState, node: string): SimState {
  const st = s.nodes[node];
  if (!st?.asking) return s;
  return { ...s, nodes: { ...s.nodes, [node]: { ...st, status: "run" } } };
}

/**
 * The model answered: pass the value the node received to `out` (null = pick at random), then ON on done.
 * Answers from an older run (other epoch) or for a node that is no longer asking are ignored.
 */
export function answer(s: SimState, wf: Workflow, node: string, out: string | null, epoch: number, rng: Rng): SimState {
  if (s.epoch !== epoch || !s.nodes[node]?.asking) return s;
  const r = new Run(s, wf, rng);
  const n = r.node(node);
  const st = r.ns(node);
  if (!n || n.kind !== "ai" || !st.asking) return s;
  const sigs = (n.out ?? []).filter((p) => p.type !== "bool");
  const port = sigs.find((p) => p.id === out) ?? (sigs.length ? pick(sigs, rng) : undefined);
  const v = st.input ?? null;
  st.asking = false;
  st.status = "done";
  r.carry = st.att;
  if (port) r.emit(n.id, port.id, v, false);
  if (n.out?.some((p) => p.id === "done")) r.emit(n.id, "done", true, true);
  if (st.queued) {
    const q = st.queued;
    st.queued = undefined;
    r.carry = q.att;
    r.ask(n, q.v);
  }
  return r.s;
}

/**
 * An LLM or Gen Image node's answer: send `text` on o1 (null = the model was off or failed: pass the received value on),
 * then ON on done. `att` (generated images) replaces what travels on; otherwise attachments keep travelling.
 * Stale answers are ignored.
 */
export function answerText(s: SimState, wf: Workflow, node: string, text: string | null, epoch: number, rng: Rng, att?: Att[]): SimState {
  if (s.epoch !== epoch || !s.nodes[node]?.asking) return s;
  const r = new Run(s, wf, rng);
  const n = r.node(node);
  const st = r.ns(node);
  if (!n || (n.kind !== "llm" && n.kind !== "image") || !st.asking) return s;
  st.asking = false;
  st.status = "done";
  r.carry = att ?? st.att;
  const out = (n.out ?? []).find((p) => p.type !== "bool");
  if (out) r.emit(n.id, out.id, text ?? st.input ?? null, false);
  if (n.out?.some((p) => p.id === "done")) r.emit(n.id, "done", true, true);
  if (st.queued) {
    const q = st.queued;
    st.queued = undefined;
    r.carry = q.att;
    r.ask(n, q.v);
  }
  return r.s;
}
