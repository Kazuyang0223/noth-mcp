// "Add a model": the user enters RAM and VRAM (or none), picks Vulkan/CUDA, then a Local LLM or an image model that fits.
import { useEffect, useState } from "react";
import { api, type CatalogRow, type ImageRow } from "../api";
import { addModelTab, useImage } from "../image";
import { useLlm } from "../llm";
import { backendChoices, type Backend, type Gpu } from "../llmPick";
import { imageBackends } from "../model/imagecfg";
import { useStore, useT } from "../store";
import { Segmented } from "../ui/Switch";
import { Modal } from "./Settings";

export function AddModel() {
  const t = useT();
  const setPanel = useStore((s) => s.setPanel);
  const [ram, setRam] = useState("");
  const [vram, setVram] = useState("");
  const [noGpu, setNoGpu] = useState(false);
  const [gpus, setGpus] = useState<Gpu[]>([]);
  const [backend, setBackend] = useState<Backend>("cpu");
  /** The user chose the runtime themself: keep it while it is still offered. */
  const [chosen_, setChosen] = useState(false);
  const [kind, setKind] = useState<"llm" | "image">(() => { const k = addModelTab.kind; addModelTab.kind = "llm"; return k; });
  const [rows, setRows] = useState<(CatalogRow | ImageRow)[]>([]);
  const [pick, setPick] = useState<string | null>(null);

  // Pre-fill from this PC (the user can change it).
  useEffect(() => {
    api.sysInfo().then((s) => {
      if (s.ram_gb) setRam(String(Math.round(s.ram_gb)));
      setGpus(s.gpus);
      const best = [...s.gpus].sort((a, b) => (b.vram_gb ?? 0) - (a.vram_gb ?? 0))[0];
      if (best?.vram_gb) setVram(String(Math.round(best.vram_gb)));
      else setNoGpu(true);
    }).catch(() => setNoGpu(true));
  }, []);

  const ramN = Number(ram) || 0;
  const vramN = noGpu ? null : Number(vram) || 0;
  const llmBackend = useLlm((s) => s.backend);
  const llmInstalled = useLlm((s) => s.installed.length > 0);
  const all = backendChoices(vramN, gpus);
  // Image models share the GPU runtime with the LLMs: with LLMs installed, keep theirs.
  const locked = kind === "image" && llmInstalled;
  const choices = kind === "image" ? imageBackends(all, llmBackend, llmInstalled) : all;
  useEffect(() => {
    // Default to the first choice (CUDA on NVIDIA) until the user picks one.
    setBackend((b) => (choices.length ? (chosen_ && choices.includes(b) ? b : choices[0]) : "cpu"));
  }, [choices.join(), kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ramN) { setRows([]); return; }
    const load: Promise<(CatalogRow | ImageRow)[]> = kind === "llm" ? api.llmCatalog(ramN, vramN) : api.imageCatalog(ramN, vramN);
    load.then((r) => {
      setRows(r);
      setPick((p) => (p && r.find((x) => x.id === p && x.fit !== "toobig" && !x.installed) ? p : r.find((x) => x.recommended && !x.installed)?.id ?? null));
    }).catch(() => setRows([]));
  }, [ramN, vramN, kind]);

  const chosen = rows.find((r) => r.id === pick);
  const install = async () => {
    if (!chosen) return;
    if (kind === "image") {
      const bytes = await api.imageInstallSize(chosen.id, backend).catch(() => chosen.download_gb * 1_073_741_824);
      const size = Math.round((bytes / 1_073_741_824) * 10) / 10;
      const ok = await useStore.getState().confirm(t("image.confirmInstall", { name: chosen.name, size, mem: chosen.mem_gb }));
      if (ok !== "yes") return;
      setPanel(null);
      await useImage.getState().install(chosen.id, backend, vramN);
      return;
    }
    const ok = await useStore.getState().confirm(t("llm.confirmInstall", { name: chosen.name, size: chosen.download_gb, mem: chosen.mem_gb }));
    if (ok !== "yes") return;
    setPanel(null);
    await useLlm.getState().install(chosen.id, backend);
  };

  return (
    <Modal title={t(kind === "llm" ? "llm.addTitle" : "image.addTitle")}>
      <div style={{ marginBottom: 10 }}>
        <Segmented<"llm" | "image"> value={kind} onChange={(k) => { setKind(k); setPick(null); }}
          options={[{ v: "llm", label: "Local LLM" }, { v: "image", label: t("kind.image") }]} />
      </div>
      <p className="hint" style={{ marginTop: 0 }}>{t("llm.addIntro")}</p>
      <div className="group">
        <div className="row">
          <div className="grow">{t("llm.ram")}</div>
          <input className="input num" type="number" min={1} value={ram} onChange={(e) => setRam(e.target.value)} /> GB
        </div>
        <div className="row">
          <div className="grow">{t("llm.vram")}<small>{gpus.map((g) => g.name).join(", ") || t("llm.noGpuFound")}</small></div>
          {!noGpu && <><input className="input num" type="number" min={1} value={vram} onChange={(e) => setVram(e.target.value)} /> GB</>}
          <Segmented<"gpu" | "none"> value={noGpu ? "none" : "gpu"} onChange={(v) => setNoGpu(v === "none")}
            options={[{ v: "gpu", label: t("llm.hasGpu") }, { v: "none", label: t("llm.noGpu") }]} />
        </div>
        {choices.length > 0 && (
          <div className="row">
            <div className="grow">{t("llm.backend")}<small>{locked ? t("image.backendShared") : t(backend === "cuda" ? "llm.cudaHint" : "llm.vulkanHint")}</small></div>
            <Segmented<Backend> value={backend} onChange={(b) => { setChosen(true); setBackend(b); }}
              options={choices.map((c) => ({ v: c, label: c === "cuda" ? "CUDA" : "Vulkan" }))} />
          </div>
        )}
      </div>

      <div className="hint" style={{ margin: "10px 0 6px" }}>{t("llm.pick")}</div>
      <div className="models">
        {rows.map((r) => {
          const off = r.fit === "toobig" || r.installed;
          return (
            <button key={r.id} className={`model-row${pick === r.id ? " on" : ""}${off ? " off" : ""}`} disabled={off} onClick={() => setPick(r.id)}>
              <span className="mr-name">{r.name}{r.recommended && !r.installed && <span className="mr-rec">{t("llm.recommended")}</span>}</span>
              <span className="mr-tags">
                {"vision" in r ? <>
                  {r.vision && <span>{t("llm.vision")}</span>}
                  {r.think && <span>{t("llm.think")}</span>}
                  {r.tools && <span>{t("llm.tools")}</span>}
                </> : <>
                  {r.max_px >= 3_600_000 && <span>2K</span>}
                  {r.negative && <span>{t("image.avoidTag")}</span>}
                </>}
              </span>
              <span className="mr-num">{t("llm.size", { n: r.download_gb })}</span>
              <span className="mr-num">{t("llm.mem", { n: r.mem_gb })}</span>
              <span className={`mr-fit f-${r.fit}`}>{r.installed ? t("llm.installedTag") : t(`llm.fit.${r.fit}`)}</span>
            </button>
          );
        })}
        {!rows.length && <div className="hint">{t("llm.enterRam")}</div>}
      </div>

      <div className="actions" style={{ display: "flex", marginTop: 14 }}>
        <span className="spacer" />
        <button className="btn" onClick={() => setPanel(null)}>{t("common.cancel")}</button>
        <button className="btn primary" disabled={!chosen} onClick={install} style={{ marginLeft: 8 }}>
          {chosen ? t("llm.installNamed", { name: chosen.name }) : t("model.install")}
        </button>
      </div>
    </Modal>
  );
}
