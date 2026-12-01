import { useEffect } from "react";
import { useStore, useT } from "../store";

/** Yes / No / Cancel prompt (used before leaving a document with unsaved changes). */
export function Confirm() {
  const t = useT();
  const ask = useStore((s) => s.ask);
  useEffect(() => {
    if (!ask) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") ask.resolve("cancel"); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [ask]);
  if (!ask) return null;
  return (
    <div className="modal-back">
      <div className="modal confirm" role="alertdialog">
        <p>{ask.text}</p>
        <div className="actions">
          <button className="btn" onClick={() => ask.resolve("cancel")}>{t("common.cancel")}</button>
          <span className="spacer" />
          <button className="btn" onClick={() => ask.resolve("no")}>{t("common.no")}</button>
          <button className="btn primary" autoFocus onClick={() => ask.resolve("yes")}>{t("common.yes")}</button>
        </div>
      </div>
    </div>
  );
}
