// Details panel for a Gen Image node: instructions, model, ratio, quality, count, format, and the extra settings.
import { imageName, useImage } from "../image";
import { DEFAULT_IMAGE, FORMATS, imageOptions, RATIOS } from "../model/imagecfg";
import { patchNode, useDoc } from "../model/doc";
import type { ImageCfg, WNode } from "../model/types";
import { useStore, useT } from "../store";
import { Segmented, Switch } from "../ui/Switch";
import { Field, Row } from "./Detail";

/** A tiny rectangle with the ratio's shape. */
function RatioShape({ r }: { r: string }) {
  const [a, b] = r.split(":").map(Number);
  const k = 14 / Math.max(a, b);
  return <span className="ratio-shape" style={{ width: Math.max(4, a * k), height: Math.max(4, b * k) }} />;
}

export function ImageFields({ n }: { n: WNode }) {
  const t = useT();
  const edit = useDoc((s) => s.edit);
  const im = useImage();
  const c: ImageCfg = { ...DEFAULT_IMAGE, ...n.image };
  const row = im.catalog.find((x) => x.id === c.model);
  const opts = imageOptions(row);
  const set = (f: Partial<ImageCfg>) =>
    edit((w) => {
      const next: ImageCfg = { ...c, ...f };
      for (const k of Object.keys(next) as (keyof ImageCfg)[]) if (next[k] === undefined) delete next[k];
      return patchNode(w, n.id, { image: next });
    });
  const fixed = c.seed !== undefined;
  const lossy = c.format !== "png";

  const getUpscaler = async () => {
    if ((await useStore.getState().confirm(t("image.confirmUpscaler"))) === "yes") await im.installUpscaler();
  };

  return (
    <>
      <div className="hint ai-en">{t("image.nodeHint")}</div>
      <Row label={t("llm.instruction")}>
        <Field key={`${n.id}:do`} multiline value={n.do ?? ""} placeholder={t("image.instructionHint")} onCommit={(v) => edit((w) => patchNode(w, n.id, { do: v || undefined }))} />
      </Row>
      <Row label={t("llm.model")}>
        <select className="input" value={c.model} onChange={(e) => set({ model: e.target.value })}>
          {!im.installed.includes(c.model) && <option value={c.model}>{c.model ? `${imageName(im.catalog, c.model)} (${t("llm.notInstalled")})` : t("llm.noModel")}</option>}
          {im.installed.map((id) => <option key={id} value={id}>{imageName(im.catalog, id)}</option>)}
        </select>
      </Row>
      <Row label={t("image.ratio")}>
        <div className="ratio-grid" role="radiogroup">
          {RATIOS.map((r) => (
            <button key={r} role="radio" aria-checked={c.ratio === r} className={`ratio${c.ratio === r ? " on" : ""}`} onClick={() => set({ ratio: r })}>
              <RatioShape r={r} />{r}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t("image.quality")}>
        <Segmented<string> value={opts.qualities.includes(c.quality as never) ? c.quality : "1080p"} onChange={(q) => set({ quality: q })}
          options={opts.qualities.map((q) => ({ v: q, label: q === "2k" ? "2K" : q === "4k" ? "4K" : q }))} />
        {c.quality === "4k" && (
          <div className="hint" style={{ marginTop: 4 }}>
            {t("image.fourKHint")}
            {!im.upscaler_ready && <> <button className="btn small" onClick={getUpscaler}>{t("image.getUpscaler")}</button></>}
          </div>
        )}
      </Row>
      <Row label={t("image.count")}>
        <div className="stepper">
          <button className="btn small" disabled={c.count <= 1} onClick={() => set({ count: c.count - 1 })} aria-label="-">−</button>
          <span className="stepper-n">{c.count}</span>
          <button className="btn small" disabled={c.count >= 4} onClick={() => set({ count: c.count + 1 })} aria-label="+">+</button>
        </div>
      </Row>
      <Row label={t("image.format")}>
        <Segmented<string> value={c.format} onChange={(f) => set({ format: f })} options={FORMATS.map((f) => ({ v: f, label: f.toUpperCase() }))} />
        {lossy && (
          <>
            <input type="range" className="range" min={50} max={100} step={1} value={c.jpeg_quality ?? 90} onChange={(e) => set({ jpeg_quality: Number(e.target.value) })} />
            <div className="hint">{t("image.formatQuality", { n: c.jpeg_quality ?? 90 })}</div>
          </>
        )}
      </Row>
      <Row label={t("image.seed")}>
        <Segmented<"random" | "fixed"> value={fixed ? "fixed" : "random"} onChange={(v) => set({ seed: v === "fixed" ? Math.floor(Math.random() * 1_000_000) : undefined })}
          options={[{ v: "random", label: t("image.seedRandom") }, { v: "fixed", label: t("image.seedFixed") }]} />
        {fixed && <input className="input num" type="number" min={0} value={c.seed} onChange={(e) => set({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} style={{ marginTop: 6 }} />}
      </Row>
      {opts.avoid && (
        <Row label={t("image.avoid")}>
          <Field key={`${n.id}:neg`} multiline value={c.negative ?? ""} placeholder={t("image.avoidHint")} onCommit={(v) => set({ negative: v.trim() || undefined })} />
        </Row>
      )}
      <Row label={t("image.useRef")}>
        <label className="label-row">
          <Switch small on={!!c.use_ref} onChange={(v) => set({ use_ref: v || undefined, strength: v ? c.strength ?? 0.6 : undefined })} label={t("image.useRef")} />
          {c.use_ref ? "ON" : "OFF"}
        </label>
        <div className="hint" style={{ marginTop: 4 }}>{t("image.useRefHint")}</div>
        {c.use_ref && (
          <>
            <input type="range" className="range" min={10} max={100} step={5} value={Math.round((c.strength ?? 0.6) * 100)} onChange={(e) => set({ strength: Number(e.target.value) / 100 })} />
            <div className="hint">{t("image.strength", { n: Math.round((c.strength ?? 0.6) * 100) })}</div>
          </>
        )}
      </Row>
      <details className="advanced">
        <summary>{t("image.advanced")}</summary>
        <Row label={t("image.steps")}>
          <input className="input num" type="number" min={1} max={100} placeholder={t("image.auto")} value={c.steps ?? ""}
            onChange={(e) => set({ steps: e.target.value ? Math.min(100, Math.max(1, Math.floor(Number(e.target.value)))) : undefined })} />
        </Row>
        <Row label={t("image.guidance")}>
          <input className="input num" type="number" min={0} max={20} step={0.5} placeholder={t("image.auto")} value={c.guidance ?? ""}
            onChange={(e) => set({ guidance: e.target.value ? Math.min(20, Math.max(0, Number(e.target.value))) : undefined })} />
          <div className="hint">{t("image.autoHint")}</div>
        </Row>
      </details>
    </>
  );
}
