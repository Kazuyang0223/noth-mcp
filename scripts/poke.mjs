// One-off: send a single MCP tool call. Usage: node scripts/poke.mjs <exe> <project> <tool> '<json args>'
import { spawn } from "node:child_process";
import readline from "node:readline";

const [exe, project, tool, args] = process.argv.slice(2);
const p = spawn(exe, [], { stdio: ["pipe", "pipe", "inherit"] });
const rl = readline.createInterface({ input: p.stdout });
const out = [];
rl.on("line", (l) => { out.push(JSON.parse(l)); if (out.length === 3) { console.log(out[2].result.content[0].text); p.stdin.end(); } });
const send = (id, method, params) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
send(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {} });
send(2, "tools/call", { name: "proj", arguments: { op: "use", name: project } });
send(3, "tools/call", { name: tool, arguments: JSON.parse(args) });
