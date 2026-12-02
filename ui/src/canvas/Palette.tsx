import { useEffect, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { addFrame, addNode, refitFrames, useDoc } from "../model/doc";
import { estimateSize } from "./size";
import type { Kind } from "../model/types";
import { useT } from "../store";
import { useModel } from "../aimodel";
import { useLlm } from "../llm";
import { useImage } from "../image";
import { patchNode } from "../model/doc";
import { KindIcon } from "../ui/KindIcon";
import { GROUPS } from "../model/kinds";

type Item = Kind | "frame";

/**
 * Drag a node kind onto the canvas. Uses pointer events rather than HTML5 drag-and-drop,
 * because the Tauri window handles native file drops (which disables HTML5 DnD on Windows).
 */
export function Palette() {
  const t = useT();
  const { screenToFlowPosition } = useReactFlow();
  const edit = useDoc((s) => s.edit);
  const installed = useModel((s) => s.installed);
  const llms = useLlm((s) => s.installed);
  const imgs = useImage((s) => s.installed);
  // Local AI: Decisions AI / LLM nodes are offered once their models are installed.
  const groups = GROUPS.map((g) => (g.key === "ai"
    ? { ...g, kinds: [...(installed ? ["ai"] : []), ...(llms.length ? ["llm"] : []), ...(imgs.length ? ["image"] : [])] as Item[] }
    : g)).filter((g) => g.kinds.length);
  const [drag, setDrag] = useState<{ k: Item; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => setDrag((d) => d && { ...d, x: e.clientX, y: e.clientY });
    const up = (e: PointerEvent) => {
      const k = drag.k;
      setDrag(null);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el?.closest(".react-flow") || el.closest(".palette")) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      if (k === "frame") edit((w) => refitFrames(addFrame(w, [p.x - 40, p.y - 20]), estimateSize));
      else edit((w) => {
        const next = addNode(w, k, [p.x - 60, p.y - 20]);
        const id = next.nodes[next.nodes.length - 1].id;
        const first = useLlm.getState().installed[0];
        if (k === "image") {
          const img = useImage.getState().installed[0];
          return img ? patchNode(next, id, { image: { ...next.nodes[next.nodes.length - 1].image!, model: img } }) : next;
        }
        return k === "llm" && first ? patchNode(next, id, { llm: { model: first } }) : next;
      });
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
        {groups.map((g) => (
          <div key={g.key} className={`pgroup cat-${g.key}`}>
            <div className="plabel">{t(`palette.${g.key}`)}</div>
            {g.kinds.map((k) => (
              <div key={k} className={`item k-${k}`}
                onPointerDown={(e) => { e.preventDefault(); setDrag({ k, x: e.clientX, y: e.clientY }); }}>
                <KindIcon kind={k} size={20} />
                {t(`kind.${k}`)}
              </div>
            ))}
          </div>
        ))}
      </div>
      {drag && <div className="ghost" style={{ left: drag.x, top: drag.y }}><KindIcon kind={drag.k} size={20} /> {t(`kind.${drag.k}`)}</div>}
    </>
  );
}
