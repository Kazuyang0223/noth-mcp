import { useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { useStore, useT } from "../store";
import { Menu, type MenuItem } from "./Menu";
import { Switch } from "./Switch";

export function TitleBar() {
  const t = useT();
  const s = useStore();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const drift = s.view?.drift ?? 0;

  const newProject = async () => {
    const name = window.prompt(t("proj.namePrompt"), "");
    if (!name?.trim()) return;
    const m = await s.run(api.createProject(name.trim()));
    if (m) { await s.refreshProjects(); await s.open(m.id); }
  };
  const doImport = async () => {
    const path = await openDialog({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
    if (typeof path !== "string") return;
    const m = await s.run(api.importFrom(path));
    if (m) { s.toast(t("toast.imported")); await s.refreshProjects(); await s.open(m.id); }
  };
  const doExport = async () => {
    if (!s.pid) return;
    const path = await saveDialog({ defaultPath: `${s.pid}.noth.json`, filters: [{ name: "JSON", extensions: ["json"] }] });
    if (!path) return;
    if ((await s.run(api.exportTo(s.pid, path))) !== undefined) s.toast(t("toast.exported"));
  };
  const items: MenuItem[] = [
    { label: t("menu.newProject"), onClick: newProject },
    { label: t("menu.import"), onClick: doImport },
    { label: t("menu.export"), onClick: doExport },
    "sep",
    { label: t("menu.mcp"), onClick: () => s.setPanel("mcp") },
  ];

  return (
    <div className="titlebar">
      <span className="brand">NOTH</span>
      <select className="select" value={s.pid ?? ""} onChange={(e) => s.run(s.open(e.target.value))}>
        {s.projects.length === 0 && <option value="">{t("proj.none")}</option>}
        {s.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <span className={`pill${drift ? "" : " zero"}`} title={t("hist.drift")}>{t("drift.count", { n: drift })}</span>
      <span className="spacer" />
      <label className="label-row">
        {t("follow")}
        <Switch small on={s.settings.follow} onChange={(follow) => s.setSettings({ follow })} label={t("follow")} />
      </label>
      <button className={`icon-btn${s.panel === "history" ? " on" : ""}`} onClick={() => s.setPanel(s.panel === "history" ? null : "history")}>
        ⟲ {t("history")}
      </button>
      <button className="icon-btn" aria-label={t("more")} onClick={(e) => setMenu({ x: e.clientX - 150, y: e.clientY + 14 })}>⋯</button>
      <button className="icon-btn" aria-label={t("settings")} onClick={() => s.setPanel("settings")}>⚙</button>
      {menu && <Menu {...menu} items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}
