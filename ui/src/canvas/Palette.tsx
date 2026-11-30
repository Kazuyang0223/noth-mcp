import { useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { api } from "../api";
import { useStore, useT } from "../store";
import type { NodeKind } from "../types";
import { nodeSize } from "./layout";

const ITEMS: { k: NodeKind; glyph: string }[] = [
  { k: "task", glyph: "▭" },
  { k: "branch", glyph: "◇" },
  { k: "and", glyph: "∧" },
  { k: "or", glyph: "∨" },
];

/**
 * Drag a node type onto the canvas. Uses pointer events rather than HTML5 drag-and-drop,
 * because the Tauri window handles native file drops (which disables HTML5 DnD on Windows).
 */
export function Palette() {
  const t = useT();
  const { screenToFlowPosition } = useReactFlow();
  const pid = useStore((s) => s.pid);
  const run = useStore((s) => s.run);
  const [drag, setDrag] = useState<{ k: NodeKind; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => setDrag((d) => d && { ...d, x: e.clientX, y: e.clientY });
    const up = (e: PointerEvent) => {
      const k = drag.k;
      setDrag(null);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!pid || !el?.closest(".react-flow") || el.closest(".palette")) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const { w, h } = nodeSize({ k });
      const title = k === "task" ? t("new.task") : k === "branch" ? t("new.branch") : "";
      run(api.put(pid, { nodes: [{ k, title, pos: [Math.round(p.x - w / 2), Math.round(p.y - h / 2)] }] }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag?.k, pid]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="palette">
        {ITEMS.map((it) => (
          <div
            key={it.k}
            className="item"
            onPointerDown={(e) => { e.preventDefault(); setDrag({ k: it.k, x: e.clientX, y: e.clientY }); }}
          >
            <span className="glyph">{it.glyph}</span>
            {t(`palette.${it.k}`)}
          </div>
        ))}
      </div>
      {drag && <div className="ghost" style={{ left: drag.x, top: drag.y }}>{t(`palette.${drag.k}`)}</div>}
    </>
  );
}
