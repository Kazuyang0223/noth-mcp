import { describe, expect, it } from "vitest";
import { stepValue } from "./numstep";

describe("number steps (buttons on the left)", () => {
  it("adds or takes one step", () => {
    expect(stepValue("12", 1, 1)).toBe("13");
    expect(stepValue("12", -1, 1)).toBe("11");
  });
  it("stays inside min and max", () => {
    expect(stepValue("1", -1, 1, 1)).toBe("1");
    expect(stepValue("100", 1, 1, 1, 100)).toBe("100");
  });
  it("half steps do not drift", () => {
    expect(stepValue("3.5", 1, 0.5)).toBe("4");
    expect(stepValue("0.1", 1, 0.2)).toBe("0.3");
  });
  it("an empty box starts at the minimum", () => {
    expect(stepValue("", 1, 1, 1)).toBe("1");
    expect(stepValue("", -1, 0.5, 0)).toBe("0");
  });
});
