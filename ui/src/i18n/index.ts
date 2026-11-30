import en from "./en.json";
import ja from "./ja.json";
import zh from "./zh.json";

export type Lang = "en" | "ja" | "zh";
const dicts: Record<Lang, Record<string, string>> = { en, ja, zh };

/** Look up `key` in `lang` (falls back to English, then the key itself) and fill `{name}` slots. */
export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const s = dicts[lang]?.[key] ?? dicts.en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? "")) : s;
}
