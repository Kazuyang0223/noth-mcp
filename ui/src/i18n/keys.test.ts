import { describe, expect, it } from "vitest";
import en from "./en.json";
import ja from "./ja.json";
import zh from "./zh.json";
import { translate } from "./index";

const flat = (o: Record<string, string>) => Object.keys(o).sort();

describe("i18n", () => {
  it("all_locales_have_same_keys", () => {
    expect(flat(ja)).toEqual(flat(en));
    expect(flat(zh)).toEqual(flat(en));
    for (const d of [en, ja, zh] as Record<string, string>[]) {
      for (const [k, v] of Object.entries(d)) expect(v.trim(), k).not.toBe("");
    }
  });

  it("translate_interpolates_and_falls_back", () => {
    expect(translate("ja", "status.done")).toBe((ja as Record<string, string>)["status.done"]);
    expect(translate("en", "drift.count", { n: 3 })).toContain("3");
    expect(translate("zh", "no.such.key")).toBe("no.such.key");
  });
});
