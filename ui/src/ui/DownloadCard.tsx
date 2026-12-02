// Bottom-right card while a model downloads: what, how far (%), and a cancel button.
import { api } from "../api";
import { useModel } from "../aimodel";
import { currentDownload, downloadName } from "../downloads";
import { useImage } from "../image";
import { useLlm } from "../llm";
import { pct } from "../llmPick";
import { useT } from "../store";
import { Icon } from "./Icon";

const gb = (b: number) => (b / 1_073_741_824).toFixed(b >= 10 * 1_073_741_824 ? 0 : 1);

export function DownloadCard() {
  const t = useT();
  const dec = useModel((s) => s.progress);
  const llm = useLlm((s) => s.installing);
  const img = useImage((s) => s.installing);
  const llmCat = useLlm((s) => s.catalog);
  const imgCat = useImage((s) => s.catalog);
  const d = currentDownload(dec, llm, img);
  if (!d) return null;
  const p = pct(d);
  return (
    <div className="dlcard" role="status" aria-live="polite">
      <Icon name="download" size={15} />
      <div className="dl-main">
        <div className="dl-top">
          <span className="dl-name">{downloadName(d.what, llmCat, imgCat, t)}</span>
          <span className="dl-pct">{p}%</span>
        </div>
        <div className="dl-bar"><i style={{ width: `${p}%` }} /></div>
        <small>{t("dl.title")}{d.total > 1 ? ` · ${gb(d.done)} / ${gb(d.total)} GB` : ""}</small>
      </div>
      <button className="nc-icon" title={t("model.cancel")} aria-label={t("model.cancel")} onClick={() => { api.modelCancel().catch(() => undefined); }}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
