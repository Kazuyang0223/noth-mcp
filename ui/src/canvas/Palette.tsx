import { useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { addNode, useDoc } from "../model/doc";
import type { Kind } from "../model/types";
import { useT } from "../store";
import { GLYPH } from "./NodeCard";

const GROUPS: { key: string; kinds: Kind[] }[] = [
  { key: "flow", kinds: ["run", "task", "decision", "stop"] },
  { key: "logic", kinds: ["and", "or", "not", "xor", "nor", "nand", "xnor"] },
  { key: "signal", kinds: ["gate", "pulse", "emit", "memory"] },
];

/**
 * Drag a node kind onto the canvas. Uses pointer events rather than HTML5 drag-and-drop,
 * because the Tauri window handles native file drops (which disables HTML5 DnD on Windows).
 */
export function Palette() {
  const t = useT();
  const { screenToFlowPosition } = useReactFlow();
  const edit = useDoc((s) => s.edit);
  const [drag, setDrag] = useState<{ k: Kind; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => setDrag((d) => d && { ...d, x: e.clientX, y: e.clientY });
    const up = (e: PointerEvent) => {
      const k = drag.k;
      setDrag(null);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el?.closest(".react-flow") || el.closest(".palette")) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      edit((w) => addNode(w, k, [p.x - 60, p.y - 20]));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag?.k]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="palette">
        {GROUPS.map((g) => (
          <div key={g.key} className="pgroup">
            <div className="plabel">{t(`palette.${g.key}`)}</div>
            {g.kinds.map((k) => (
              <div key={k} className={`item k-${k}`}
                onPointerDown={(e) => { e.preventDefault(); setDrag({ k, x: e.clientX, y: e.clientY }); }}>
                <span className="glyph">{GLYPH[k]}</span>
                {t(`kind.${k}`)}
              </div>
            ))}
          </div>
        ))}
      </div>
      {drag && <div className="ghost" style={{ left: drag.x, top: drag.y }}>{GLYPH[drag.k]} {t(`kind.${drag.k}`)}</div>}
    </>
  );
}
