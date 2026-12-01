import { describe, expect, it } from "vitest";
import cases from "../../../schema/rule-cases.json";
import { canConnect, matches, normalize } from "./rules";
import type { Workflow, WEdge } from "./types";

describe("rules", () => {
  it("rule cases from schema", () => {
    for (const c of cases.cases) {
      const wf = { ...(cases.base as unknown as Workflow), edges: c.edges as unknown as WEdge[] };
      const r = canConnect(wf, c.from as [string, string], c.to as [string, string]);
      expect(r.ok, c.name + (r.ok ? "" : `: ${r.why}`)).toBe(c.ok);
      if (r.ok && "type" in c) expect(r.type, c.name).toBe(c.type);
    }
  });

  it("normalize", () => {
    expect(normalize(true)).toBe(normalize("on"));
    expect(normalize("TRUE")).toBe(normalize(true));
    expect(normalize(false)).toBe(normalize("Off"));
    expect(normalize(" Yes ")).toBe(normalize("yes"));
    expect(normalize(1)).toBe(normalize(1.0));
    expect(normalize("1")).toBe(normalize(1));
    expect(matches("a", "b")).toBe(false);
    expect(matches("ON", true)).toBe(true);
  });
});
