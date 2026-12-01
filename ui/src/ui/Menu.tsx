import { useEffect } from "react";
import { createPortal } from "react-dom";

export type MenuItem = { label: string; onClick: () => void; color?: string } | "sep";

/** Small floating context menu; closes on any outside click or Escape. */
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  useEffect(() => {
    const close = () => onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => window.addEventListener("pointerdown", close), 0);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  const left = Math.min(x, window.innerWidth - 190);
  const top = Math.min(y, window.innerHeight - items.length * 32 - 12);
  // Portal to <body>: ancestors with backdrop-filter (the title bar) would otherwise trap this
  // fixed-position menu inside their own stacking context and the canvas would paint over it.
  return createPortal(
    <div className="menu" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      {items.map((it, i) =>
        it === "sep" ? <hr key={i} /> : (
          <button key={i} onClick={() => { it.onClick(); onClose(); }}>
            {it.color ? <><i className="swatch" style={{ background: it.color }} />{it.color}</> : it.label}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
