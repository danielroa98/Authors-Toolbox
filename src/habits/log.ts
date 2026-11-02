import type { DailyEntry, DailyLog } from "../constants";

/* ======================================================================
   WRITING HISTORY — pure functions over the daily log:
   daily[YYYY-MM-DD][notePath] = { s: words at the first visit that day, l: latest count }.
   "Words written" counts what each note grew by (deletions don't subtract from a day's work).
   ====================================================================== */

/** How many days of history are kept. */
export const HISTORY_DAYS = 400;

export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

/** Words written in one note on one day. */
export const grew = (e: DailyEntry): number => Math.max(0, e.l - e.s);

/** Words revised in one note on one day. */
export const revised = (e: DailyEntry): number => e.r ?? 0;

/** Words revised on a day, across all notes. */
export function revisedOn(log: DailyLog, key: string): number {
  let t = 0;
  for (const e of Object.values(log[key] ?? {})) t += revised(e);
  return t;
}

/** Words written on a day, across all notes. */
export function writtenOn(log: DailyLog, key: string): number {
  const day = log[key];
  if (!day) return 0;
  let t = 0;
  for (const e of Object.values(day)) t += grew(e);
  return t;
}

/** The last `n` day keys, oldest first, ending today. */
export function lastDays(today: string, n: number): string[] {
  const out: string[] = [];
  for (let k = n - 1; k >= 0; k--) out.push(addDays(today, -k));
  return out;
}

/** Drop days older than the history window. Returns true when something was removed. */
export function prune(log: DailyLog, today: string, keep = HISTORY_DAYS): boolean {
  const oldest = addDays(today, -keep);
  let changed = false;
  for (const k of Object.keys(log)) if (k < oldest) { delete log[k]; changed = true; }
  return changed;
}

/** Move a note's history to its new path after a rename. */
export function renamePath(log: DailyLog, from: string, to: string): boolean {
  let changed = false;
  for (const day of Object.values(log)) {
    if (day[from]) { day[to] = day[from]; delete day[from]; changed = true; }
  }
  return changed;
}

/**
 * Current and best streak: consecutive days that reach the daily goal (any writing when there's no goal).
 * Today only extends the streak once it's reached; not having written yet today doesn't break it.
 */
export function streaks(log: DailyLog, today: string, goal: number, revision = false): { current: number; best: number; todayDone: boolean } {
  const target = Math.max(1, goal);
  const ok = (k: string) => writtenOn(log, k) >= target || (revision && revisedOn(log, k) >= target);
  const keys = Object.keys(log).sort();
  let best = 0, run = 0, prev = "";
  for (const k of keys) {
    if (!ok(k)) { run = 0; prev = k; continue; }
    run = prev && addDays(prev, 1) === k && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  }
  const todayDone = ok(today);
  let current = 0;
  for (let k = todayDone ? today : addDays(today, -1); ok(k); k = addDays(k, -1)) current++;
  return { current, best: Math.max(best, current), todayDone };
}

/** Monday of the week containing `key`. */
export function weekStart(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const day = new Date(y, m - 1, d).getDay();   // 0 = Sunday
  return addDays(key, -((day + 6) % 7));
}

export interface Totals { today: number; week: number; month: number; last30: number; all: number; days: number; revisedToday: number; revisedWeek: number; revisedMonth: number }

export function totals(log: DailyLog, today: string): Totals {
  const ws = weekStart(today), ms = today.slice(0, 8) + "01", d30 = addDays(today, -29);
  const t: Totals = { today: 0, week: 0, month: 0, last30: 0, all: 0, days: 0, revisedToday: 0, revisedWeek: 0, revisedMonth: 0 };
  for (const k of Object.keys(log)) {
    const w = writtenOn(log, k), r = revisedOn(log, k);
    if (k === today) t.revisedToday += r;
    if (k >= ws && k <= today) t.revisedWeek += r;
    if (k >= ms && k <= today) t.revisedMonth += r;
    if (w > 0) t.days++;
    t.all += w;
    if (k === today) t.today += w;
    if (k >= ws && k <= today) t.week += w;
    if (k >= ms && k <= today) t.month += w;
    if (k >= d30 && k <= today) t.last30 += w;
  }
  return t;
}

/** Words written per group (genre, form, project) between two days, inclusive. A note in two groups counts for both. */
export function wordsByGroup(log: DailyLog, from: string, to: string, groupsOf: (path: string) => string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, day] of Object.entries(log)) {
    if (k < from || k > to) continue;
    for (const [path, e] of Object.entries(day)) {
      const w = grew(e);
      if (!w) continue;
      for (const g of groupsOf(path)) out.set(g, (out.get(g) ?? 0) + w);
    }
  }
  return out;
}

/** Words written per day over a range, grouped by week when `weekly`. */
export function series(log: DailyLog, today: string, days: number, weekly: boolean): { label: string; key: string; words: number; revised: number }[] {
  const keys = lastDays(today, days);
  if (!weekly) return keys.map((k) => ({ key: k, label: k.slice(5), words: writtenOn(log, k), revised: revisedOn(log, k) }));
  const weeks = new Map<string, { words: number; revised: number }>();
  for (const k of keys) {
    const w = weekStart(k), e = weeks.get(w) ?? { words: 0, revised: 0 };
    e.words += writtenOn(log, k); e.revised += revisedOn(log, k);
    weeks.set(w, e);
  }
  return [...weeks.entries()].map(([k, e]) => ({ key: k, label: k.slice(5), words: e.words, revised: e.revised }));
}

/* ---------- goals ---------- */

/** "horror: 5000" per line → { horror: 5000 }. Names are compared without case or accents. */
export function parseGenreGoals(text: string): Map<string, { name: string; words: number }> {
  const out = new Map<string, { name: string; words: number }>();
  for (const line of text.split("\n")) {
    const m = /^\s*(.+?)\s*[:=]\s*([\d.,\s]+)\s*$/.exec(line);
    const words = m ? parseInt(m[2].replace(/[.,\s]/g, ""), 10) : 0;
    if (m && words > 0) out.set(foldName(m[1]), { name: m[1], words });
  }
  return out;
}

/** Lowercase, accents removed: how genre names are matched with each other. */
export const foldName = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Progress towards a goal: words so far, the goal, and the share reached (can pass 100). */
export function progress(done: number, goal: number): { done: number; goal: number; pct: number } {
  return { done, goal, pct: goal > 0 ? Math.round((done / goal) * 100) : 0 };
}

/* ---------- calendar heatmap ---------- */

/** Word counts where each of the four stronger colours starts (the first is "any writing"). With a daily goal: half of it, the goal, one and a half times it; without: quarters of the best day. */
export function heatSteps(goal: number, best: number): [number, number, number, number] {
  if (goal > 0) return [1, Math.max(2, Math.round(goal / 2)), goal, Math.round(goal * 1.5)];
  const b = Math.max(4, best);
  return [1, Math.round(b / 4) + 1, Math.round(b / 2) + 1, Math.round((b * 3) / 4) + 1];
}

/** 0 for no writing, 1–4 for stronger days. */
export function heatLevel(words: number, steps: readonly number[]): 0 | 1 | 2 | 3 | 4 {
  if (words <= 0) return 0;
  let level = 0;
  for (let i = 0; i < steps.length; i++) if (words >= steps[i]) level = i + 1;
  return Math.max(1, level) as 1 | 2 | 3 | 4;
}

/** Weeks (Monday first) ending with the week of `today`, each with seven days; days after today are null. */
export function calendarWeeks(log: DailyLog, today: string, weeks: number): { key: string; words: number }[][] {
  const start = addDays(weekStart(today), -7 * (weeks - 1));
  const out: { key: string; words: number }[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: { key: string; words: number }[] = [];
    for (let d = 0; d < 7; d++) {
      const key = addDays(start, w * 7 + d);
      col.push({ key, words: key > today ? -1 : writtenOn(log, key) });
    }
    out.push(col);
  }
  return out;
}
