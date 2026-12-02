import { describe, expect, it } from "vitest";
import { currentDownload, downloadName } from "./downloads";

const t = (k: string) => `<${k}>`;
const llm = [{ id: "qwen3-8b", name: "Qwen3 8B" }];
const img = [{ id: "flux2-klein-4b", name: "FLUX.2 klein 4B" }];

describe("download card", () => {
  it("names each kind of download", () => {
    expect(downloadName("decisions", llm, img, t)).toBe("Decisions model");
    expect(downloadName("qwen3-8b", llm, img, t)).toBe("Qwen3 8B");
    expect(downloadName("image:flux2-klein-4b", llm, img, t)).toBe("FLUX.2 klein 4B");
    expect(downloadName("image:upscaler", llm, img, t)).toBe("<image.upscaler>");
  });
  it("shows whichever download is running (Gen Image included)", () => {
    const p = { what: "image:flux2-klein-4b", done: 5, total: 10 };
    expect(currentDownload(null, null, p)).toEqual(p);
    expect(currentDownload({ done: 1, total: 4 }, null, null)).toEqual({ what: "decisions", done: 1, total: 4 });
    expect(currentDownload(null, null, null)).toBeNull();
  });
});
