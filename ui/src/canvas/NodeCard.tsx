import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { addPort, patchNode, removeItems, useDoc } from "../model/doc";
import { KINDS, categoryOf, isLogic } from "../model/kinds";
import type { Port, Val, WNode } from "../model/types";
import { useSim } from "../sim/useSim";
import { useModel } from "../aimodel";
import { modelName, useLlm } from "../llm";
import { imageName, useImage } from "../image";
import { fireRun, useRunChat } from "../chat/run";
import { removeAiOption } from "../model/ai";
import { boardRows, D_ROW, WiringBoard } from "./DecisionBoard";
import { useStore, useT } from "../store";
import { Icon } from "../ui/Icon";
import { KindIcon } from "../ui/KindIcon";
import { useImageSrc } from "../panels/ImageGrid";

export type CardData = { n: WNode; touched: boolean };
export type CardNode = Node<CardData, "noth">;

const HEAD = 34;
const ROW = 22;
const show = (v: Val) => (v === true ? "ON" : v === false ? "OFF" : String(v));

function outLabel(n: WNode, p: Port, t: (k: string) => string): string {
  if (p.id === "else") return t("port.else");
  if (p.id === "done") return t("port.done");
  if (n.kind === "ai") return p.name || p.id;
  if (n.kind === "decision") {
    const when = (n.rules ?? []).filter((r) => r.out === p.id).flatMap((r) => r.when).map(show);
    return when.length ? when.join(" / ") : p.name ?? t("port.out");
  }
  if (n.kind === "task" && n.mode === "match" && p.when?.length) return p.when.map(show).join(" / ");
  if (p.value !== undefined) return `→ ${show(p.value)}`;
  return p.name ?? (p.type === "bool" ? "ON/OFF" : t("port.out"));
}

function inLabel(p: Port, t: (k: string) => string): string {
  if (p.id === "en") return t("port.enable");
  if (p.id === "on") return t("port.open");
  return p.name ?? (p.type === "bool" ? "ON/OFF" : t("port.in"));
}

export const NodeCard = memo(function NodeCard({ id, data, selected }: NodeProps<CardNode>) {
  const t = useT();
  const { n } = data;
  const sim = useSim((s) => s.state.nodes[id]);
  const status = sim?.status ?? "idle";
  const lit = n.kind === "memory" ? sim?.mem : isLogic(n.kind) ? sim?.on : undefined;
  // enable / done always sit on top (older files may list them later).
  const top = (id: string) => (p: Port) => (p.id === id ? 0 : 1);
  const ins = [...(n.in ?? [])].sort((a, b) => top("en")(a) - top("en")(b));
  // Decision: "else" is always listed first.
  const outs = n.kind === "decision" ? [...(n.out ?? [])].sort((a, b) => (a.id === "else" ? -1 : b.id === "else" ? 1 : 0)) : [...(n.out ?? [])].sort((a, b) => top("done")(a) - top("done")(b));
  const rows = Math.max(ins.length, outs.length, 1);
  const def = KINDS[n.kind];
  const small = n.kind !== "task" && n.kind !== "decision";
  const edit = useDoc((s) => s.edit);
  const openMenu = useStore((s) => s.openMenu);
  const modelReady = useModel((s) => s.installed && s.on);
  const modelInstalled = useModel((s) => s.installed);
  const llmReady = useLlm((s) => s.on && s.installed.length > 0);
  const llmCat = useLlm((s) => s.catalog);
  const imgReady = useImage((s) => s.on && s.installed.length > 0);
  const imgCat = useImage((s) => s.catalog);
  const imgInstalled = useImage((s) => s.installed);

  const portMenu = (e: React.MouseEvent, p: Port) => {
    e.preventDefault();
    e.stopPropagation();
    // Decisions AI answers: yes/no are fixed; router options keep at least two.
    if (n.kind === "ai" && p.type === "sig" && p.id !== "i1") {
      if (n.ai?.mode === "choice") openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("port.remove"), onClick: () => edit((w) => removeAiOption(w, id, p.id)) }] });
      return;
    }
    openMenu({ x: e.clientX, y: e.clientY, items: [{ label: t("port.remove"), onClick: () => edit((w) => removeItems(w, [`${id}.${p.id}`])) }] });
  };

  const handle = (p: Port, side: "in" | "out", i: number, top = HEAD + i * ROW + ROW / 2) => (
    <Handle
      key={`${side}-${p.id}`}
      id={p.id}
      type={side === "in" ? "target" : "source"}
      position={side === "in" ? Position.Left : Position.Right}
      className={`port t-${p.type}`}
      style={{ top }}
      onContextMenu={(e) => portMenu(e, p)}
    />
  );

  const cls = ["node", `k-${n.kind}`, `cat-${categoryOf(n.kind)}`, `s-${status}`, small ? "small" : "", selected ? "selected" : "", lit ? "lit" : "", data.touched ? "touched" : ""].join(" ");
  const simAct = (e: React.MouseEvent) => {
    e.stopPropagation();
    const wf = useDoc.getState().wf;
    if (n.kind === "run") fireRun(id);
    else useSim.getState().reset(wf);
  };

  // Task / decision: a control row on top (enable ← | → done), one row per input, then the wiring board.
  // Every handle's y comes from the same row constants as the rows it sits next to.
  const boxed = n.kind === "task" || n.kind === "decision";
  const ctlIns = ins.filter((p) => p.id === "en");
  const ctlOuts = outs.filter((p) => p.id === "done");
  const sigIns = ins.filter((p) => p.id !== "en");
  const sigOuts = outs.filter((p) => p.id !== "done");
  const ctlRows = ctlIns.length || ctlOuts.length ? 1 : 0;
  const inRows = Math.max(1, sigIns.length);
  const boardTop = HEAD + ctlRows * ROW + inRows * ROW;
  const bodyRows = boardRows(n, sigOuts);
  const match = n.mode === "match";
  const at = (i: number) => boardTop + i * D_ROW + D_ROW / 2;

  if (boxed) {
    return (
      <div className={cls} style={{ minHeight: boardTop + bodyRows * D_ROW + 30 }}>
        <div className="head">
          <KindIcon kind={n.kind} />
          <span className="title">{n.title || t(`kind.${n.kind}`)}</span>
          <span className="id">{id}</span>
        </div>
        {ctlRows > 0 && (
          <div className="prow ctl">
            <span className="pin">{ctlIns.length ? t("port.enable") : ""}</span>
            <span className="pout">{ctlOuts.length ? t("port.done") : ""}</span>
          </div>
        )}
        {Array.from({ length: inRows }, (_, i) => (
          <div className="prow" key={i}>
            <span className="pin">{sigIns[i] ? sigIns[i].name ?? t("port.in") : ""}</span>
            {i === 0 && (n.kind === "task" ? (
              <button className={`modechip nodrag${match ? " on" : ""}`} title={t(match ? "mode.matchHint" : "mode.allHint")}
                onClick={(e) => { e.stopPropagation(); edit((w) => patchNode(w, id, { mode: match ? "all" : "match" })); }}>
                {t(match ? "mode.match" : "mode.all")} ⇄
              </button>
            ) : <span className="pout muted">{t("board.hint")}</span>)}
          </div>
        ))}
        <WiringBoard n={n} outs={sigOuts} t={t} />
        {ctlIns.map((p) => handle(p, "in", 0, HEAD + ROW / 2))}
        {ctlOuts.map((p) => handle(p, "out", 0, HEAD + ROW / 2))}
        {sigIns.map((p, i) => handle(p, "in", i, HEAD + ctlRows * ROW + i * ROW + ROW / 2))}
        {sigOuts.map((p, i) => handle(p, "out", i, at(i)))}
        {(def.addIn || def.addOut) && (
          <div className="adders nodrag">
            {def.addIn ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "in")); }} title={t("port.addIn")}>＋ {t("port.in")}</button> : <span />}
            {def.addOut ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "out")); }} title={t("port.addOut")}>{t("port.out")} ＋</button> : <span />}
          </div>
        )}
      </div>
    );
  }

  const ai = n.kind === "ai";
  const out = n.kind === "output";
  const shownImg = sim?.shown?.att?.find((a) => a.kind === "image");
  const llmN = n.kind === "llm";
  const imgN = n.kind === "image";
  return (
    <div className={cls} style={{ minHeight: HEAD + rows * ROW + 8 + (ai || llmN || imgN ? 26 : 0) + (out ? 40 : 0) }}>
      <div className="head">
        <KindIcon kind={n.kind} />
        <span className="title">{n.title || t(`kind.${n.kind}`)}</span>
        <span className="id">{id}</span>
        {n.kind === "run" && (
          <button className="chatbtn nodrag" onClick={(e) => { e.stopPropagation(); useRunChat.getState().open(id); }} title={t("chat.openInChat")}><Icon name="chat" size={13} /></button>
        )}
        {(n.kind === "run" || n.kind === "stop") && (
          <button className={`simbtn nodrag ${n.kind}`} onClick={simAct} title={t(n.kind === "run" ? "sim.run" : "sim.stop")}>
            {n.kind === "run" ? "▶" : "■"}
          </button>
        )}
        {ai && <span className="aimode">{t(n.ai?.mode === "choice" ? "ai.router" : "ai.truefalse")}</span>}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div className="prow" key={i}>
          <span className="pin">{ins[i] ? inLabel(ins[i], t) : ""}</span>
          <span className="pout">{outs[i] ? outLabel(n, outs[i], t) : ""}</span>
        </div>
      ))}
      {imgN && (
        <div className="aiq" title={n.do}>
          {(!imgReady || (n.image?.model && !imgInstalled.includes(n.image.model))) && <span className="aibadge">{t(imgReady ? "llm.notInstalled" : "image.notReady")}</span>}
          <span className="llm-model">{n.image?.model ? imageName(imgCat, n.image.model) : t("llm.noModel")}</span>
          <span className="img-spec">{n.image?.ratio} · {n.image?.quality === "4k" ? "4K" : n.image?.quality === "2k" ? "2K" : n.image?.quality}{(n.image?.count ?? 1) > 1 ? ` · ×${n.image?.count}` : ""}</span>
          {n.do || <span className="muted">{t("llm.noInstruction")}</span>}
        </div>
      )}
      {llmN && (
        <div className="aiq" title={n.do}>
          {!llmReady && <span className="aibadge">{t("llm.notReady")}</span>}
          <span className="llm-model">{n.llm?.model ? modelName(llmCat, n.llm.model) : t("llm.noModel")}</span>
          {n.do || <span className="muted">{t("llm.noInstruction")}</span>}
        </div>
      )}
      {out && (
        <div className="outval" title={sim?.shown ? show(sim.shown.v ?? "") : undefined}>
          {sim?.shown ? <>
            <span className="outv">{sim.shown.v === null ? "—" : show(sim.shown.v)}</span>
            <span className="outn">×{sim.shown.n}</span>
          </> : <span className="muted">{t("output.empty")}</span>}
        </div>
      )}
      {out && shownImg && (
        <div className="outimg"><OutThumb a={shownImg} n={sim?.shown?.att?.filter((a) => a.kind === "image").length ?? 1} /></div>
      )}
      {ai && (
        <div className="aiq" title={n.ai?.question}>
          {!modelReady && <span className="aibadge">{t(modelInstalled ? "ai.modelOff" : "ai.noModel")}</span>}
          {n.ai?.question || <span className="muted">{t("ai.noQuestion")}</span>}
        </div>
      )}
      {ins.map((p, i) => handle(p, "in", i))}
      {outs.map((p, i) => handle(p, "out", i))}
      {(def.addIn || def.addOut) && !ai && (
        <div className="adders nodrag">
          {def.addIn ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "in")); }} title={t("port.addIn")}>＋ {t("port.in")}</button> : <span />}
          {def.addOut ? <button onClick={(e) => { e.stopPropagation(); edit((w) => addPort(w, id, "out")); }} title={t("port.addOut")}>{t("port.out")} ＋</button> : <span />}
        </div>
      )}
    </div>
  );
});

/** An Output node that received images shows the first one small. */
function OutThumb({ a, n }: { a: import("../model/llm").Att; n: number }) {
  const src = useImageSrc(a);
  return (
    <>
      {src ? <img className="img-thumb" src={src} alt={a.name} /> : <span className="muted">{a.name}</span>}
      {n > 1 && <span className="outn">×{n}</span>}
    </>
  );
}
