import { useEffect } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, onAiRequest, onFileChanged } from "./api";
import { startModel } from "./aimodel";
import { startLlm } from "./llm";
import { startImage } from "./image";
import { AddModel } from "./panels/AddModel";
import { RunChat } from "./panels/RunChat";
import { NothChat } from "./panels/NothChat";
import { Canvas } from "./canvas/Canvas";
import { boot, externalChange, leaveForClose, newFile, openFile, save, saveAs } from "./file";
import { useDoc } from "./model/doc";
import { Detail } from "./panels/Detail";
import { McpSetup, Settings } from "./panels/Settings";
import { useSim } from "./sim/useSim";
import { tNow, useStore } from "./store";
import { Confirm } from "./ui/Confirm";
import { TitleBar } from "./ui/TitleBar";
import { DownloadCard } from "./ui/DownloadCard";
import { CodeViewer } from "./panels/CodeView";
import { startEditMenu } from "./ui/editmenu";

let booted: Promise<void> | null = null;
/** Runs once even under StrictMode's double effects. */
const bootOnce = () => (booted ??= boot());

let closing = false;

export function App() {
  const panel = useStore((s) => s.panel);
  const toasts = useStore((s) => s.toasts);

  useEffect(() => {
    bootOnce();
    startModel();
    startLlm();
    startImage();
    startEditMenu();
    const unFile = onFileChanged((c) => externalChange(c.path, c.wf));
    const win = getCurrentWindow();
    const unClose = win.onCloseRequested(async (e) => {
      e.preventDefault();
      if (closing) return;
      closing = true;
      try {
        if (await leaveForClose()) await win.destroy();
      } finally {
        closing = false;
      }
    });
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); (e.shiftKey ? saveAs : save)(); }
      else if (k === "o") { e.preventDefault(); openFile(); }
      else if (k === "n") { e.preventDefault(); newFile(); }
    };
    window.addEventListener("keydown", keys);
    return () => {
      unFile.then((f) => f());
      unClose.then((f) => f());
      window.removeEventListener("keydown", keys);
    };
  }, []);

  // Share what the screen shows (unsaved edits + selection) with the MCP server, and keep it fresh.
  useEffect(() => {
    let h: ReturnType<typeof setTimeout> | undefined;
    const publish = () => {
      const d = useDoc.getState();
      if (!d.path) return;
      const s = useStore.getState().sel;
      api.live(d.path, d.untitled, d.dirty, [...s.nodes, ...s.edges], d.wf).catch(() => undefined);
    };
    const soon = () => { clearTimeout(h); h = setTimeout(publish, 150); };
    const unDoc = useDoc.subscribe(soon);
    const unSel = useStore.subscribe((s, p) => { if (s.sel !== p.sel) soon(); });
    const beat = setInterval(publish, 2000);
    return () => { unDoc(); unSel(); clearInterval(beat); clearTimeout(h); };
  }, []);

  // Edits the AI sends through MCP land on the screen as unsaved, undoable edits (one at a time, in order).
  useEffect(() => {
    let chain = Promise.resolve();
    const un = onAiRequest((r) => {
      chain = chain.then(async () => {
        try {
          const res = await api.apply(useDoc.getState().wf, r.op, r.args);
          useDoc.getState().aiEdit(res.wf);
          await api.reply(r.id, res.result);
        } catch (e) {
          await api.reply(r.id, undefined, String(e)).catch(() => undefined);
        }
      });
    });
    return () => { un.then((f) => f()); };
  }, []);

  // Simulation clock.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const capped = useSim.getState().tick(useDoc.getState().wf, now - last);
      if (capped) useStore.getState().toast(tNow("sim.capped"), true);
      last = now;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <ReactFlowProvider>
      <div className="app">
        <TitleBar />
        <div className="main">
          <Canvas />
          <Detail />
          <RunChat />
        </div>
        <NothChat />
        {panel === "settings" && <Settings />}
        {panel === "mcp" && <McpSetup />}
        {panel === "addModel" && <AddModel />}
        <CodeViewer />
        <Confirm />
        <div className="toasts">
          {toasts.map((x) => <div key={x.id} className={`toast${x.err ? " err" : ""}`}>{x.text}</div>)}
          <DownloadCard />
        </div>
      </div>
    </ReactFlowProvider>
  );
}
