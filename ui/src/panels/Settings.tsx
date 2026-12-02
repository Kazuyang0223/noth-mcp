import { useEffect, useState } from "react";
import { api } from "../api";
import { useModel } from "../aimodel";
import { modelName, useLlm } from "../llm";
import { imageName, useImage } from "../image";
import type { Backend } from "../llmPick";
import { useStore, useT } from "../store";
import { Segmented, Switch } from "../ui/Switch";
import type { Lang } from "../i18n";

export function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  const setPanel = useStore((s) => s.setPanel);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [setPanel]);
  return (
    <div className="modal-back" onPointerDown={() => setPanel(null)}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()}>
        <header style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
          <h3>{title}</h3>
          <span className="spacer" />
          <button className="icon-btn" onClick={() => setPanel(null)} aria-label={t("common.close")}>✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Settings() {
  const t = useT();
  const s = useStore((x) => x.settings);
  const setSettings = useStore((x) => x.setSettings);
  const setPanel = useStore((x) => x.setPanel);
  return (
    <Modal title={t("settings.title")}>
      <div className="group">
        <div className="row">
          <div className="grow">{t("settings.anim")}<small>{t("settings.animHint")}</small></div>
          <Switch on={s.anim} onChange={(anim) => setSettings({ anim })} label={t("settings.anim")} />
        </div>
      </div>
      <div className="group">
        <div className="row">
          <div className="grow">{t("settings.lang")}</div>
          <Segmented<Lang> value={s.lang} onChange={(lang) => setSettings({ lang })}
            options={[{ v: "en", label: "English" }, { v: "ja", label: "日本語" }, { v: "zh", label: "中文" }]} />
        </div>
      </div>
      <ModelRow />
      <LlmRows />
      <ImageRows />
      <div className="group">
        <div className="row list-row click" style={{ borderRadius: 0 }} onClick={() => setPanel("mcp")}>
          <div className="grow">{t("settings.mcp")}<small>{t("settings.mcpHint")}</small></div>
          <span style={{ color: "var(--muted)" }}>›</span>
        </div>
      </div>
    </Modal>
  );
}

/** Remove the downloaded Decisions model (only shown when it is installed). */
function ModelRow() {
  const t = useT();
  const m = useModel();
  if (!m.installed) return null;
  const remove = async () => {
    if ((await useStore.getState().confirm(t("model.confirmRemove"))) === "yes") await m.remove();
  };
  return (
    <div className="group">
      <div className="row">
        <div className="grow">Decisions model<small>{t("model.removeHint")}</small></div>
        <button className="btn" onClick={remove}>{t("model.remove")}</button>
      </div>
    </div>
  );
}

/** Installed image models (remove each) and the Gen Image switch. */
function ImageRows() {
  const t = useT();
  const im = useImage();
  if (!im.installed.length) return null;
  const remove = async (id: string) => {
    if ((await useStore.getState().confirm(t("llm.confirmRemove", { name: imageName(im.catalog, id) }))) === "yes") await im.remove(id);
  };
  return (
    <div className="group">
      <div className="row">
        <div className="grow">{t("kind.image")}<small>{t("image.onHint")}</small></div>
        <Switch on={im.on} onChange={(v) => im.setOn(v)} label={t("kind.image")} />
      </div>
      {im.installed.map((id) => (
        <div className="row" key={id}>
          <div className="grow">{imageName(im.catalog, id)}<small>{t("kind.image")}</small></div>
          <button className="btn" onClick={() => remove(id)}>{t("model.remove")}</button>
        </div>
      ))}
    </div>
  );
}

/** Installed Local LLMs (remove each) and the GPU runtime. */
function LlmRows() {
  const t = useT();
  const l = useLlm();
  if (!l.installed.length) return null;
  const remove = async (id: string) => {
    if ((await useStore.getState().confirm(t("llm.confirmRemove", { name: modelName(l.catalog, id) }))) === "yes") await l.remove(id);
  };
  return (
    <div className="group">
      {l.installed.map((id) => (
        <div className="row" key={id}>
          <div className="grow">{modelName(l.catalog, id)}<small>Local LLM</small></div>
          <button className="btn" onClick={() => remove(id)}>{t("model.remove")}</button>
        </div>
      ))}
      <div className="row">
        <div className="grow">{t("llm.backend")}<small>{t("llm.backendHint")}</small></div>
        <Segmented<Backend> value={l.backend} onChange={(b) => l.setBackend(b)}
          options={[{ v: "cpu", label: "CPU" }, { v: "vulkan", label: "Vulkan" }, { v: "cuda", label: "CUDA" }]} />
      </div>
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "6px 0 14px" }}>
      <div className="code" style={{ flex: 1 }}>{text}</div>
      <button className="btn" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>
        {done ? t("mcp.copied") : t("mcp.copy")}
      </button>
    </div>
  );
}

export function McpSetup() {
  const t = useT();
  const [path, setPath] = useState("");
  useEffect(() => { api.mcpPath().then(setPath).catch(() => setPath("noth-mcp.exe")); }, []);
  const desktop = JSON.stringify({ mcpServers: { noth: { command: path } } }, null, 2);
  return (
    <Modal title={t("mcp.title")}>
      <p className="hint" style={{ fontSize: 12, marginTop: 0 }}>{t("mcp.intro")}</p>
      <div className="hint">{t("mcp.path")}</div>
      <Copy text={path} />
      <div className="hint">{t("mcp.claudeCode")}</div>
      <Copy text={`claude mcp add noth -- "${path}"`} />
      <div className="hint">{t("mcp.claudeDesktop")}</div>
      <Copy text={desktop} />
    </Modal>
  );
}
