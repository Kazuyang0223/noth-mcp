// Gen Image settings helpers (no React, no Tauri).
import type { ImageCfg } from "./types";

export const RATIOS = ["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9"] as const;
export const QUALITIES = ["720p", "1080p", "2k", "4k"] as const;
export const FORMATS = ["png", "jpg", "webp"] as const;
export const DEFAULT_IMAGE: ImageCfg = { model: "", ratio: "1:1", quality: "1080p", count: 1, format: "png" };

/** What a model can do: 2K only when it draws ≥ 3.6 MP natively; "Avoid" only when it uses a negative prompt. */
export function imageOptions(row: { max_px: number; negative: boolean } | undefined) {
  const qualities = QUALITIES.filter((q) => q !== "2k" || !row || row.max_px >= 3_600_000);
  return { qualities: [...qualities], avoid: !row || row.negative };
}

/** The settings actually sent: a quality the model cannot draw becomes 1080p; "Avoid" is dropped where unused. */
export function sendCfg(c: ImageCfg, row: { max_px: number; negative: boolean } | undefined): ImageCfg {
  const o = imageOptions(row);
  return { ...c, quality: o.qualities.includes(c.quality as never) ? c.quality : "1080p", negative: o.avoid ? c.negative : undefined };
}

/** With LLMs installed, image models must use the runtime the LLMs use (one shared GPU setting). */
export function imageBackends<B extends string>(choices: B[], llmBackend: B | "cpu", llmInstalled: boolean): B[] {
  if (!llmInstalled) return choices;
  return choices.includes(llmBackend as B) ? [llmBackend as B] : [];
}
