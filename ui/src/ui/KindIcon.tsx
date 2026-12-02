// One drawn icon per node kind (16px grid, 1.5px line), shown in a small tinted badge colored by category.
import { categoryOf } from "../model/kinds";
import type { Kind } from "../model/types";

const DOT = (x: number) => `M${x - 1.4} 8a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0`;
const AND = (x: number) => `M${x} 3.5h4a4.5 4.5 0 0 1 0 9h-4z`;
const OR = (x: number) => `M${x} 3.5c4.2 0 6.6 1.6 8 4.5c-1.4 2.9-3.8 4.5-8 4.5c1.6-2.6 1.6-6.4 0-9z`;
const XBAR = (x: number) => `M${x} 3.5c1.6 2.6 1.6 6.4 0 9`;

const PATHS: Record<Kind | "frame", { d: string; fill?: boolean; dash?: boolean }> = {
  run: { d: "M5.5 3.8v8.4L12.2 8z", fill: true },
  stop: { d: "M4.5 4.5h7v7h-7z", fill: true },
  task: { d: "M3.5 3.5h9v9h-9z M5.8 8.1l1.6 1.6 3-3.2" },
  decision: { d: "M8 2.5v4.5 M8 7 4.5 10.5v3 M8 7l3.5 3.5v3" },
  output: { d: "M2.5 3.5h11v7.5h-11z M5.5 13.5h5" },
  ai: { d: "M8 2.2 13.8 8 8 13.8 2.2 8z M8 5.8v4.4 M5.8 8h4.4" },
  image: { d: "M2.5 3.5h11v9h-11z M2.5 10.5l3-3 2.5 2.5 2-2 3.5 3.5 M10.5 6.2a0.9 0.9 0 1 0 0.01 0" },
  llm: { d: "M8 2.5l1.3 3.6 3.7 1.3-3.7 1.3L8 12.3l-1.3-3.6L3 7.4l3.7-1.3z M12.5 11v3 M11 12.5h3" },
  and: { d: `${AND(3)} M11.5 8h2` },
  or: { d: `${OR(3)} M11 8h2.5` },
  not: { d: `M3 3.5v9l7-4.5z ${DOT(11.9)}` },
  xor: { d: `${OR(4.3)} ${XBAR(2.4)}` },
  nand: { d: `${AND(2)} ${DOT(12.9)}` },
  nor: { d: `${OR(2)} ${DOT(12.4)}` },
  xnor: { d: `${OR(3)} ${XBAR(1.3)} ${DOT(12.9)}` },
  gate: { d: "M2.5 8h3 M10.5 8h3 M5.5 4v8 M10.5 4v8" },
  pulse: { d: "M8 2.5v5 M5 4.6a4.6 4.6 0 1 0 6 0" },
  emit: { d: "M2.5 8h6.5 M6.5 5.5 9 8l-2.5 2.5 M11.5 3.5h2v9h-2" },
  memory: { d: "M4.5 4.5h7v7h-7z M6.5 2.5v2 M9.5 2.5v2 M6.5 11.5v2 M9.5 11.5v2 M2.5 6.5h2 M2.5 9.5h2 M11.5 6.5h2 M11.5 9.5h2" },
  frame: { d: "M3 3h10v10H3z", dash: true },
};

export function KindIcon({ kind, size = 22 }: { kind: Kind | "frame"; size?: number }) {
  const p = PATHS[kind] ?? PATHS.task;
  return (
    <span className={`kicon cat-${categoryOf(kind)} k-${kind}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 16 16" fill={p.fill ? "currentColor" : "none"} stroke="currentColor"
        strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={p.dash ? "2 2" : undefined}>
        <path d={p.d} />
      </svg>
    </span>
  );
}
