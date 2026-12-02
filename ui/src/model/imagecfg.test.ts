import { describe, expect, it } from "vitest";
import { newNode } from "./kinds";
import { categoryOf } from "./kinds";
import { imageOptions } from "./imagecfg";

describe("Gen Image node", () => {
  it("a new node has the default settings and the usual ports", () => {
    const n = newNode("image", "n1", [0, 0]);
    expect(n.image).toEqual({ model: "", ratio: "1:1", quality: "1080p", count: 1, format: "png" });
    expect(n.out!.map((p) => p.id)).toEqual(["done", "o1"]);
    expect(categoryOf("image")).toBe("ai");
  });

  it("2K and Avoid are offered only by models that support them", () => {
    const small = imageOptions({ max_px: 2_100_000, negative: false });
    expect(small.qualities).toEqual(["720p", "1080p", "4k"]);
    expect(small.avoid).toBe(false);
    const big = imageOptions({ max_px: 4_200_000, negative: true });
    expect(big.qualities).toEqual(["720p", "1080p", "2k", "4k"]);
    expect(big.avoid).toBe(true);
    // unknown model (not installed): show everything rather than hide settings
    expect(imageOptions(undefined).qualities).toHaveLength(4);
  });
});
