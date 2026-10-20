/* Interface text. Every user-facing string is looked up by key, so the plugin can speak more than one language:
 * English is the source (locales/en.ts); other languages are partial tables, and a missing key falls back to English. */
import { moment } from "obsidian";
import { en } from "./locales/en";
import { es } from "./locales/es";

export type Key = keyof typeof en;
export type Table = Partial<Record<Key, string>>;
export type Vars = Record<string, string | number>;

const tables: Record<string, Table> = { en, es };
let current = "en";

/** The language Obsidian is set to ("en", "es"…), or English when it cannot be read. */
export function appLocale(): string {
  try { return String((moment as { locale?: () => string } | undefined)?.locale?.() ?? "en").toLowerCase(); } catch { return "en"; }
}

/** Choose the interface language: the exact code ("pt-br"), else its base ("pt"), else English. */
export function setLocale(code: string = appLocale()): string {
  const c = code.toLowerCase();
  current = tables[c] ? c : tables[c.split(/[-_]/)[0]] ? c.split(/[-_]/)[0] : "en";
  return current;
}

/** Add or replace a language table (used by tests and by future languages). */
export function registerLocale(code: string, table: Table): void { tables[code.toLowerCase()] = table; }

export function t(key: Key, vars?: Vars): string {
  const raw = tables[current]?.[key] ?? en[key];
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
}
