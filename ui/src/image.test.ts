import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: unknown[][] = [];
vi.mock("./api", () => ({
  api: {
    imageStatus: vi.fn(async () => ({ on: true, installed: ["flux2-klein-4b"], runtime_ready: true, upscaler_ready: false, installing: null })),
    imageCatalog: vi.fn(async () => [{ id: "flux2-klein-4b", name: "FLUX.2 klein 4B", download_gb: 4.9, mem_gb: 6, installed: true, fit: "fast", recommended: true, negative: false, max_px: 2_100_000 }]),
    imageInstall: vi.fn(async (...a: unknown[]) => { calls.push(a); }),
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

import { imageName, isImageEvent, useImage } from "./image";

describe("image models store", () => {
  beforeEach(() => { calls.length = 0; });

  it("refresh loads what is installed and the catalog", async () => {
    await useImage.getState().refresh();
    const s = useImage.getState();
    expect(s.installed).toEqual(["flux2-klein-4b"]);
    expect(imageName(s.catalog, "flux2-klein-4b")).toBe("FLUX.2 klein 4B");
    expect(s.upscaler_ready).toBe(false);
  });

  it("install passes the model, the runtime and the VRAM", async () => {
    await useImage.getState().install("z-image-turbo", "cuda", 12);
    expect(calls[0]).toEqual(["z-image-turbo", "cuda", 12]);
    expect(useImage.getState().installing?.what).toBe("image:z-image-turbo");
  });

  it("download events for image models are told apart from LLM ones", () => {
    expect(isImageEvent("image:flux2-klein-4b")).toBe(true);
    expect(isImageEvent("image:upscaler")).toBe(true);
    expect(isImageEvent("qwen3.5-4b")).toBe(false);
  });
});
