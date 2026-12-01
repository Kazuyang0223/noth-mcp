import type { XY } from "../model/types";

const r = (n: number) => Math.round(n * 10) / 10;

/** Smooth path from an output (right side) to an input (left side) through the via points. */
export function edgePath(src: XY, dst: XY, via: XY[]): string {
  const pts = [src, ...via, dst];
  let d = `M ${r(src[0])} ${r(src[1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const c = Math.max(40, Math.abs(x1 - x0) / 2);
    d += ` C ${r(x0 + c)} ${r(y0)}, ${r(x1 - c)} ${r(y1)}, ${r(x1)} ${r(y1)}`;
  }
  return d;
}

function segDist(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Where a new via point at `p` goes: index of the nearest segment of [src, ...via, dst]. */
export function insertIndex(points: XY[], p: XY): number {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = segDist(p, points[i], points[i + 1]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
