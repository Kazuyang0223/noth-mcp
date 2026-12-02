import { describe, expect, it } from "vitest";
import { llmMessages } from "./llm";
import type { WNode } from "./types";

const node: WNode = { id: "n2", kind: "llm", do: "Summarise in 3 bullets", llm: { model: "m" } };
const att = [
  { name: "a.txt", kind: "text" as const, text: "file body" },
  { name: "pic.png", kind: "image" as const, data_url: "data:image/png;base64,AAAA" },
];

describe("llmMessages", () => {
  it("puts the instructions, the value and text files in the prompt", () => {
    const m = llmMessages(node, "hello", att, true);
    expect(m[0].role).toBe("system");
    const user = m[1].content as { type: string; text?: string; image_url?: { url: string } }[];
    const text = user.filter((p) => p.type === "text").map((p) => p.text).join("\n");
    expect(text).toContain("Summarise in 3 bullets");
    expect(text).toContain("hello");
    expect(text).toContain("a.txt");
    expect(text).toContain("file body");
    expect(user.some((p) => p.type === "image_url" && p.image_url!.url.startsWith("data:image/png"))).toBe(true);
  });

  it("a model without vision gets only the image's name", () => {
    const m = llmMessages(node, "hello", att, false);
    const user = m[1].content as { type: string; text?: string }[];
    expect(user.every((p) => p.type === "text")).toBe(true);
    expect(user.map((p) => p.text).join("\n")).toContain("[image: pic.png]");
  });
});
