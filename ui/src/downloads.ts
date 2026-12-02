// The one download that runs at a time (Decisions model, a Local LLM, a Gen Image model or the upscaler), for the card at the bottom right.
export interface Dl { what: string; done: number; total: number }

type Named = { id: string; name: string };

/** The name shown for a download event's `what`. */
export function downloadName(what: string, llm: Named[], img: Named[], t: (k: string) => string): string {
  if (what === "decisions") return "Decisions model";
  if (what === "image:upscaler") return t("image.upscaler");
  if (what.startsWith("image:")) {
    const id = what.slice("image:".length);
    return img.find((c) => c.id === id)?.name ?? id;
  }
  return llm.find((c) => c.id === what)?.name ?? what;
}

/** Whichever download is running (the app runs one at a time). */
export function currentDownload(decisions: { done: number; total: number } | null, llm: Dl | null, image: Dl | null): Dl | null {
  if (decisions) return { what: "decisions", ...decisions };
  return image ?? llm ?? null;
}
