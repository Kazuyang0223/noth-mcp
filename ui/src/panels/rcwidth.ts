// The run chat's width: dragged by its left edge, remembered on this PC.
const KEY = "noth.runchat.width";
export const RC_DEFAULT = 380;

/** At least 300px; at most the window minus 360px for the canvas. */
export function clampWidth(w: number, viewport: number): number {
  return Math.round(Math.max(300, Math.min(w, viewport - 360)));
}

export function loadWidth(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n > 0 ? n : RC_DEFAULT;
  } catch {
    return RC_DEFAULT;
  }
}

export function saveWidth(w: number) {
  try { localStorage.setItem(KEY, String(w)); } catch { /* not kept */ }
}
