import { describe, expect, it } from "vitest";
import { blocks } from "./md";
import { codeFiles, withQuote } from "./code";

describe("code from the AI becomes code files", () => {
  it("a fenced block keeps its language", () => {
    expect(blocks("Here:\n```python\nprint(1)\n```")).toEqual([{ t: "p", v: "Here:" }, { t: "pre", v: "print(1)", lang: "python" }]);
  });
  it("names come from the language, numbered in order", () => {
    const f = codeFiles("```python\na=1\n```\ntext\n```js\nb()\n```\n```\nplain\n```");
    expect(f.map((x) => x.name)).toEqual(["code-1.py", "code-2.js", "code-3.txt"]);
    expect(f[0]).toMatchObject({ lang: "python", text: "a=1", lines: 1 });
  });
  it("a file name the AI gave is used (on the fence or on the line before)", () => {
    expect(codeFiles("```ts src/app.ts\nx\n```")[0].name).toBe("app.ts");
    expect(codeFiles("**main.py**\n```python\nx\n```")[0].name).toBe("main.py");
    expect(codeFiles("`index.html`:\n```html\n<p>\n```")[0].name).toBe("index.html");
  });
  it("two files with the same name get a number", () => {
    expect(codeFiles("```ts a.ts\nx\n```\n```ts a.ts\ny\n```").map((x) => x.name)).toEqual(["a.ts", "a (2).ts"]);
  });
});

describe("reply to a message", () => {
  it("the quoted message goes before the new text", () => {
    expect(withQuote("Use a loop.", "Why?")).toBe("> Use a loop.\n\nWhy?");
    expect(withQuote("a\nb", "ok")).toBe("> a\n> b\n\nok");
  });
  it("no quote: the text alone", () => {
    expect(withQuote(undefined, "hi")).toBe("hi");
  });
  it("a long quote is cut", () => {
    expect(withQuote("x".repeat(3000), "ok").length).toBeLessThan(1700);
  });
});
