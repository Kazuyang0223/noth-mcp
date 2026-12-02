import { describe, expect, it } from "vitest";
import { menuKind } from "./editmenu";

describe("right-click edit menu", () => {
  it("text boxes get cut / copy / paste", () => {
    expect(menuKind({ tag: "TEXTAREA" }, "")).toBe("field");
    expect(menuKind({ tag: "INPUT", type: "text" }, "")).toBe("field");
    expect(menuKind({ tag: "INPUT", type: "number" }, "")).toBe("field");
  });
  it("selected chat text gets copy", () => {
    expect(menuKind({ tag: "DIV" }, "hello")).toBe("text");
  });
  it("nothing selected, or a switch/checkbox: no edit menu (the canvas keeps its own)", () => {
    expect(menuKind({ tag: "DIV" }, "")).toBeNull();
    expect(menuKind({ tag: "INPUT", type: "checkbox" }, "")).toBeNull();
    expect(menuKind({ tag: "TEXTAREA", disabled: true }, "")).toBeNull();
  });
});
