import { describe, expect, it } from "vitest";
import { clampWidth } from "./rcwidth";

describe("run chat width", () => {
  it("keeps a usable width", () => {
    expect(clampWidth(100, 1600)).toBe(300);
    expect(clampWidth(500, 1600)).toBe(500);
  });
  it("leaves room for the canvas", () => {
    expect(clampWidth(1500, 1600)).toBe(1240);
    expect(clampWidth(900, 500)).toBe(300);
  });
});
