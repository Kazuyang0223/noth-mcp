// Copies the release MCP server next to the Tauri sidecar path with the target-triple suffix Tauri expects.
import { copyFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";

const triple = execSync("rustc -vV").toString().match(/host: (\S+)/)[1];
const ext = process.platform === "win32" ? ".exe" : "";
mkdirSync("src-tauri/binaries", { recursive: true });
copyFileSync(`target/release/noth-mcp${ext}`, `src-tauri/binaries/noth-mcp-${triple}${ext}`);
console.log(`sidecar: src-tauri/binaries/noth-mcp-${triple}${ext}`);
