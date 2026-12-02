import { describe, expect, it } from "vitest";
import { bulkTargets } from "./selection";

describe("right-click on a selection", () => {
  const sel = { nodes: ["n1", "n2", "f1"], edges: ["e1"] };
  it("deletes everything selected (edges first)", () => {
    expect(bulkTargets(sel)).toEqual(["e1", "n1", "n2", "f1"]);
  });
  it("a click on a selected node uses the whole selection", () => {
    expect(bulkTargets(sel, "n2")).toEqual(["e1", "n1", "n2", "f1"]);
  });
  it("a click outside the selection is not a bulk delete", () => {
    expect(bulkTargets(sel, "n9")).toBeNull();
  });
  it("one selected item is not a bulk delete", () => {
    expect(bulkTargets({ nodes: ["n1"], edges: [] }, "n1")).toBeNull();
  });
});
