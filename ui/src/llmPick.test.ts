import { describe, expect, it } from "vitest";
import { backendChoices, pct } from "./llmPick";

describe("Add-model screen helpers", () => {
  it("no VRAM: no GPU choice", () => {
    expect(backendChoices(null, [{ name: "NVIDIA GeForce RTX 4070", vendor: "nvidia", vram_gb: 12 }])).toEqual([]);
  });
  it("NVIDIA: CUDA first, Vulkan too", () => {
    expect(backendChoices(12, [{ name: "NVIDIA GeForce RTX 4070", vendor: "nvidia", vram_gb: 12 }])).toEqual(["cuda", "vulkan"]);
  });
  it("other or unknown GPU: Vulkan only", () => {
    expect(backendChoices(8, [{ name: "AMD Radeon RX 7600", vendor: "amd", vram_gb: 8 }])).toEqual(["vulkan"]);
    expect(backendChoices(8, [])).toEqual(["vulkan"]);
  });
  it("pct", () => {
    expect(pct({ done: 1, total: 4 })).toBe(25);
    expect(pct({ done: 0, total: 0 })).toBe(0);
  });
});
