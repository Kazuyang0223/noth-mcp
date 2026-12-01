import { describe, expect, it } from "vitest";
import { edgePath, insertIndex } from "./path";

describe("edge path", () => {
  it("no via gives single cubic", () => {
    const d = edgePath([0, 0], [200, 50], []);
    expect(d.startsWith("M 0 0")).toBe(true);
    expect(d.match(/C/g)?.length).toBe(1);
    expect(d.endsWith("200 50")).toBe(true);
  });

  it("via points are passed through", () => {
    const d = edgePath([0, 0], [300, 0], [[100, 80], [200, -40]]);
    expect(d.match(/C/g)?.length).toBe(3);
    expect(d).toContain(" 100 80");
    expect(d).toContain(" 200 -40");
  });

  it("insert index picks the nearest segment", () => {
    const pts: [number, number][] = [[0, 0], [100, 0], [100, 100], [200, 100]];
    expect(insertIndex(pts, [50, 5])).toBe(0);
    expect(insertIndex(pts, [95, 50])).toBe(1);
    expect(insertIndex(pts, [150, 104])).toBe(2);
  });
});
