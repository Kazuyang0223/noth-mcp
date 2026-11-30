import { create } from "zustand";
import { api } from "./api";
import { translate, type Lang } from "./i18n";
import type { GraphView, ProjectMeta } from "./types";

export interface Settings { follow: boolean; anim: boolean; lang: Lang }
export type Panel = null | "history" | "settings" | "mcp";
interface Toast { id: number; text: string; err?: boolean }
interface Past { seq: number; m: string; view: GraphView }

const SETTINGS_KEY = "noth.settings";
const LAST_KEY = "noth.lastProject";
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

function loadSettings(): Settings {
  const d: Settings = { follow: true, anim: true, lang: "en" };
  try { return { ...d, ...JSON.parse(safeGet(SETTINGS_KEY) ?? "{}") }; } catch { return d; }
}

interface S {
  projects: ProjectMeta[];
  pid: string | null;
  view: GraphView | null;
  past: Past | null;
  selected: string | null;
  focus: { id: string; n: number } | null;
  panel: Panel;
  settings: Settings;
  toasts: Toast[];
  refreshProjects: () => Promise<void>;
  open: (id: string) => Promise<void>;
  reload: () => Promise<void>;
  select: (id: string | null) => void;
  setFocus: (id: string) => void;
  setPanel: (p: Panel) => void;
  setPast: (p: Past | null) => void;
  setSettings: (p: Partial<Settings>) => void;
  toast: (text: string, err?: boolean) => void;
  /** Run an API call; errors become a red toast. */
  run: <T>(p: Promise<T>) => Promise<T | undefined>;
}

let toastId = 0;

export const useStore = create<S>((set, get) => ({
  projects: [],
  pid: null,
  view: null,
  past: null,
  selected: null,
  focus: null,
  panel: null,
  settings: loadSettings(),
  toasts: [],
  refreshProjects: async () => {
    const projects = await api.listProjects();
    set({ projects });
  },
  open: async (id) => {
    const view = await api.load(id);
    safeSet(LAST_KEY, id);
    set({ pid: id, view, past: null, selected: null });
  },
  reload: async () => {
    const id = get().pid;
    if (id) set({ view: await api.load(id) });
  },
  select: (selected) => set({ selected }),
  setFocus: (id) => set({ focus: { id, n: (get().focus?.n ?? 0) + 1 } }),
  setPanel: (panel) => set({ panel }),
  setPast: (past) => set({ past, selected: null }),
  setSettings: (p) => {
    const settings = { ...get().settings, ...p };
    safeSet(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },
  toast: (text, err) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, err }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), err ? 5000 : 2500);
  },
  run: async (p) => {
    try {
      return await p;
    } catch (e) {
      get().toast(String(e), true);
      return undefined;
    }
  },
}));

export const lastProject = () => safeGet(LAST_KEY);

export function useT() {
  const lang = useStore((s) => s.settings.lang);
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}
