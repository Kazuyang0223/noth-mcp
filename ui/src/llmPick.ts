// Pure helpers for the Add-model screen.
export type Backend = "cpu" | "vulkan" | "cuda";
export interface Gpu { name: string; vendor: string; vram_gb: number | null }

/** GPU runtimes to offer. None without VRAM; CUDA (first) only when an NVIDIA GPU was found. */
export function backendChoices(vram: number | null, gpus: Gpu[]): Backend[] {
  if (vram === null) return [];
  return gpus.some((g) => g.vendor === "nvidia") ? ["cuda", "vulkan"] : ["vulkan"];
}

export const pct = (p: { done: number; total: number }) => (p.total > 0 ? Math.floor((p.done / p.total) * 100) : 0);
