// Drives noth-mcp like an AI would, to see the app update live.
// Usage: node scripts/demo.mjs [path-to-noth-mcp.exe] [project]
import { spawn } from "node:child_process";
import readline from "node:readline";

const exe = process.argv[2] ?? "target/debug/noth-mcp.exe";
const project = process.argv[3] ?? "demo";
const p = spawn(exe, [], { stdio: ["pipe", "pipe", "inherit"] });
const rl = readline.createInterface({ input: p.stdout });
let id = 0;
const waiting = new Map();
rl.on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
const req = (method, params) => new Promise((r) => { waiting.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const call = async (name, args) => {
  const r = await req("tools/call", { name, arguments: args });
  const text = r.result.content[0].text;
  console.log(name, r.result.isError ? "ERR" : "ok", text.slice(0, 120));
  return JSON.parse(text);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await req("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
const ls = await call("proj", { op: "ls" });
await call("proj", ls.some((x) => x.id === project) ? { op: "use", name: project } : { op: "new", name: project });
await call("put", { nodes: [
  { ref: "p", title: "Plan login feature", body: "Scope: email + password" },
  { ref: "d", k: "branch", title: "Auth method?", after: ["p"] },
  { ref: "j", title: "JWT tokens", after: ["d"] },
  { ref: "s", title: "Server sessions", after: ["d"] },
  { ref: "o", k: "or", after: ["j", "s"] },
  { ref: "i", title: "Implement API", after: ["o"] },
  { ref: "u", title: "Implement UI", after: ["o"] },
  { ref: "t", title: "Write tests", after: ["o"] },
  { ref: "g", k: "and", after: ["i", "u", "t"] },
  { ref: "r", title: "Release", after: ["g"] },
] });
await call("commit", { m: "Initial plan" });
await sleep(800);
await call("set", { id: "n1", s: "run", pct: 40 });
await sleep(1200);
await call("set", { id: "n1", s: "done", result: "Plan approved" });
await sleep(800);
await call("pick", { id: "n2", to: "n3" });
await sleep(800);
await call("set", { items: [{ id: "n6", s: "run", pct: 60 }, { id: "n7", s: "done" }] });
await call("set", { id: "n8", s: "err", err: "2 tests failing" });
await call("put", { nodes: [{ ref: "x", title: "Fix flaky test", after: ["n8"] }] });
await call("ask", { id: "n6", q: "Use refresh tokens?" });
p.stdin.end();
