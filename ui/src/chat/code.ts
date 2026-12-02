// Code the AI writes becomes code files (view / download), and replies carry a quote of the message they answer.
import { blocks, type Block } from "./md";

export interface CodeFile { name: string; lang: string; text: string; lines: number; /** the block index of a line that only named the file (not shown again) */ nameLine?: number }

const EXT: Record<string, string> = {
  python: "py", py: "py", javascript: "js", js: "js", typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
  html: "html", css: "css", scss: "scss", json: "json", bash: "sh", sh: "sh", shell: "sh", zsh: "sh",
  powershell: "ps1", ps1: "ps1", pwsh: "ps1", bat: "bat", cmd: "bat", rust: "rs", rs: "rs", go: "go", java: "java",
  c: "c", h: "h", cpp: "cpp", "c++": "cpp", csharp: "cs", cs: "cs", sql: "sql", yaml: "yml", yml: "yml", toml: "toml",
  xml: "xml", markdown: "md", md: "md", ruby: "rb", rb: "rb", php: "php", kotlin: "kt", kt: "kt", swift: "swift",
  lua: "lua", r: "r", dart: "dart", vue: "vue", svelte: "svelte", dockerfile: "dockerfile", ini: "ini", csv: "csv",
};
export const extOf = (lang: string) => EXT[lang.toLowerCase()] ?? "txt";

const FILE = /^[\w.-]+\.[A-Za-z0-9]{1,8}$/;
const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** A file name written on its own line just before a code block: main.py, **main.py**, `main.py`: */
function hintFrom(prev: Block | undefined): string | undefined {
  if (prev?.t !== "p" && prev?.t !== "h") return undefined;
  const last = prev.v.split("\n").pop()!.trim().replace(/[:：]$/, "").replace(/^\*\*|\*\*$/g, "").replace(/^`|`$/g, "").trim();
  const name = base(last);
  return FILE.test(name) ? name : undefined;
}

/** The code files in parsed blocks, in order (one per code block). */
export function codeFilesOf(bs: Block[]): CodeFile[] {
  const out: CodeFile[] = [];
  const used = new Map<string, number>();
  bs.forEach((b, i) => {
    if (b.t !== "pre") return;
    const lang = b.lang ?? "";
    const fence = b.name && FILE.test(base(b.name)) ? base(b.name) : undefined;
    const hint = fence ? undefined : hintFrom(bs[i - 1]);
    const given = fence ?? hint;
    let name = given ?? `code-${out.length + 1}.${extOf(lang)}`;
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    if (n > 1) name = name.replace(/(\.[^.]+)?$/, (e) => ` (${n})${e}`);
    const prev = bs[i - 1];
    const only = hint !== undefined && (prev.t === "p" || prev.t === "h") && !prev.v.includes("\n");
    out.push({ name, lang, text: b.v, lines: b.v ? b.v.split("\n").length : 0, ...(only ? { nameLine: i - 1 } : {}) });
  });
  return out;
}

export const codeFiles = (text: string) => codeFilesOf(blocks(text));

const QUOTE_MAX = 1500;

/** The text sent for a reply: the quoted message first (as a Markdown quote), then the new text. */
export function withQuote(quote: string | undefined, text: string): string {
  if (!quote?.trim()) return text;
  const q = quote.trim().length > QUOTE_MAX ? `${quote.trim().slice(0, QUOTE_MAX)}…` : quote.trim();
  return `${q.split("\n").map((l) => `> ${l}`).join("\n")}\n\n${text}`;
}
