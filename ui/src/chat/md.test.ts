import { describe, expect, it } from "vitest";
import { blocks, inline } from "./md";

describe("chat markdown", () => {
  it("splits bold and code spans", () => {
    expect(inline("a **b** and `c`")).toEqual([{ t: "text", v: "a " }, { t: "b", v: "b" }, { t: "text", v: " and " }, { t: "code", v: "c" }]);
  });
  it("groups lists, headings, code blocks and paragraphs", () => {
    const b = blocks("# Title\nIntro line\n- one\n- **two**\n1. first\n2. second\n```\nx = 1\n```\nEnd");
    expect(b.map((x) => x.t)).toEqual(["h", "p", "ul", "ol", "pre", "p"]);
    expect(b[2]).toMatchObject({ items: ["one", "**two**"] });
    expect(b[4]).toMatchObject({ v: "x = 1" });
  });
});
