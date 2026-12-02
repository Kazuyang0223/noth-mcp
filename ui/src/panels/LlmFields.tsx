// Details panel for an LLM node: instructions, which model, reasoning ON/OFF, and the last reasoning.
import { modelName, useLlm } from "../llm";
import { patchNode, useDoc } from "../model/doc";
import type { WNode } from "../model/types";
import { useT } from "../store";
import { Switch } from "../ui/Switch";
import { Field, Row } from "./Detail";

export function LlmFields({ n }: { n: WNode }) {
  const t = useT();
  const edit = useDoc((s) => s.edit);
  const installed = useLlm((s) => s.installed);
  const catalog = useLlm((s) => s.catalog);
  const reasoning = useLlm((s) => s.reasoning[n.id]);
  const model = n.llm?.model ?? "";
  const row = catalog.find((c) => c.id === model);
  const setLlm = (f: Partial<NonNullable<WNode["llm"]>>) => edit((w) => patchNode(w, n.id, { llm: { model, ...n.llm, ...f } }));

  return (
    <>
      <div className="hint ai-en">{t("llm.nodeHint")}</div>
      <Row label={t("llm.instruction")}>
        <Field key={`${n.id}:do`} multiline value={n.do ?? ""} placeholder={t("llm.instructionHint")} onCommit={(v) => edit((w) => patchNode(w, n.id, { do: v || undefined }))} />
      </Row>
      <Row label={t("llm.model")}>
        <select className="input" value={model} onChange={(e) => setLlm({ model: e.target.value })}>
          {!installed.includes(model) && <option value={model}>{model ? `${modelName(catalog, model)} (${t("llm.notInstalled")})` : t("llm.noModel")}</option>}
          {installed.map((id) => <option key={id} value={id}>{modelName(catalog, id)}</option>)}
        </select>
      </Row>
      {row?.think && (
        <Row label={t("llm.reasoning")}>
          <label className="label-row">
            <Switch small on={!!n.llm?.think} onChange={(v) => setLlm({ think: v })} label={t("llm.reasoning")} />
            {n.llm?.think ? "ON" : "OFF"}
          </label>
          <div className="hint" style={{ marginTop: 4 }}>{t("llm.reasoningHint")}</div>
        </Row>
      )}
      {reasoning && (
        <Row label={t("llm.lastReasoning")}>
          <details className="reasoning"><summary>{t("llm.show")}</summary><pre>{reasoning}</pre></details>
        </Row>
      )}
    </>
  );
}
