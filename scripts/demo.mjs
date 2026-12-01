// Drives noth-mcp like an AI would: builds a small workflow in the file NOTH has open.
// Usage: node scripts/demo.mjs [path-to-noth-mcp.exe]
import { spawn } from "node:child_process";
import readline from "node:readline";

const exe = process.argv[2] ?? "target/debug/noth-mcp.exe";
const p = spawn(exe, [], { stdio: ["pipe", "pipe", "inherit"] });
const rl = readline.createInterface({ input: p.stdout });
let id = 0;
const waiting = new Map();
rl.on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
const req = (method, params) => new Promise((r) => { waiting.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const call = async (name, args) => {
  const r = await req("tools/call", { name, arguments: args });
  const text = r.result.content[0].text;
  console.log(name, r.result.isError ? "ERR" : "ok", text.slice(0, 160));
  return JSON.parse(text);
};

await req("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
await call("file", { op: "cur" });
await call("put", {
  nodes: [
    { ref: "go", kind: "run", title: "Start", pos: [0, 0] },
    { ref: "build", title: "Build", do: "Run `cargo build --release`. Report ok or fail.", mode: "match", after: ["go"],
      out: [{ id: "o1", type: "sig", when: ["ok"] }, { id: "o2", type: "sig", when: ["fail"] }, { id: "done", type: "bool" }] },
    { ref: "test", title: "Test", do: "Run the test suite." },
    { ref: "fix", title: "Fix build", do: "Read the error, fix it." },
    { ref: "ship", kind: "decision", title: "Ship?", rules: [{ when: ["yes", true], out: "o1", send: "release" }] },
    { ref: "rel", title: "Release", do: "Tag and publish." },
    { ref: "end", kind: "stop" },
  ],
  edges: [
    { from: ["build", "o1"], to: ["test", "i1"] },
    { from: ["build", "o2"], to: ["fix", "i1"] },
    { from: ["fix", "o1"], to: ["build", "i1"], color: "#ff9f2e" },
    { from: ["test", "o1"], to: ["ship", "i1"] },
    { from: ["ship", "o1"], to: ["rel", "i1"] },
    { from: ["ship", "else"], to: ["end", "i1"] },
    { from: ["rel", "o1"], to: ["end", "i1"] },
  ],
});
const s = await call("get", { as: "steps" });
console.log("\n" + s.steps);
p.stdin.end();
