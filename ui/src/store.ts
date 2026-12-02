// App UI state (not the document: see model/doc.ts; not the simulation: see sim/useSim.ts).
import { create } from "zustand";
import { translate, type Lang } from "./i18n";
import type { MenuItem } from "./ui/Menu";

export interface Settings { anim: boolean; lang: Lang }
export type Panel = null | "settings" | "mcp" | "addModel";
export type Answer = "yes" | "no" | "cancel";
interface Toast { id: number; text: string; err?: boolean }

const SETTINGS_KEY = "noth.settings";
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

function loadSettings(): Settings {
  const d: Settings = { anim: true, lang: "en" };
  try { return { ...d, ...JSON.parse(safeGet(SETTINGS_KEY) ?? "{}") }; } catch { return d; }
}

interface S {
  panel: Panel;
  settings: Settings;
  toasts: Toast[];
  sel: { nodes: string[]; edges: string[] };
  /** Item whose details panel is open (opened by clicking an already-selected item). */
  detail: string | null;
  setDetail: (id: string | null) => void;
  menu: { x: number; y: number; items: MenuItem[] } | null;
  ask: { text: string; resolve: (a: Answer) => void } | null;
  setPanel: (p: Panel) => void;
  setSettings: (p: Partial<Settings>) => void;
  setSel: (sel: { nodes: string[]; edges: string[] }) => void;
  openMenu: (m: S["menu"]) => void;
  /** Yes / No / Cancel dialog. */
  confirm: (text: string) => Promise<Answer>;
  toast: (text: string, err?: boolean) => void;
  /** Run an async call; errors become a red toast. */
  run: <T>(p: Promise<T> | (() => Promise<T>)) => Promise<T | undefined>;
}

let toastId = 0;

export const useStore = create<S>((set, get) => ({
  panel: null,
  settings: loadSettings(),
  toasts: [],
  sel: { nodes: [], edges: [] },
  detail: null,
  setDetail: (detail) => set({ detail }),
  menu: null,
  ask: null,
  setPanel: (panel) => set({ panel }),
  setSettings: (p) => {
    const settings = { ...get().settings, ...p };
    safeSet(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },
  setSel: (sel) => set((s) => ({ sel, detail: s.detail && (sel.nodes.includes(s.detail) || sel.edges.includes(s.detail)) ? s.detail : null })),
  openMenu: (menu) => set({ menu }),
  confirm: (text) => {
    get().ask?.resolve("cancel"); // a newer prompt cancels an older one instead of leaving it hanging
    return new Promise<Answer>((resolve) => set({ ask: { text, resolve: (a) => { set({ ask: null }); resolve(a); } } }));
  },
  toast: (text, err) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, err }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), err ? 5000 : 2500);
  },
  run: async (p) => {
    try {
      return await (typeof p === "function" ? p() : p);
    } catch (e) {
      get().toast(e instanceof Error ? e.message : String(e), true);
      return undefined;
    }
  },
}));

export function useT() {
  const lang = useStore((s) => s.settings.lang);
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}
export const tNow = (key: string, vars?: Record<string, string | number>) => translate(useStore.getState().settings.lang, key, vars);
