import { useEffect } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { onFileChanged } from "./api";
import { Canvas } from "./canvas/Canvas";
import { boot, externalChange, leaveForClose, newFile, openFile, save, saveAs } from "./file";
import { useDoc } from "./model/doc";
import { Detail } from "./panels/Detail";
import { McpSetup, Settings } from "./panels/Settings";
import { useSim } from "./sim/useSim";
import { tNow, useStore } from "./store";
import { Confirm } from "./ui/Confirm";
import { TitleBar } from "./ui/TitleBar";

let booted: Promise<void> | null = null;
/** Runs once even under StrictMode's double effects. */
const bootOnce = () => (booted ??= boot());

let closing = false;

export function App() {
  const panel = useStore((s) => s.panel);
  const toasts = useStore((s) => s.toasts);

  useEffect(() => {
    bootOnce();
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
        </div>
        {panel === "settings" && <Settings />}
        {panel === "mcp" && <McpSetup />}
        <Confirm />
        <div className="toasts">
          {toasts.map((x) => <div key={x.id} className={`toast${x.err ? " err" : ""}`}>{x.text}</div>)}
        </div>
      </div>
    </ReactFlowProvider>
  );
}
