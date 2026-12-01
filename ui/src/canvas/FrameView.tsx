// A frame: a named, resizable area. Nodes that fit inside it belong to it (e.g. "Frontend").
// Only its title bar and border are interactive, so box selection still works inside it.
import { memo } from "react";
import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { patchFrame, refitFrames, useDoc } from "../model/doc";
import type { Frame } from "../model/types";
import { estimateSize } from "./size";

export type FrameData = { f: Frame };
export type FrameNode = Node<FrameData, "frame">;

export const FrameView = memo(function FrameView({ id, data, selected }: NodeProps<FrameNode>) {
  const f = data.f;
  const color = f.color ?? "#9b6bff";
  return (
    <div className={`frame${selected ? " selected" : ""}`} style={{ ["--fc" as string]: color }}>
      <NodeResizer isVisible={selected} minWidth={160} minHeight={100} color={color}
        onResizeEnd={(_, p) => useDoc.getState().edit((w) =>
          refitFrames(patchFrame(w, id, { pos: [Math.round(p.x), Math.round(p.y)], size: [Math.round(p.width), Math.round(p.height)] }), estimateSize))} />
      <div className="frame-title">
        <b>{f.name}</b>
        {f.note && <span className="frame-note">{f.note}</span>}
        <span className="frame-count">{f.nodes.length}</span>
      </div>
    </div>
  );
});
