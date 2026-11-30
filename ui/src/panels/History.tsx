import { useEffect, useState } from "react";
import { api } from "../api";
import { useStore, useT } from "../store";
import { Segmented } from "../ui/Switch";
import type { Event } from "../types";

type Tab = "all" | "commits" | "drift";

function summary(e: Event): string {
  const v = e.v as Record<string, unknown> | string | undefined;
  if (e.op === "drift") return String(v);
  if (e.op === "commit" && v && typeof v === "object") return `“${v.m}”`;
  if (v && typeof v === "object") {
    if ("s" in v) return `→ ${v.s}`;
    if ("map" in v) return Object.values(v.map as object).join(" ");
    if ("to" in v) return `→ ${(v.to as string[]).join(", ")}`;
    if ("q" in v) return String(v.q);
    if ("a" in v) return String(v.a);
  }
  return "";
}

export function History() {
  const t = useT();
  const pid = useStore((s) => s.pid);
  const view = useStore((s) => s.view);
  const past = useStore((s) => s.past);
  const setPast = useStore((s) => s.setPast);
  const setPanel = useStore((s) => s.setPanel);
  const run = useStore((s) => s.run);
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState<Tab>("commits");
  const [events, setEvents] = useState<Event[]>([]);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (pid) run(api.history(pid)).then((e) => e && setEvents(e));
  }, [pid, view?.graph.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pid || !view) return null;
  const commits = [...view.commits].reverse();
  const rows = [...events].reverse().filter((e) => (tab === "drift" ? e.op === "drift" : true));
  const open = async (seq: number, m: string) => {
    const v = await run(api.graphAt(pid, seq));
    if (v) setPast({ seq, m, view: v });
  };
  const doCommit = async () => {
    if (!msg.trim()) return;
    if (await run(api.commit(pid, msg.trim()))) { setMsg(""); toast(t("toast.committed")); }
  };

  return (
    <aside className="drawer">
      <header>
        <h3>{t("hist.title")}</h3>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => setPanel(null)} aria-label={t("common.close")}>✕</button>
      </header>
      <div style={{ padding: "4px 14px 10px", display: "flex", gap: 8 }}>
        <input className="input" placeholder={t("hist.commitPh")} value={msg} disabled={!!past}
          onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && doCommit()} />
        <button className="btn primary" disabled={!msg.trim() || !!past} onClick={doCommit}>{t("hist.commit")}</button>
      </div>
      <div style={{ padding: "0 14px 8px" }}>
        <Segmented value={tab} onChange={setTab} options={[
          { v: "commits", label: t("hist.commits") }, { v: "all", label: t("hist.all") }, { v: "drift", label: t("hist.drift") },
        ]} />
      </div>
      <div className="body">
        {tab === "commits" ? (
          commits.length === 0 ? <div className="hint">{t("hist.empty")}</div> : commits.map((c) => (
            <div key={c.c} className="list-row click" onClick={() => open(c.seq, c.m)}
              style={past?.seq === c.seq ? { background: "rgba(155,107,255,0.18)" } : undefined}>
              <span className="seq">#{c.c}</span>
              <span style={{ flex: 1 }}>{c.m}</span>
              <span className={`by-${c.by}`}>{c.by}</span>
            </div>
          ))
        ) : rows.length === 0 ? <div className="hint">{t("hist.empty")}</div> : rows.map((e) => (
          <div key={e.seq} className="list-row click" onClick={() => open(e.seq, `#${e.seq}`)}>
            <span className="seq">#{e.seq}</span>
            <span className={`by-${e.by}`} style={{ width: 30 }}>{e.by}</span>
            <span style={{ width: 54 }}>{e.op === "drift" ? t(`drift.${String(e.v)}`) : e.op}</span>
            <span style={{ color: "var(--muted)" }}>{e.id ?? ""}</span>
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.op === "drift" ? "" : summary(e)}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}
