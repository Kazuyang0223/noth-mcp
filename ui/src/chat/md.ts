// A small Markdown reader for chat replies: headings, lists, code blocks, **bold** and `code`. No HTML is ever produced.
export type Span = { t: "text" | "b" | "code"; v: string };
export type Block =
  | { t: "p"; v: string }
  | { t: "h"; v: string }
  | { t: "pre"; v: string; lang?: string; name?: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] };

export function inline(s: string): Span[] {
  const out: Span[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let at = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > at) out.push({ t: "text", v: s.slice(at, m.index) });
    out.push(m[1] !== undefined ? { t: "b", v: m[1] } : { t: "code", v: m[2] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ t: "text", v: s.slice(at) });
  return out;
}

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim().startsWith("```")) {
      // The fence may name the language and a file: ```python main.py
      const [lang, name] = l.trim().slice(3).trim().split(/\s+/);
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith("```"); i++) code.push(lines[i]);
      out.push({ t: "pre", v: code.join("\n"), ...(lang ? { lang } : {}), ...(name ? { name } : {}) });
      continue;
    }
    const h = /^#{1,4}\s+(.*)$/.exec(l);
    const ul = /^\s*[-*]\s+(.*)$/.exec(l);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(l);
    const last = out.at(-1);
    if (h) out.push({ t: "h", v: h[1] });
    else if (ul) last?.t === "ul" ? last.items.push(ul[1]) : out.push({ t: "ul", items: [ul[1]] });
    else if (ol) last?.t === "ol" ? last.items.push(ol[1]) : out.push({ t: "ol", items: [ol[1]] });
    else if (!l.trim()) continue;
    else if (last?.t === "p" && lines[i - 1]?.trim()) last.v += `\n${l}`;
    else out.push({ t: "p", v: l });
  }
  return out;
}
