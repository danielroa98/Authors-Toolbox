import { hash } from "../storage/sidecar";

/* ======================================================================
   SUBMISSIONS — the pure part: contests, submissions, preflight checks, dates.
   Nothing here touches Obsidian, so it runs (and is tested) exactly as on a phone.
   Dates are "YYYY-MM-DD" strings.
   ====================================================================== */

export type Status = "planned" | "sent" | "accepted" | "declined" | "withdrawn" | "no reply";
export const STATUSES: Status[] = ["planned", "sent", "accepted", "declined", "withdrawn", "no reply"];
export const STATUS_LABEL: Record<Status, string> = { planned: "Planned", sent: "Sent", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn", "no reply": "No reply" };

export interface Submission {
  id: string;
  /** Name shown for the venue (the contest note's name, or free text). */
  venue: string;
  /** Path of the contest note, when the venue is one. */
  venuePath?: string;
  /** Day it was sent (or is planned to be sent). */
  sent?: string;
  /** Draft that was sent (id in the note's drafts). */
  draftId?: string;
  /** Files written by the export. */
  files?: string[];
  status: Status;
  /** Day the answer came. */
  decided?: string;
  fee?: number;
  notes?: string;
}

export const isOut = (s: Submission): boolean => s.status === "sent";
export const isDecided = (s: Submission): boolean => s.status === "accepted" || s.status === "declined" || s.status === "withdrawn" || s.status === "no reply";

/** Change a submission's status: answers get a decision day, going back to open states clears it. */
export function withStatus(s: Submission, status: Status, today: string): Submission {
  const out: Submission = { ...s, status };
  if (status === "accepted" || status === "declined" || status === "withdrawn") out.decided = s.decided || today;
  else delete out.decided;
  if (status === "sent" && !out.sent) out.sent = today;
  return out;
}

/** The value stored under a key, created with `make` when missing. */
function slot<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let v = map.get(key);
  if (v === undefined) { v = make(); map.set(key, v); }
  return v;
}

/* ---------- dates ---------- */

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

export function parseDay(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const m = DAY_RE.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const utc = (day: string): number => { const m = DAY_RE.exec(day) as RegExpExecArray; return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
const pad = (n: number): string => String(n).padStart(2, "0");

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysBetween = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / 86400000);

export function addDays(day: string, n: number): string {
  const t = new Date(utc(day) + n * 86400000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The same day `n` years later; 29 February becomes 28 February in a year without one. */
export function addYears(day: string, n: number): string {
  const m = DAY_RE.exec(day) as RegExpExecArray;
  const y = +m[1] + n, mo = +m[2];
  let d = +m[3];
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > last) d = last;
  return `${String(y).padStart(4, "0")}-${pad(mo)}-${pad(d)}`;
}

/** "30 Nov" (with the year when it isn't the year of `ref`). */
export function shortDay(day: string, ref?: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return day;
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1];
  return `${+m[3]} ${mon}${ref && ref.slice(0, 4) === m[1] ? "" : " " + m[1]}`;
}

/* ---------- contests ---------- */

export interface Contest {
  /** Path of the contest note. */
  path: string;
  name: string;
  deadline?: string;
  opens?: string;
  recurs?: "yearly";
  wordMin?: number;
  wordMax?: number;
  languages: string[];
  anonymous?: boolean;
  fee?: number;
  prize?: string;
  url?: string;
  country?: string;
  theme?: string;
  simultaneous?: boolean;
  font?: "times" | "courier" | "arial";
  spacing?: number;
  page?: "letter" | "a4";
}

const str = (v: unknown): string | undefined => {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number") return String(v);
  return undefined;
};

/** "5,000", "5 000", 5000 → 5000. */
export function parseNum(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[^\d.,]/g, "");
  if (!s) return undefined;
  // "1,500" and "1.500" are thousands; "12.50" and "12,50" are decimals
  const cleaned = /^\d{1,3}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, "") : s.replace(",", ".");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function parseBool(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  if (typeof v !== "string") return undefined;
  const s = v.trim().toLowerCase();
  if (["true", "yes", "y", "sí", "si", "1", "allowed", "permitido"].includes(s)) return true;
  if (["false", "no", "n", "0", "not allowed", "no permitido"].includes(s)) return false;
  return undefined;
}

const LANG_NAMES: Record<string, string> = { es: "es", spanish: "es", español: "es", espanol: "es", castellano: "es", en: "en", english: "en", inglés: "en", ingles: "en" };
export const langCode = (v: string): string => LANG_NAMES[v.trim().toLowerCase()] ?? v.trim().toLowerCase();
const langName = (c: string): string => (c === "es" ? "Spanish" : c === "en" ? "English" : c);

function fontOf(v: unknown): Contest["font"] {
  const s = (str(v) ?? "").toLowerCase();
  if (s.startsWith("times")) return "times";
  if (s.startsWith("courier")) return "courier";
  if (s.startsWith("arial") || s.startsWith("helvetica")) return "arial";
  return undefined;
}

function spacingOf(v: unknown): number | undefined {
  const s = (str(v) ?? "").toLowerCase();
  if (s === "double" || s === "doble") return 2;
  if (s === "1.5" || s === "1,5" || s.startsWith("one and a half")) return 1.5;
  const n = parseNum(v);
  return n === 2 || n === 1.5 ? n : undefined;
}

/** A contest from a note's properties. Every property is optional and a wrong one is ignored. */
export function parseContest(path: string, name: string, fm: Record<string, unknown>): Contest {
  const list = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;/]/) : []).map((x) => (typeof x === "string" ? langCode(x) : "")).filter(Boolean);
  const c: Contest = { path, name: str(fm.title) ?? name, languages: list(fm.languages ?? fm.language) };
  const set = <K extends keyof Contest>(k: K, v: Contest[K] | undefined | null) => { if (v !== undefined && v !== null) c[k] = v; };
  set("deadline", parseDay(fm.deadline));
  set("opens", parseDay(fm.opens));
  if (str(fm.recurs)?.toLowerCase() === "yearly" || str(fm.recurs)?.toLowerCase() === "anual") c.recurs = "yearly";
  set("wordMin", parseNum(fm.word_min));
  set("wordMax", parseNum(fm.word_max));
  set("anonymous", parseBool(fm.anonymous));
  set("fee", parseNum(fm.fee));
  set("prize", str(fm.prize));
  set("url", str(fm.url));
  set("country", str(fm.country));
  set("theme", str(fm.theme));
  set("simultaneous", parseBool(fm.simultaneous));
  set("font", fontOf(fm.font));
  set("spacing", spacingOf(fm.spacing));
  const page = (str(fm.page_size) ?? "").toLowerCase();
  if (page === "letter" || page === "a4") c.page = page;
  return c;
}

/** Yearly contests whose dates have passed move to next year, so "opens in 23 days" appears ahead of time. */
export function rollContest(c: Contest, today: string): Contest {
  if (c.recurs !== "yearly" || !c.deadline || c.deadline >= today) return c;
  let k = 1;
  while (addYears(c.deadline, k) < today && k < 200) k++;
  const out = { ...c, deadline: addYears(c.deadline, k) };
  if (c.opens) out.opens = addYears(c.opens, k);
  return out;
}

/** Deadlines inside the next `window` days, and contests that open inside it, soonest first. */
export function upcoming(contests: Contest[], today: string, window: number): { contest: Contest; kind: "deadline" | "opens"; day: string; days: number }[] {
  const out: { contest: Contest; kind: "deadline" | "opens"; day: string; days: number }[] = [];
  for (const c of contests) {
    if (c.deadline) {
      const d = daysBetween(today, c.deadline);
      if (d >= 0 && d <= window) out.push({ contest: c, kind: "deadline", day: c.deadline, days: d });
    }
    if (c.opens) {
      const d = daysBetween(today, c.opens);
      if (d > 0 && d <= window) out.push({ contest: c, kind: "opens", day: c.opens, days: d });
    }
  }
  return out.sort((a, b) => a.days - b.days || a.contest.name.localeCompare(b.contest.name));
}

/** The nearest deadline that has not passed. */
export function nextDeadline(contests: Contest[], today: string): { contest: Contest; days: number } | null {
  let best: { contest: Contest; days: number } | null = null;
  for (const c of contests) {
    if (!c.deadline) continue;
    const d = daysBetween(today, c.deadline);
    if (d >= 0 && (!best || d < best.days)) best = { contest: c, days: d };
  }
  return best;
}

export const inDays = (n: number): string => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/* ---------- preflight ---------- */

export type Level = "pass" | "warn" | "fail";

export interface LayoutFix { layout?: "manuscript" | "contest"; font?: "times" | "courier" | "arial"; spacing?: number; page?: "letter" | "a4" }

export interface PreflightRow { id: "words" | "anonymity" | "language" | "layout" | "deadline" | "opens"; level: Level; text: string; fix?: LayoutFix }

export interface PreflightInput {
  /** Words in the manuscript, counted as the export counts them. */
  words: number;
  lang: "es" | "en";
  /** The title and text that are printed. */
  text: string;
  /** The note's properties (not printed, but they travel with the note). */
  props?: string;
  /** Your name and contact lines. */
  identities: string[];
  layout: "manuscript" | "contest";
  font: "times" | "courier" | "arial";
  spacing: number;
  page: "letter" | "a4";
  today: string;
}

const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
const plural = (n: number, one: string, many = one + "s"): string => `${fmt(n)} ${n === 1 ? one : many}`;
const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Which of the given names or contact details appear in the text (case and accents ignored). */
export function findIdentities(text: string, identities: string[]): { what: string; count: number }[] {
  const hay = fold(text);
  const out: { what: string; count: number }[] = [];
  const seen = new Set<string>();
  for (const raw of identities) {
    const what = raw.trim();
    if (what.length < 3 || seen.has(what)) continue;
    seen.add(what);
    const needle = fold(what);
    let count = 0, at = 0;
    for (;;) {
      const i = hay.indexOf(needle, at);
      if (i < 0) break;
      // whole words only: "Ana" inside "banana" doesn't count
      const before = i === 0 ? "" : hay[i - 1], after = hay[i + needle.length] ?? "";
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) count++;
      at = i + needle.length;
    }
    if (count) out.push({ what, count });
  }
  return out;
}

export function preflight(c: Contest, p: PreflightInput): PreflightRow[] {
  const rows: PreflightRow[] = [];

  if (c.wordMin !== undefined || c.wordMax !== undefined) {
    const lim = c.wordMax !== undefined ? `${fmt(c.wordMax)}` : "";
    if (c.wordMax !== undefined && p.words > c.wordMax) rows.push({ id: "words", level: "fail", text: `${plural(p.words, "word")}: ${fmt(p.words - c.wordMax)} over the limit of ${lim}.` });
    else if (c.wordMin !== undefined && p.words < c.wordMin) rows.push({ id: "words", level: "fail", text: `${plural(p.words, "word")}: ${fmt(c.wordMin - p.words)} under the minimum of ${fmt(c.wordMin)}.` });
    else rows.push({ id: "words", level: "pass", text: c.wordMax !== undefined ? `${fmt(p.words)} of ${lim} words.` : `${plural(p.words, "word")}, above the minimum of ${fmt(c.wordMin as number)}.` });
  }

  if (c.anonymous === true) {
    const found = findIdentities(p.text, p.identities);
    const inProps = found.length ? [] : findIdentities(p.props ?? "", p.identities);
    if (inProps.length) rows.push({ id: "anonymity", level: "warn", text: `Not in the text, but in the note's properties: ${inProps.map((f) => `“${f.what}”`).join(", ")}. They are not exported; remove them before sharing the note.` });
    else if (found.length) rows.push({ id: "anonymity", level: "fail", text: `Anonymous entry, but ${found.map((f) => `“${f.what}” appears ${f.count === 1 ? "once" : f.count + " times"}`).join(" and ")}.` });
    else if (!p.identities.some((x) => x.trim().length >= 3)) rows.push({ id: "anonymity", level: "warn", text: "Anonymous entry. Add your name in the settings so it can be searched for in the text." });
    else rows.push({ id: "anonymity", level: "pass", text: "Anonymous entry: your name and contact details are not in the text." });
    if (p.layout !== "contest") rows.push({ id: "anonymity", level: "warn", text: "Anonymous entry: use the contest layout, which leaves your name off every page.", fix: { layout: "contest" } });
  }

  if (c.languages.length) {
    if (c.languages.includes(p.lang)) rows.push({ id: "language", level: "pass", text: `Written in ${langName(p.lang)}, which the contest accepts.` });
    else rows.push({ id: "language", level: "fail", text: `Written in ${langName(p.lang)}; the contest accepts ${c.languages.map(langName).join(" or ")}.` });
  }

  const fix: LayoutFix = {};
  const diffs: string[] = [];
  const FONT = { times: "Times New Roman", courier: "Courier", arial: "Arial" };
  if (c.font && c.font !== p.font) { fix.font = c.font; diffs.push(`font ${FONT[c.font]}`); }
  if (c.spacing && c.spacing !== p.spacing) { fix.spacing = c.spacing; diffs.push(c.spacing === 2 ? "double spacing" : "1.5 line spacing"); }
  if (c.page && c.page !== p.page) { fix.page = c.page; diffs.push(`${c.page === "a4" ? "A4" : "Letter"} paper`); }
  if (c.font || c.spacing || c.page) {
    if (diffs.length) rows.push({ id: "layout", level: "warn", text: `The contest asks for ${diffs.join(", ")}.`, fix });
    else rows.push({ id: "layout", level: "pass", text: "Font, spacing and page size match the contest." });
  }

  if (c.deadline) {
    const d = daysBetween(p.today, c.deadline);
    if (d < 0) rows.push({ id: "deadline", level: "fail", text: `The deadline (${shortDay(c.deadline, p.today)}) passed ${plural(-d, "day")} ago.` });
    else if (d <= 7) rows.push({ id: "deadline", level: "warn", text: `Deadline ${shortDay(c.deadline, p.today)}, ${inDays(d)}.` });
    else rows.push({ id: "deadline", level: "pass", text: `Deadline ${shortDay(c.deadline, p.today)}, ${inDays(d)}.` });
  }
  if (c.opens) {
    const d = daysBetween(p.today, c.opens);
    if (d > 0) rows.push({ id: "opens", level: "warn", text: `Entries open ${shortDay(c.opens, p.today)}, ${inDays(d)}.` });
  }
  return rows;
}

/** The worst level among rows. */
export const worst = (rows: PreflightRow[]): Level => (rows.some((r) => r.level === "fail") ? "fail" : rows.some((r) => r.level === "warn") ? "warn" : "pass");

/* ---------- pipeline, warnings, totals ---------- */

export interface Entry { path: string; title: string; sub: Submission }

/** Days the answer usually takes at each venue (median of decided submissions that have both days). */
export function usualWait(entries: Entry[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const { sub } of entries) {
    if (!sub.sent || !sub.decided || (sub.status !== "accepted" && sub.status !== "declined")) continue;
    const key = sub.venuePath || sub.venue.toLowerCase();
    slot(by, key, () => []).push(Math.max(0, daysBetween(sub.sent, sub.decided)));
  }
  const out = new Map<string, number>();
  for (const [k, v] of by) { v.sort((a, b) => a - b); out.set(k, v[Math.floor((v.length - 1) / 2)]); }
  return out;
}

export interface Pipeline { planned: Entry[]; waiting: (Entry & { days: number; usual?: number })[]; decided: Entry[] }

export function pipeline(entries: Entry[], today: string): Pipeline {
  const usual = usualWait(entries);
  const planned = entries.filter((e) => e.sub.status === "planned").sort((a, b) => (a.sub.sent ?? "9").localeCompare(b.sub.sent ?? "9"));
  const waiting = entries.filter((e) => isOut(e.sub)).map((e) => ({ ...e, days: e.sub.sent ? Math.max(0, daysBetween(e.sub.sent, today)) : 0, usual: usual.get(e.sub.venuePath || e.sub.venue.toLowerCase()) }))
    .sort((a, b) => b.days - a.days);
  const decided = entries.filter((e) => isDecided(e.sub)).sort((a, b) => (b.sub.decided ?? b.sub.sent ?? "").localeCompare(a.sub.decided ?? a.sub.sent ?? ""));
  return { planned, waiting, decided };
}

export interface Warning { path: string; title: string; text: string }

/** Things to look at: accepted here but still out elsewhere, or sent to a venue that bans simultaneous entries while out elsewhere. */
export function storyWarnings(entries: Entry[], simultaneous: (venuePath: string | undefined) => boolean | undefined): Warning[] {
  const out: Warning[] = [];
  const byStory = new Map<string, Entry[]>();
  for (const e of entries) slot(byStory, e.path, () => []).push(e);
  for (const [path, list] of byStory) {
    const title = list[0].title;
    const accepted = list.filter((e) => e.sub.status === "accepted");
    const open = list.filter((e) => isOut(e.sub));
    for (const a of accepted) {
      const others = open.filter((o) => o !== a);
      if (others.length) out.push({ path, title, text: `Accepted by ${a.sub.venue}, but still out at ${others.map((o) => o.sub.venue).join(", ")}. Withdraw?` });
    }
    if (open.length > 1) {
      for (const o of open) {
        if (simultaneous(o.sub.venuePath) === false) out.push({ path, title, text: `${o.sub.venue} does not allow simultaneous submissions, and “${title}” is also out at ${open.filter((x) => x !== o).map((x) => x.sub.venue).join(", ")}.` });
      }
    }
  }
  return out;
}

export interface Totals { sent: number; accepted: number; declined: number; fees: number }

/** Counts and fees, overall and by year of sending. Planned entries count for nothing. */
export function totals(entries: Entry[]): { all: Totals; byYear: Map<string, Totals> } {
  const mk = (): Totals => ({ sent: 0, accepted: 0, declined: 0, fees: 0 });
  const all = mk();
  const byYear = new Map<string, Totals>();
  for (const { sub } of entries) {
    if (sub.status === "planned") continue;
    const year = (sub.sent ?? sub.decided ?? "").slice(0, 4) || "—";
    const y = slot(byYear, year, mk);
    for (const t of [all, y]) {
      t.sent++;
      if (sub.status === "accepted") t.accepted++;
      if (sub.status === "declined") t.declined++;
      t.fees += sub.fee ?? 0;
    }
  }
  return { all, byYear };
}

/* ---------- CSV import ---------- */

/** Parses CSV text (commas or semicolons, quoted fields, CRLF, a leading byte-order mark). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ";" : (firstLine.match(/\t/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

const HEADERS: Record<string, string[]> = {
  name: ["name", "nombre", "contest", "concurso", "venue", "title", "titulo", "magazine", "revista"],
  deadline: ["deadline", "fecha_limite", "cierre", "closes", "closing", "due"],
  opens: ["opens", "open", "apertura", "opening", "opening_date"],
  recurs: ["recurs", "recurring", "anual", "repeats"],
  word_min: ["word_min", "min_words", "minimum_words", "palabras_minimas", "min"],
  word_max: ["word_max", "max_words", "maximum_words", "palabras_maximas", "max", "words"],
  languages: ["languages", "language", "idiomas", "idioma", "lang"],
  anonymous: ["anonymous", "anonimo", "blind"],
  fee: ["fee", "tarifa", "inscripcion", "entry_fee", "cuota"],
  prize: ["prize", "premio"],
  url: ["url", "web", "link", "website", "enlace", "sitio"],
  country: ["country", "pais"],
  theme: ["theme", "tema"],
  simultaneous: ["simultaneous", "simultaneas", "simultaneo", "simultaneous_submissions"],
  font: ["font", "fuente", "tipografia"],
  spacing: ["spacing", "interlineado", "line_spacing"],
  page_size: ["page_size", "page", "papel", "tamano_de_pagina", "paper"],
};

const headerKey = (h: string): string => fold(h).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Property values of one contest, ready for a note. Unknown columns are ignored. */
export type ContestProps = Record<string, string | number | boolean | string[]>;

export function contestsFromCsv(text: string): { contests: ContestProps[]; skipped: number; unknown: string[] } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { contests: [], skipped: 0, unknown: [] };
  const cols: (string | null)[] = rows[0].map((h) => { const k = headerKey(h); return Object.keys(HEADERS).find((p) => HEADERS[p].includes(k)) ?? null; });
  const unknown = rows[0].filter((_, i) => !cols[i] && rows[0][i]);
  const contests: ContestProps[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const props: ContestProps = {};
    cols.forEach((p, i) => { if (p && r[i]) props[p] = r[i]; });
    if (!props.name) { skipped++; continue; }
    const out: ContestProps = { name: String(props.name) };
    const day = (k: string) => { const d = parseDay(props[k]); if (d) out[k] = d; };
    day("deadline"); day("opens");
    const rec = str(props.recurs)?.toLowerCase();
    if (rec === "yearly" || rec === "anual" || rec === "yes" || rec === "true" || rec === "sí" || rec === "si") out.recurs = "yearly";
    for (const k of ["word_min", "word_max", "fee"]) { const n = parseNum(props[k]); if (n !== undefined) out[k] = n; }
    if (props.languages) out.languages = String(props.languages).split(/[,;/|]/).map(langCode).filter(Boolean);
    for (const k of ["anonymous", "simultaneous"]) { const b = parseBool(props[k]); if (b !== undefined) out[k] = b; }
    for (const k of ["prize", "url", "country", "theme"]) if (props[k]) out[k] = String(props[k]);
    const font = fontOf(props.font); if (font) out.font = font;
    const sp = spacingOf(props.spacing); if (sp) out.spacing = sp;
    const pg = (str(props.page_size) ?? "").toLowerCase(); if (pg === "letter" || pg === "a4") out.page_size = pg;
    contests.push(out);
  }
  return { contests, skipped, unknown };
}

/* ---------- contest notes ---------- */

const PROP_ORDER = ["deadline", "opens", "recurs", "word_min", "word_max", "languages", "anonymous", "fee", "prize", "url", "country", "theme", "simultaneous", "font", "spacing", "page_size"];

function yamlValue(v: string | number | boolean | string[]): string {
  if (Array.isArray(v)) return `[${v.map((x) => yamlValue(x)).join(", ")}]`;
  if (typeof v !== "string") return String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return /^[A-Za-z][\w .'/()-]*$/.test(v) && !/^(true|false|yes|no|null|on|off|y|n)$/i.test(v) && !/\s$/.test(v) ? v : JSON.stringify(v);
}

/** The text of a contest note. With `blank`, every property is listed so the writer can fill it in. */
export function contestNote(props: ContestProps, blank = false): string {
  const lines = ["---", "type: contest"];
  for (const k of PROP_ORDER) {
    const v = props[k];
    if (v === undefined || v === "") { if (blank) lines.push(`${k}:`); continue; }
    lines.push(`${k}: ${yamlValue(v)}`);
  }
  lines.push("---", "", "## Rules", "", "", "## Notes", "");
  return lines.join("\n");
}

/** A file name for a contest note. */
export const contestFileName = (name: string): string => name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Contest";

/* ---------- calendar file ---------- */

const icsEscape = (s: string): string => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function fold75(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = " " + rest.slice(74); }
  out.push(rest);
  return out.join("\r\n");
}

/** An iCalendar file with one all-day event per deadline (and per opening day). Works offline, in any calendar app. */
export function buildIcs(contests: Contest[], nowIso: string, today: string): string {
  const stamp = nowIso.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Authors Toolbox//Contests//EN", "CALSCALE:GREGORIAN"];
  for (const c of contests) {
    for (const [kind, day] of [["deadline", c.deadline], ["opens", c.opens]] as const) {
      if (!day || day < today) continue;
      const compact = (d: string) => d.replace(/-/g, "");
      lines.push("BEGIN:VEVENT", `UID:${hash(c.path)}-${kind}-${compact(day)}@authors-toolbox`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(addDays(day, 1))}`,
        `SUMMARY:${icsEscape(kind === "deadline" ? `Deadline: ${c.name}` : `Entries open: ${c.name}`)}`);
      if (c.url) lines.push(`URL:${c.url}`);
      if (kind === "deadline") lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(`Deadline in a week: ${c.name}`)}`, "TRIGGER:-P7D", "END:VALARM");
      lines.push("END:VEVENT");
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold75).join("\r\n") + "\r\n";
}

/** A submissions table as CSV, for a spreadsheet. */
export function submissionsCsv(entries: Entry[]): string {
  const q = (v: unknown): string => { const s = v === undefined ? "" : typeof v === "string" ? v : typeof v === "number" ? String(v) : ""; return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["story", "venue", "status", "sent", "decided", "fee", "notes"];
  const rows = entries.map((e) => [e.title, e.sub.venue, e.sub.status, e.sub.sent, e.sub.decided, e.sub.fee, e.sub.notes].map(q).join(","));
  return [head.join(","), ...rows].join("\n") + "\n";
}
