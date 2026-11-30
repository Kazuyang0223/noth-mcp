import { useEffect, useRef } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { api, onGraphChanged } from "./api";
import { lastProject, useStore, useT } from "./store";
import { Canvas } from "./canvas/Canvas";
import { Detail } from "./panels/Detail";
import { History } from "./panels/History";
import { McpSetup, Settings } from "./panels/Settings";
import { TitleBar } from "./ui/TitleBar";
import type { Changed } from "./types";

let booted: Promise<void> | null = null;
/** Runs once even under StrictMode's double effects (otherwise two "default" projects get created). */
const boot = () => (booted ??= bootOnce());

async function bootOnce() {
  const s = useStore.getState();
  let projects = await api.listProjects();
  if (projects.length === 0) {
    await api.createProject("default");
    projects = await api.listProjects();
  }
  useStore.setState({ projects });
  const last = lastProject();
  await s.open(projects.find((p) => p.id === last)?.id ?? projects[0].id);
}

export function App() {
  const t = useT();
  const panel = useStore((s) => s.panel);
  const past = useStore((s) => s.past);
  const toasts = useStore((s) => s.toasts);
  const setPast = useStore((s) => s.setPast);
  const busy = useRef(false);

  useEffect(() => {
    boot().catch((e) => useStore.getState().toast(String(e), true));
    // Events that arrive during a reload are queued (latest per project wins), never dropped.
    const queue: Changed[] = [];
    const handle = async (c: Changed) => {
      const s = useStore.getState();
      try {
        if (!s.projects.some((p) => p.id === c.project)) await s.refreshProjects();
        if (c.project !== s.pid) {
          if (!(s.settings.follow && c.by === "ai")) return;
          await s.open(c.project);
        }
        const before = new Map((useStore.getState().view?.graph.nodes ?? []).map((n) => [n.id, n.s]));
        await useStore.getState().reload();
        const after = useStore.getState().view?.graph.nodes ?? [];
        const started = after.find((n) => n.s === "run" && before.get(n.id) !== "run");
        if (started && c.by === "ai" && useStore.getState().settings.follow) useStore.getState().setFocus(started.id);
      } catch (e) {
        useStore.getState().toast(String(e), true);
      }
    };
    const un = onGraphChanged(async (c) => {
      const i = queue.findIndex((q) => q.project === c.project);
      if (i >= 0) queue[i] = c; else queue.push(c);
      if (busy.current) return;
      busy.current = true;
      while (queue.length) await handle(queue.shift()!);
      busy.current = false;
    });
    return () => { un.then((f) => f()); };
  }, []);

  return (
    <ReactFlowProvider>
      <div className="app">
        <TitleBar />
        <div className="main">
          <Canvas />
          {past && (
            <div className="banner">
              {t("hist.viewing", { m: past.m })}
              <button className="btn primary" onClick={() => setPast(null)}>{t("hist.back")}</button>
            </div>
          )}
          <Detail />
          {panel === "history" && <History />}
        </div>
        {panel === "settings" && <Settings />}
        {panel === "mcp" && <McpSetup />}
        <div className="toasts">
          {toasts.map((x) => <div key={x.id} className={`toast${x.err ? " err" : ""}`}>{x.text}</div>)}
        </div>
      </div>
    </ReactFlowProvider>
  );
}
