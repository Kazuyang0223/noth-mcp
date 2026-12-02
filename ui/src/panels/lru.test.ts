import { describe, expect, it } from "vitest";
import { remember } from "./lru";

describe("image cache", () => {
  it("keeps only the most recent entries", () => {
    const m = new Map<string, string>();
    for (let i = 0; i < 5; i++) remember(m, `k${i}`, `v${i}`, 3);
    expect([...m.keys()]).toEqual(["k2", "k3", "k4"]);
    remember(m, "k2", "v2", 3); // used again: now the newest
    remember(m, "k5", "v5", 3);
    expect([...m.keys()]).toEqual(["k4", "k2", "k5"]);
  });
});
