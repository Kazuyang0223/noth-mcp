import { useState } from "react";
import { useModel } from "../aimodel";
import { useLlm } from "../llm";
import { pct } from "../llmPick";
import { baseName, newFile, openFile, openPath, save, saveAs } from "../file";
import { useDoc } from "../model/doc";
import { SPEEDS, useSim } from "../sim/useSim";
import { useStore, useT } from "../store";
import { Menu, type MenuItem } from "./Menu";
import { Segmented, Switch } from "./Switch";

/** "Decisions model" next to Stop: Install → download % → ON/OFF switch. */
function ModelItem() {
  const t = useT();
  const m = useModel();
  const install = async () => {
    if ((await useStore.getState().confirm(t("model.confirmInstall"))) === "yes") await m.install();
  };
  return (
    <span className="model-item" title={t("model.hint")}>
      <span className="model-name">Decisions model</span>
      {m.progress ? (
        <>
          <span className="model-pct">{Math.floor((m.progress.done / Math.max(1, m.progress.total)) * 100)}%</span>
          <button className="icon-btn" onClick={() => m.cancel()} title={t("model.cancel")}>✕</button>
        </>
      ) : m.installed ? (
        <label className="label-row">
          <Switch small on={m.on} onChange={(v) => m.setOn(v)} label="Decisions model" />
          {m.on ? "ON" : "OFF"}
        </label>
      ) : (
        <button className="btn small" onClick={install}>{t("model.install")}</button>
      )}
    </span>
  );
}

/** "Local LLM" next to the Decisions model: Add model → download % → ON/OFF switch + ＋. */
function LlmItem() {
  const t = useT();
  const l = useLlm();
  const setPanel = useStore((s) => s.setPanel);
  return (
    <span className="model-item" title={t("llm.hint")}>
      <span className="model-name">Local LLM</span>
      {l.installing ? (
        <>
          <span className="model-pct">{pct(l.installing)}%</span>
          <button className="icon-btn" onClick={() => l.cancel()} title={t("model.cancel")}>✕</button>
        </>
      ) : l.installed.length ? (
        <>
          <label className="label-row">
            <Switch small on={l.on} onChange={(v) => l.setOn(v)} label="Local LLM" />
            {l.on ? "ON" : "OFF"}
          </label>
          <button className="icon-btn" title={t("llm.addMore")} onClick={() => setPanel("addModel")}>＋</button>
        </>
      ) : (
        <button className="btn small" onClick={() => setPanel("addModel")}>{t("llm.add")}</button>
      )}
    </span>
  );
}

export function TitleBar() {
  const t = useT();
  const path = useDoc((s) => s.path);
  const untitled = useDoc((s) => s.untitled);
  const dirty = useDoc((s) => s.dirty);
  const recent = useDoc((s) => s.recent);
  const name = useDoc((s) => s.wf.name);
  const setPanel = useStore((s) => s.setPanel);
  const speed = useSim((s) => s.speed);
  const repeat = useSim((s) => s.repeat);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const items: MenuItem[] = [
    { label: `${t("file.new")} Ctrl+N`, onClick: newFile },
    { label: `${t("file.open")} Ctrl+O`, onClick: openFile },
    "sep",
    { label: `${t("file.save")} Ctrl+S`, onClick: save },
    { label: `${t("file.saveAs")} Ctrl+Shift+S`, onClick: saveAs },
    "sep",
    { label: t("menu.mcp"), onClick: () => setPanel("mcp") },
  ];
  const current = untitled ? "" : path;
  const options = untitled ? recent : [path, ...recent.filter((p) => p.toLowerCase() !== path.toLowerCase())].slice(0, 5);

  return (
    <div className="titlebar">
      <span className="brand">NOTH</span>
      <button className="icon-btn" onClick={(e) => setMenu({ x: e.clientX - 10, y: e.clientY + 14 })}>{t("file.menu")} ▾</button>
      <select className="select" value={current} title={path} onChange={(e) => e.target.value && openPath(e.target.value)}>
        {untitled && <option value="">{name || t("file.untitled")}</option>}
        {options.map((p) => <option key={p} value={p} title={p}>{baseName(p)}</option>)}
      </select>
      {dirty && <span className="dirty" title={t("file.unsaved")}>●</span>}
      <span className="spacer" />
      <div className="simbar">
        <button className="icon-btn" title={t("sim.stopHint")} onClick={() => useSim.getState().reset(useDoc.getState().wf)}>■ {t("sim.stop")}</button>
        <ModelItem />
        <LlmItem />
        <Segmented value={String(speed)} onChange={(v) => useSim.getState().setSpeed(Number(v))}
          options={SPEEDS.map((s) => ({ v: String(s), label: `${s}×` }))} />
        <label className="label-row">
          {t("sim.repeat")}
          <Switch small on={repeat} onChange={(v) => useSim.getState().setRepeat(v)} label={t("sim.repeat")} />
        </label>
      </div>
      <button className="icon-btn" aria-label={t("settings")} onClick={() => setPanel("settings")}>⚙</button>
      {menu && <Menu {...menu} items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}
