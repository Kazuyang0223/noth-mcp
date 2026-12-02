// Details panel for a Decisions AI node: mode, question, answers, threshold, and a "Run decision" test box.
import { useState } from "react";
import { useModel } from "../aimodel";
import { api } from "../api";
import { addAiOption, aiOptions, MAX_OPTIONS, MIN_OPTIONS, pickOut, removeAiOption, setAiMode } from "../model/ai";
import { patchNode, useDoc } from "../model/doc";
import type { AiCfg, AiMode, Port, WNode } from "../model/types";
import { useT } from "../store";
import { Segmented } from "../ui/Switch";
import { Field, Row } from "./Detail";

export function AiFields({ n }: { n: WNode }) {
  const t = useT();
  const edit = useDoc((s) => s.edit);
  const cfg: AiCfg = n.ai ?? { mode: "truefalse", question: "" };
  const opts = aiOptions(n);
  const choice = cfg.mode === "choice";
  const threshold = cfg.threshold ?? 0.8;
  const setCfg = (f: Partial<AiCfg>) => edit((w) => patchNode(w, n.id, { ai: { ...cfg, ...f } }));
  const setPort = (id: string, f: Partial<Port>) =>
    edit((w) => patchNode(w, n.id, {
      out: (n.out ?? []).map((p) => {
        if (p.id !== id) return p;
        const x = { ...p, ...f };
        if (!x.means) delete x.means;
        return x;
      }),
    }));

  return (
    <>
      <div className="hint ai-en">{t("ai.englishOnly")}</div>
      <Row label={t("ai.mode")}>
        <Segmented<AiMode> value={cfg.mode} onChange={(m) => edit((w) => setAiMode(w, n.id, m))}
          options={[{ v: "truefalse", label: t("ai.truefalse") }, { v: "choice", label: t("ai.router") }]} />
        <div className="hint" style={{ marginTop: 4 }}>{t(choice ? "ai.routerHint" : "ai.truefalseHint")}</div>
      </Row>
      <Row label={t("ai.question")}>
        <Field key={`${n.id}:q`} multiline value={cfg.question} placeholder={choice ? "Which team should handle this message?" : "Is this action safe to run without a human approving it first?"}
          onCommit={(v) => setCfg({ question: v })} />
      </Row>

      {!choice && (
        <>
          <Row label={t("ai.trueWhen")}>
            <Field key={`${n.id}:true`} multiline value={opts.find((o) => o.id === "true")?.means ?? ""} placeholder="Reversible or low-impact, and clearly within the stated task."
              onCommit={(v) => setPort("true", { means: v.trim() || undefined })} />
          </Row>
          <Row label={t("ai.falseWhen")}>
            <Field key={`${n.id}:false`} multiline value={opts.find((o) => o.id === "false")?.means ?? ""} placeholder="Destructive, irreversible, or broader than the task requires."
              onCommit={(v) => setPort("false", { means: v.trim() || undefined })} />
          </Row>
          <Row label={t("ai.threshold")}>
            <input type="range" className="range" min={0} max={100} step={1} value={Math.round(threshold * 100)}
              onChange={(e) => setCfg({ threshold: Number(e.target.value) / 100 })} />
            <div className="hint">{t("ai.thresholdHint", { p: Math.round(threshold * 100) })}</div>
          </Row>
        </>
      )}

      {choice && (
        <Row label={t("ai.options")}>
          <div className="ports">
            <div className="port-row rule-head"><span>{t("ai.returnedAs")}</span><span>{t("ai.chooseWhen")}</span><span /></div>
            {opts.map((o) => (
              <div className="port-row" key={o.id}>
                <Field key={`${n.id}:${o.id}:name`} value={o.name} placeholder="billing" onCommit={(v) => setPort(o.id, { name: v.trim() || o.id })} />
                <Field key={`${n.id}:${o.id}:means`} value={o.means} placeholder="Payments, payouts, invoices, refunds" onCommit={(v) => setPort(o.id, { means: v.trim() || undefined })} />
                <button className="icon-btn" title={t("port.remove")} disabled={opts.length <= MIN_OPTIONS}
                  onClick={() => edit((w) => removeAiOption(w, n.id, o.id))}>✕</button>
              </div>
            ))}
            <button className="btn" disabled={opts.length >= MAX_OPTIONS} onClick={() => edit((w) => addAiOption(w, n.id))}>＋ {t("ai.addOption")}</button>
          </div>
        </Row>
      )}

      <TestBox n={n} />
    </>
  );
}

/** Try the question on a sample text with the local model. */
function TestBox({ n }: { n: WNode }) {
  const t = useT();
  const ready = useModel((s) => s.installed && s.on);
  const installed = useModel((s) => s.installed);
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ probs: number[]; ms: number; err?: string } | null>(null);
  const opts = aiOptions(n);

  const go = async () => {
    setBusy(true);
    const t0 = performance.now();
    try {
      const probs = await api.modelDecide(state, n.ai?.question ?? "", opts.map((o) => ({ name: o.name, means: o.means })));
      setRes({ probs, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setRes({ probs: [], ms: 0, err: String(e) });
    } finally {
      setBusy(false);
    }
  };
  const picked = res && !res.err ? pickOut(n, res.probs) : null;
  const pickedName = opts.find((o) => o.id === picked)?.name;

  return (
    <Row label={t("ai.test")}>
      <textarea className="textarea" value={state} placeholder={t("ai.statePlaceholder")} onChange={(e) => setState(e.target.value)} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
        <button className="btn primary" disabled={!ready || busy || !state.trim()} onClick={go}>
          {busy ? t("ai.thinking") : `▷ ${t("ai.run")}`}
        </button>
        {!ready && <span className="hint">{t(installed ? "ai.modelOff" : "ai.noModel")}</span>}
        {res && !res.err && <span className="hint">{(res.ms / 1000).toFixed(1)}s</span>}
      </div>
      {res?.err && <div className="hint err">{res.err}</div>}
      {res && !res.err && (
        <div className="aibars">
          {opts.map((o, i) => (
            <div key={o.id} className={`aibar${o.id === picked ? " on" : ""}`}>
              <div className="aibar-top"><span>{o.name}</span><span>{((res.probs[i] ?? 0) * 100).toFixed(1)}%</span></div>
              <div className="aibar-track"><div className="aibar-fill" style={{ width: `${(res.probs[i] ?? 0) * 100}%` }} /></div>
            </div>
          ))}
          <div className="aipick">→ {pickedName}</div>
        </div>
      )}
    </Row>
  );
}
