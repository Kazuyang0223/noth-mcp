/** One step up (dir 1) or down (-1) from the text in a number box, kept inside min/max; an empty box starts at min (or 0). */
export function stepValue(v: string, dir: 1 | -1, step: number, min?: number, max?: number): string {
  const n = Number(v);
  let x = v.trim() === "" || Number.isNaN(n) ? min ?? 0 : n + dir * step;
  if (min !== undefined) x = Math.max(min, x);
  if (max !== undefined) x = Math.min(max, x);
  const places = (String(step).split(".")[1] ?? "").length;
  return String(Number(x.toFixed(places)));
}
