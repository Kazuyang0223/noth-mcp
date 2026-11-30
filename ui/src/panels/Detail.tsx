import { useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { useStore, useT } from "../store";
import { Segmented } from "../ui/Switch";
import type { Fields, GNode, Status } from "../types";

const STATUSES: Status[] = ["todo", "run", "done", "err", "ask", "off"];

/** Text field that saves on blur; re-mounts (picks up AI edits) when the stored value changes. */
function Text({ n, f, multiline, readOnly, placeholder, save }: {
  n: GNode; f: "title" | "body" | "result" | "err"; multiline?: boolean; readOnly: boolean; placeholder?: string;
  save: (f: Fields) => void;
}) {
  const v = n[f] ?? "";
  const props = {
    key: `${n.id}:${v}`,
    defaultValue: v,
    readOnly,
    placeholder,
    onBlur: (e: { target: { value: string } }) => e.target.value !== v && save({ [f]: e.target.value }),
  };
  return multiline ? <textarea className="textarea" {...props} /> : <input className="input" {...props} />;
}

export function Detail() {
  const t = useT();
  const pid = useStore((s) => s.pid);
  const past = useStore((s) => s.past);
  const live = useStore((s) => s.view);
  const view = past?.view ?? live;
  const id = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const run = useStore((s) => s.run);
  const [answer, setAnswer] = useState("");
  const n = view?.graph.nodes.find((x) => x.id === id);
  if (!n || !pid) return null;
  const readOnly = !!past;
  const gate = n.k === "and" || n.k === "or";
  const save = (f: Fields) => run(api.set(pid, n.id, f));
  const outputs = view!.graph.edges.filter((e) => e.from === n.id && e.k === "flow" && e.on);
  const title = (to: string) => view!.graph.nodes.find((x) => x.id === to)?.title || to;

  return (
    <div className="sheet" onKeyDown={(e) => e.stopPropagation()}>
      <header>
        <span className="badge">{n.id}</span>
        <span className="badge">{t(`kind.${n.k}`)}</span>
        <span className="hint">{t("detail.by")}: {n.by}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => select(null)} aria-label={t("detail.close")}>✕</button>
      </header>

      {!gate && (
        <div className="field"><label>{t("detail.title")}</label><Text n={n} f="title" readOnly={readOnly} save={save} /></div>
      )}

      <div className="field">
        <label>{t("detail.status")}</label>
        <div>
          {gate || readOnly ? <span className="badge">{t(`status.${n.s}`)}</span> : (
            <Segmented value={n.s} onChange={(s) => save({ s })}
              options={STATUSES.map((s) => ({ v: s, label: t(`status.${s}`) }))} />
          )}
        </div>
      </div>

      {n.k === "branch" && (
        <div className="field">
          <label>{t("detail.mode")}</label>
          <div>
            <Segmented value={n.mode ?? "user"} onChange={(m) => !readOnly && run(api.put(pid, { nodes: [{ id: n.id, mode: m }] }))}
              options={[{ v: "user", label: t("mode.user") }, { v: "ai", label: t("mode.ai") }]} />
          </div>
        </div>
      )}

      {n.k === "branch" && outputs.length > 0 && (
        <div className="field">
          <label>{t("detail.choose")}</label>
          <div className="choices" style={{ marginTop: 0 }}>
            {outputs.map((e) => (
              <button key={e.id} disabled={readOnly} style={n.picked?.includes(e.to) ? { background: "rgba(255,159,46,0.25)" } : undefined}
                onClick={() => run(api.pick(pid, n.id, [e.to]))}>
                {e.label || title(e.to)}
              </button>
            ))}
          </div>
        </div>
      )}

      {n.q && (
        <div className="field">
          <label>{t("detail.question")}</label>
          <div>
            <div style={{ color: "var(--ask)", paddingTop: 4 }}>{n.q}</div>
            {n.a ? <div style={{ marginTop: 4 }}>→ {n.a}</div> : !readOnly && n.k !== "branch" && (
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <input className="input" placeholder={t("detail.answer")} value={answer} onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && answer.trim()) { run(api.answer(pid, n.id, answer.trim())); setAnswer(""); } }} />
                <button className="btn primary" disabled={!answer.trim()}
                  onClick={() => { run(api.answer(pid, n.id, answer.trim())); setAnswer(""); }}>{t("detail.send")}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {!gate && (
        <>
          <div className="field"><label>{t("detail.body")}</label><Text n={n} f="body" multiline readOnly={readOnly} save={save} /></div>
          <div className="field"><label>{t("detail.result")}</label><Text n={n} f="result" multiline readOnly={readOnly} save={save} /></div>
          {(n.s === "err" || n.err) && (
            <div className="field"><label>{t("detail.error")}</label><Text n={n} f="err" readOnly={readOnly} save={save} /></div>
          )}
          <div className="field">
            <label>{t("detail.tags")}</label>
            <input className="input" key={`${n.id}:${(n.tags ?? []).join(",")}`} defaultValue={(n.tags ?? []).join(", ")} readOnly={readOnly}
              placeholder={t("detail.tagsHint")}
              onBlur={(e) => {
                const tags = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
                if (tags.join(",") !== (n.tags ?? []).join(",")) save({ tags });
              }} />
          </div>
          <div className="field">
            <label>{t("detail.files")}</label>
            <div className="files">
              {(n.files ?? []).map((f) => (
                <div key={f} className="file">
                  {/* Reveal in Explorer rather than open: paths come from the AI and may be executables. */}
                  <span onClick={() => run(revealItemInDir(f))}>📎 {f}</span>
                  {!readOnly && <button className="icon-btn" style={{ height: 20 }} onClick={() => save({ files: (n.files ?? []).filter((x) => x !== f) })}>✕</button>}
                </div>
              ))}
              <span className="hint">{t("detail.filesHint")}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
