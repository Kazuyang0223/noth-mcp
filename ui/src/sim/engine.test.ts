import { describe, expect, it } from "vitest";
import { addNode, addPort, connect, patchNode } from "../model/doc";
import type { Kind, PortRef, Workflow, WNode } from "../model/types";
import { advance, answer, answerText, EDGE_MS, fire, idle, init, started, takeAsks, takeOutputs, TASK_MS, type SimState } from "./engine";

const rng0 = () => 0;
const rng9 = () => 0.99;

/** Build a workflow: nodes get ids n1..nN in order. */
function wf(kinds: Kind[], links: [string, string][] = [], patch: Record<string, Partial<WNode>> = {}): Workflow {
  let w: Workflow = { noth: 2, name: "t", nodes: [], edges: [] };
  for (const k of kinds) w = addNode(w, k, [0, 0]);
  for (const [id, p] of Object.entries(patch)) w = patchNode(w, id, p);
  for (const [a, b] of links) w = connect(w, a.split(".") as PortRef, b.split(".") as PortRef);
  return w;
}

function run(s: SimState, w: Workflow, ms: number, rng = rng0) {
  for (let t = 0; t < ms; t += 50) s = advance(s, w, 50, 1, rng);
  return s;
}

const st = (s: SimState, id: string) => s.nodes[id].status;

describe("sim engine", () => {
  it("run→task→task completes in order with timing", () => {
    const w = wf(["run", "task", "task"], [["n1.o1", "n2.i1"], ["n2.o1", "n3.i1"]]);
    let s = fire(init(w), w, "n1", rng0);
    s = run(s, w, EDGE_MS + 100);
    expect(st(s, "n2")).toBe("run");
    expect(st(s, "n3")).toBe("idle");
    s = run(s, w, TASK_MS + EDGE_MS);
    expect(st(s, "n2")).toBe("done");
    expect(st(s, "n3")).toBe("run");
    s = run(s, w, TASK_MS);
    expect(st(s, "n3")).toBe("done");
    expect(idle(s)).toBe(true);
  });

  it("all mode sends to every output", () => {
    let w = wf(["run", "task", "task", "task"]);
    w = addPort(w, "n2", "out"); // o2
    w = connect(w, ["n1", "o1"], ["n2", "i1"]);
    w = connect(w, ["n2", "o1"], ["n3", "i1"]);
    w = connect(w, ["n2", "o2"], ["n4", "i1"]);
    let s = fire(init(w), w, "n1", rng0);
    s = run(s, w, EDGE_MS * 2 + TASK_MS + 100);
    expect(st(s, "n3")).toBe("run");
    expect(st(s, "n4")).toBe("run");
  });

  it("match mode routes by value", () => {
    let w = wf(["run", "task", "task", "task"], [], { n1: { value: "fail" }, n2: { mode: "match" } });
    w = addPort(w, "n2", "out");
    w = patchNode(w, "n2", { out: w.nodes[1].out!.map((p) => (p.id === "o1" ? { ...p, when: ["ok"] } : p.id === "o2" ? { ...p, when: ["FAIL"] } : p)) });
    w = connect(w, ["n1", "o1"], ["n2", "i1"]);
    w = connect(w, ["n2", "o1"], ["n3", "i1"]);
    w = connect(w, ["n2", "o2"], ["n4", "i1"]);
    let s = fire(init(w), w, "n1", rng9);
    s = run(s, w, EDGE_MS * 2 + TASK_MS + 100, rng9);
    expect(st(s, "n3")).toBe("idle");
    expect(st(s, "n4")).toBe("run");
  });

  it("match with null input uses rng", () => {
    const build = () => {
      let w = wf(["run", "task", "task", "task"], [], { n2: { mode: "match" } });
      w = addPort(w, "n2", "out");
      w = connect(w, ["n1", "o1"], ["n2", "i1"]);
      w = connect(w, ["n2", "o1"], ["n3", "i1"]);
      return connect(w, ["n2", "o2"], ["n4", "i1"]);
    };
    const w = build();
    const t = EDGE_MS * 2 + TASK_MS + 100;
    const a = run(fire(init(w), w, "n1", rng0), w, t, rng0);
    expect([st(a, "n3"), st(a, "n4")]).toEqual(["run", "idle"]);
    const b = run(fire(init(w), w, "n1", rng9), w, t, rng9);
    expect([st(b, "n3"), st(b, "n4")]).toEqual(["idle", "run"]);
  });

  it("decision rules and else", () => {
    const make = (v: string) => {
      let w = wf(["run", "decision", "task", "task"], [], {
        n1: { value: v },
        n2: { rules: [{ when: [true, "Yes"], out: "o1", send: "fluffy" }] },
      });
      w = connect(w, ["n1", "o1"], ["n2", "i1"]);
      w = connect(w, ["n2", "o1"], ["n3", "i1"]);
      return connect(w, ["n2", "else"], ["n4", "i1"]);
    };
    const t = EDGE_MS * 2 + 100;
    const yes = make("yes");
    const a = run(fire(init(yes), yes, "n1", rng0), yes, t);
    expect([st(a, "n3"), st(a, "n4")]).toEqual(["run", "idle"]);
    expect(a.nodes.n3.input).toBe("fluffy");
    const no = make("nope");
    const b = run(fire(init(no), no, "n1", rng0), no, t);
    expect([st(b, "n3"), st(b, "n4")]).toEqual(["idle", "run"]);
  });

  it("sig and waits for all inputs", () => {
    const w = wf(["run", "run", "and", "task"], [["n1.o1", "n3.i1"], ["n2.o1", "n3.i2"], ["n3.o1", "n4.i1"]]);
    let s = fire(init(w), w, "n1", rng0);
    s = run(s, w, EDGE_MS * 3);
    expect(st(s, "n4")).toBe("idle");
    s = fire(s, w, "n2", rng0);
    s = run(s, w, EDGE_MS * 2 + 100);
    expect(st(s, "n4")).toBe("run");
  });

  it("bool and of two simultaneous pulses fires, staggered does not", () => {
    const build = () =>
      wf(["run", "run", "and", "memory"], [["n1.o1", "n3.i1"], ["n2.o1", "n3.i2"], ["n3.o1", "n4.i1"]], {
        n1: { out: [{ id: "o1", type: "bool" }] },
        n2: { out: [{ id: "o1", type: "bool" }] },
      });
    const w = build();
    let s = fire(fire(init(w), w, "n1", rng0), w, "n2", rng0);
    s = run(s, w, EDGE_MS * 3);
    expect(s.nodes.n4.mem).toBe(true);
    let t = fire(init(w), w, "n1", rng0);
    t = run(t, w, 300);
    t = fire(t, w, "n2", rng0);
    t = run(t, w, EDGE_MS * 3);
    expect(t.nodes.n4.mem).toBe(false);
  });

  it("memory gates a pulse through and", () => {
    // n1 (bool pulse) toggles memory n3 ON; later n2 pulse AND memory → n5 task enable stays, n6 memory flips.
    const w = wf(["run", "run", "memory", "and", "memory"], [["n1.o1", "n3.i1"], ["n3.o1", "n4.i1"], ["n2.o1", "n4.i2"], ["n4.o1", "n5.i1"]], {
      n1: { out: [{ id: "o1", type: "bool" }] },
      n2: { out: [{ id: "o1", type: "bool" }] },
    });
    let s = fire(init(w), w, "n2", rng0);
    s = run(s, w, EDGE_MS * 3);
    expect(s.nodes.n5.mem).toBe(false); // memory OFF: pulse blocked
    s = fire(s, w, "n1", rng0);
    s = run(s, w, EDGE_MS * 3);
    expect(s.nodes.n3.mem).toBe(true);
    s = fire(s, w, "n2", rng0);
    s = run(s, w, EDGE_MS * 3);
    expect(s.nodes.n5.mem).toBe(true); // memory ON: pulse passes
  });

  it("memory toggles on each ON", () => {
    const w = wf(["run", "memory"], [["n1.o1", "n2.i1"]], { n1: { out: [{ id: "o1", type: "bool" }] } });
    let s = init(w);
    for (const want of [true, false, true]) {
      s = run(fire(s, w, "n1", rng0), w, EDGE_MS + 100);
      expect(s.nodes.n2.mem).toBe(want);
    }
  });

  it("not inverts level", () => {
    const w = wf(["run", "memory", "not", "memory"], [["n1.o1", "n2.i1"], ["n2.o1", "n3.i1"], ["n3.o1", "n4.i1"]], {
      n1: { out: [{ id: "o1", type: "bool" }] },
    });
    // memory n2 goes ON → not → OFF → memory n4 ignores OFF
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS * 3 + 100);
    expect(s.nodes.n3.on).toBe(false);
    expect(s.nodes.n4.mem).toBe(false);
    // memory n2 goes OFF → not → ON → memory n4 toggles ON
    s = run(fire(s, w, "n1", rng0), w, EDGE_MS * 3 + 100);
    expect(s.nodes.n3.on).toBe(true);
    expect(s.nodes.n4.mem).toBe(true);
  });

  it("xor/nor/nand/xnor truth tables", () => {
    const table: Record<string, boolean[]> = { xor: [false, true, true, false], nor: [true, false, false, false], nand: [true, true, true, false], xnor: [true, false, false, true] };
    for (const [k, want] of Object.entries(table)) {
      [[false, false], [true, false], [false, true], [true, true]].forEach(([a, b], i) => {
        // two memories feed the gate; flip the ones that should be ON
        const w = wf(["run", "run", "memory", "memory", k as Kind], [["n1.o1", "n3.i1"], ["n2.o1", "n4.i1"], ["n3.o1", "n5.i1"], ["n4.o1", "n5.i2"]], {
          n1: { out: [{ id: "o1", type: "bool" }] },
          n2: { out: [{ id: "o1", type: "bool" }] },
        });
        let s = init(w);
        if (a) s = fire(s, w, "n1", rng0);
        if (b) s = fire(s, w, "n2", rng0);
        // with nothing fired, poke a memory twice to make the gate evaluate (ON then OFF)
        if (!a && !b) { s = fire(s, w, "n1", rng0); s = run(s, w, EDGE_MS + 50); s = fire(s, w, "n1", rng0); }
        s = run(s, w, EDGE_MS * 3);
        expect(s.nodes.n5.on, `${k}(${a},${b})`).toBe(want[i]);
      });
    }
  });

  it("enable OFF drops arrivals and shows off", () => {
    const w = wf(["run", "run", "memory", "not", "task"], [["n2.o1", "n3.i1"], ["n3.o1", "n4.i1"], ["n4.o1", "n5.en"], ["n1.o1", "n5.i1"]], {
      n2: { out: [{ id: "o1", type: "bool" }] },
    });
    // memory ON → not → OFF → task disabled
    let s = run(fire(init(w), w, "n2", rng0), w, EDGE_MS * 3 + 100);
    expect(st(s, "n5")).toBe("off");
    s = run(fire(s, w, "n1", rng0), w, EDGE_MS + 100);
    expect(st(s, "n5")).toBe("off");
    // memory OFF → not → ON → enabled again
    s = run(fire(s, w, "n2", rng0), w, EDGE_MS * 3 + 100);
    expect(st(s, "n5")).toBe("idle");
    s = run(fire(s, w, "n1", rng0), w, EDGE_MS + 100);
    expect(st(s, "n5")).toBe("run");
  });

  it("stop resets", () => {
    const w = wf(["run", "task", "stop", "task"], [["n1.o1", "n2.i1"], ["n1.o1", "n4.i1"], ["n2.o1", "n3.i1"]]);
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(st(s, "n4")).toBe("run");
    s = run(s, w, TASK_MS + EDGE_MS);
    expect(s.stopped).toBe(true);
    expect(st(s, "n4")).toBe("idle");
    expect(idle(s)).toBe(true);
  });

  it("self-loop hits cap and halts", () => {
    let w = wf(["run", "or", "or"]);
    w = connect(w, ["n1", "o1"], ["n2", "i1"]);
    w = connect(w, ["n2", "o1"], ["n3", "i1"]);
    w = connect(w, ["n3", "o1"], ["n2", "i2"]);
    w = connect(w, ["n2", "o1"], ["n3", "i2"]);
    // fan-out doubles signals every hop → runaway
    let s = fire(init(w), w, "n1", rng0);
    s = run(s, w, 60_000);
    expect(s.halted).toBe("cap");
    const frozen = advance(s, w, 1000, 1, rng0);
    expect(frozen).toBe(s);
  });

  it("pulse converts value to ON", () => {
    const w = wf(["run", "pulse", "memory"], [["n1.o1", "n2.i1"], ["n2.o1", "n3.i1"]], { n1: { value: "anything" } });
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS * 2 + 100);
    expect(s.nodes.n3.mem).toBe(true);
  });

  it("speed scales time", () => {
    const w = wf(["run", "task"], [["n1.o1", "n2.i1"]]);
    let s = fire(init(w), w, "n1", rng0);
    s = advance(s, w, EDGE_MS / 4 + 10, 4, rng0);
    expect(st(s, "n2")).toBe("run");
  });

  it("deleting a running task does not hang", () => {
    const w = wf(["run", "task"], [["n1.o1", "n2.i1"]]);
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(st(s, "n2")).toBe("run");
    const gone: Workflow = { ...w, nodes: w.nodes.filter((n) => n.id !== "n2"), edges: [] };
    s = advance(s, gone, TASK_MS * 2, 1, rng0);
    expect(s.t).toBeGreaterThan(EDGE_MS + TASK_MS);
    expect(idle(s)).toBe(true);
  });

  it("gate holds the latest value and releases it on ON", () => {
    // n1 sends "a" then n2 sends "b" into the gate; n3 (ON) opens it; the task gets "b"
    const w = wf(["run", "run", "run", "gate", "task"], [["n1.o1", "n4.i1"], ["n2.o1", "n4.i1"], ["n3.o1", "n4.on"], ["n4.o1", "n5.i1"]], {
      n1: { value: "a" }, n2: { value: "b" }, n3: { out: [{ id: "o1", type: "bool" }] },
    });
    let s = run(fire(fire(init(w), w, "n1", rng0), w, "n2", rng0), w, EDGE_MS * 3);
    expect(st(s, "n5")).toBe("idle");
    s = run(fire(s, w, "n3", rng0), w, EDGE_MS * 2 + 100);
    expect(st(s, "n5")).toBe("run");
    expect(s.nodes.n5.input).toBe("b");
  });

  it("gate output on an ON/OFF edge sends ON", () => {
    const w = wf(["run", "run", "gate", "memory"], [["n1.o1", "n3.i1"], ["n2.o1", "n3.on"], ["n3.o1", "n4.i1"]], {
      n1: { value: "hello" }, n2: { out: [{ id: "o1", type: "bool" }] },
    });
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    s = run(fire(s, w, "n2", rng0), w, EDGE_MS * 2 + 100);
    expect(s.nodes.n4.mem).toBe(true);
  });

  it("to-value sends its value on ON", () => {
    const w = wf(["run", "emit", "task"], [["n1.o1", "n2.i1"], ["n2.o1", "n3.i1"]], {
      n1: { out: [{ id: "o1", type: "bool" }] }, n2: { value: "fluffy" },
    });
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS * 2 + 100);
    expect(st(s, "n3")).toBe("run");
    expect(s.nodes.n3.input).toBe("fluffy");
  });

  it("a signal value counts as ON in logic, OFF values as OFF", () => {
    const make = (v: string) => wf(["run", "run", "memory", "and", "memory"], [["n2.o1", "n3.i1"], ["n3.o1", "n4.i1"], ["n1.o1", "n4.i2"], ["n4.o1", "n5.i1"]], {
      n1: { value: v }, n2: { out: [{ id: "o1", type: "bool" }] },
    });
    for (const [v, want] of [["go", true], ["OFF", false]] as const) {
      const w = make(v);
      let s = run(fire(init(w), w, "n2", rng0), w, EDGE_MS * 3); // memory n3 ON (level)
      s = run(fire(s, w, "n1", rng0), w, EDGE_MS * 3);
      expect(s.nodes.n5.mem, v).toBe(want);
    }
  });

  it("not accepts a signal input", () => {
    const w = wf(["run", "not"], [["n1.o1", "n2.i1"]], { n1: { value: "OFF" } });
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(s.nodes.n2.on).toBe(true);
  });

  it("decision sends the output port value when the rule has none", () => {
    let w = wf(["run", "decision", "task"], [], { n1: { value: "A" } });
    w = patchNode(w, "n2", { rules: [{ when: ["A"], out: "o1" }], out: w.nodes[1].out!.map((p) => (p.id === "o1" ? { ...p, value: "one" } : p)) });
    w = connect(w, ["n1", "o1"], ["n2", "i1"]);
    w = connect(w, ["n2", "o1"], ["n3", "i1"]);
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS * 2 + 100);
    expect(s.nodes.n3.input).toBe("one");
  });

  it("decision: enable OFF drops values, done sends ON after routing", () => {
    const w = wf(["run", "run", "decision", "memory", "task"], [["n1.o1", "n3.i1"], ["n3.done", "n4.i1"], ["n2.o1", "n3.en"], ["n3.o1", "n5.i1"]], {
      n1: { value: "A" }, n2: { out: [{ id: "o1", type: "bool" }] },
      n3: { rules: [{ when: ["A"], out: "o1" }] },
    });
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS * 2 + 100);
    expect(st(s, "n5")).toBe("run");
    expect(s.nodes.n4.mem).toBe(true); // done pulse toggled the memory
    // a pulse on enable is ON → stays enabled; an OFF level disables: use not on a memory instead
    const w2 = wf(["run", "run", "memory", "not", "decision", "task"], [["n2.o1", "n3.i1"], ["n3.o1", "n4.i1"], ["n4.o1", "n5.en"], ["n1.o1", "n5.i1"], ["n5.o1", "n6.i1"]], {
      n1: { value: "A" }, n2: { out: [{ id: "o1", type: "bool" }] }, n5: { rules: [{ when: ["A"], out: "o1" }] },
    });
    let t = run(fire(init(w2), w2, "n2", rng0), w2, EDGE_MS * 3 + 100); // memory ON → not → OFF → decision disabled
    expect(st(t, "n5")).toBe("off");
    t = run(fire(t, w2, "n1", rng0), w2, EDGE_MS * 2 + 100);
    expect(st(t, "n6")).toBe("idle");
  });
});

describe("sim: Decisions AI", () => {
  // run → ai → (true: task n3, false: task n4)
  const aw = () => wf(["run", "ai", "task", "task"], [["n1.o1", "n2.i1"], ["n2.true", "n3.i1"], ["n2.false", "n4.i1"]], { n1: { value: "hello" } });

  it("a value arriving asks the model and waits", () => {
    const w = aw();
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(st(s, "n2")).toBe("wait");
    expect(s.asks).toEqual([{ node: "n2", value: "hello", epoch: s.epoch, kind: "ai" }]);
    expect(idle(s)).toBe(false);
  });

  it("answer forwards the received value to the picked output and pulses done", () => {
    const w = aw();
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    s = takeAsks(s).state;
    s = started(s, "n2");
    expect(st(s, "n2")).toBe("run");
    s = answer(s, w, "n2", "false", s.epoch, rng0);
    expect(st(s, "n2")).toBe("done");
    s = run(s, w, EDGE_MS + 100);
    expect(st(s, "n4")).toBe("run");
    expect(s.nodes.n4.input).toBe("hello");
    expect(st(s, "n3")).toBe("idle");
  });

  it("answer with no output picks at random", () => {
    const w = aw();
    let s = takeAsks(run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100)).state;
    s = run(answer(s, w, "n2", null, s.epoch, rng0), w, EDGE_MS + 100);
    expect(st(s, "n3")).toBe("run");
  });

  it("an answer from before a reset is ignored", () => {
    const w = aw();
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    const old = s.epoch;
    const r = init(w);
    expect(r.epoch).not.toBe(old);
    const after = answer(r, w, "n2", "true", old, rng0);
    expect(after.flights).toEqual([]);
    expect(st(after, "n2")).toBe("idle");
  });

  it("a second value queues until the first is answered", () => {
    const w = aw();
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    s = takeAsks(s).state;
    s = run(fire(s, w, "n1", rng0), w, EDGE_MS + 100);
    expect(takeAsks(s).asks).toEqual([]);
    s = answer(s, w, "n2", "true", s.epoch, rng0);
    expect(takeAsks(s).asks.map((a) => a.node)).toEqual(["n2"]);
  });

  it("keeps waiting across workflow edits", () => {
    const w = aw();
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    const s2 = advance(s, { ...w, name: "edited" }, 50, 1, rng0);
    expect(st(s2, "n2")).toBe("wait");
  });
});

describe("sim: Output node", () => {
  it("shows the latest value and counts arrivals; outputs are collected in order", () => {
    const w = wf(["run", "output"], [["n1.o1", "n2.i1"]], { n1: { value: "hi" } });
    let s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(s.nodes.n2.shown).toEqual({ v: "hi", n: 1 });
    s = run(fire(s, w, "n1", rng0), w, EDGE_MS + 100);
    expect(s.nodes.n2.shown).toEqual({ v: "hi", n: 2 });
    const t = takeOutputs(s);
    expect(t.outputs.map((o) => [o.node, o.value])).toEqual([["n2", "hi"], ["n2", "hi"]]);
    expect(takeOutputs(t.state).outputs).toEqual([]);
    expect(init(w).nodes.n2.shown).toBeUndefined();
  });
});

describe("sim: LLM node and attachments", () => {
  // run → llm → task
  const lw = () => wf(["run", "llm", "task"], [["n1.o1", "n2.i1"], ["n2.o1", "n3.i1"]], { n1: { value: "hello" } });
  const att = [{ name: "a.txt", kind: "text" as const, text: "file body" }];

  it("a value arriving at an LLM node asks, with its attachments", () => {
    const w = lw();
    const s = run(fire(init(w), w, "n1", rng0, { text: "msg", att }), w, EDGE_MS + 100);
    expect(st(s, "n2")).toBe("wait");
    expect(s.asks).toEqual([{ node: "n2", value: "msg", epoch: s.epoch, kind: "llm", att }]);
  });

  it("answerText sends the answer on and pulses done; attachments keep travelling", () => {
    const w = lw();
    let s = takeAsks(run(fire(init(w), w, "n1", rng0, { text: "msg", att }), w, EDGE_MS + 100)).state;
    s = answerText(s, w, "n2", "summary", s.epoch, rng0);
    expect(st(s, "n2")).toBe("done");
    s = run(s, w, EDGE_MS + 100);
    expect(s.nodes.n3.input).toBe("summary");
    expect(s.nodes.n3.att).toEqual(att);
  });

  it("no answer (model off or failed) passes the value on", () => {
    const w = lw();
    let s = takeAsks(run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100)).state;
    s = run(answerText(s, w, "n2", null, s.epoch, rng0), w, EDGE_MS + 100);
    expect(s.nodes.n3.input).toBe("hello");
  });

  it("Decisions AI asks are tagged ai", () => {
    const w = wf(["run", "ai"], [["n1.o1", "n2.i1"]], { n1: { value: "x" } });
    const s = run(fire(init(w), w, "n1", rng0), w, EDGE_MS + 100);
    expect(s.asks[0].kind).toBe("ai");
  });
});
