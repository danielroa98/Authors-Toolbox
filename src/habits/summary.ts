import type { DailyLog } from "../constants";
import { addDays, streaks, totals, weekStart, writtenOn } from "./log";

/* ======================================================================
   THE DASHBOARD IN SENTENCES — what the numbers mean, in plain words.
   Pure functions over the daily log.
   ====================================================================== */

const n = (v: number) => Math.round(v).toLocaleString();
const days = (v: number) => `${v} ${v === 1 ? "day" : "days"}`;
const words = (v: number) => `${n(v)} ${Math.round(v) === 1 ? "word" : "words"}`;

export interface SummaryGoals { dailyGoal: number; weeklyGoal: number; monthlyGoal: number; revisionStreak: boolean }

/** Days of this week (Monday to today) with some writing. */
export function weekDays(log: DailyLog, today: string): number {
  let c = 0;
  for (let k = weekStart(today); k <= today; k = addDays(k, 1)) if (writtenOn(log, k) > 0) c++;
  return c;
}

/** Three sentences: today, this week, the streak. */
export function summarize(log: DailyLog, today: string, g: SummaryGoals): string[] {
  const t = totals(log, today);
  const st = streaks(log, today, g.dailyGoal, g.revisionStreak);
  const out: string[] = [];

  if (g.dailyGoal > 0) {
    if (t.today >= g.dailyGoal) out.push(`Today: ${words(t.today)}. You reached your daily goal of ${n(g.dailyGoal)}.`);
    else if (t.today > 0) out.push(`Today: ${words(t.today)}. ${words(g.dailyGoal - t.today)} to go to reach your daily goal of ${n(g.dailyGoal)}.`);
    else if (g.revisionStreak && t.revisedToday > 0) out.push(`Today: no new words yet, ${words(t.revisedToday)} revised.`);
    else out.push(`You haven't written yet today. Your daily goal is ${n(g.dailyGoal)} words.`);
  } else {
    out.push(t.today > 0 ? `Today: ${words(t.today)}.` : "You haven't written yet today.");
  }

  const wd = weekDays(log, today);
  if (t.week > 0) {
    const share = g.weeklyGoal > 0 ? ` That is ${Math.round((t.week / g.weeklyGoal) * 100)}% of your weekly goal of ${n(g.weeklyGoal)}.` : "";
    out.push(`This week: ${words(t.week)} on ${days(wd)}.${share}`);
  } else {
    out.push("No words yet this week.");
  }

  const goalWords = Math.max(1, g.dailyGoal);
  if (st.current > 0) {
    if (st.todayDone) out.push(`Streak: ${days(st.current)} in a row.`);
    else {
      const left = Math.max(1, g.dailyGoal - t.today);
      const need = g.dailyGoal > 0 ? `Write ${n(left)} more ${left === 1 ? "word" : "words"} today` : "Write something today";
      out.push(`Streak: ${days(st.current)} in a row. ${need} to make it ${st.current + 1}.`);
    }
  } else {
    out.push(g.dailyGoal > 0 ? `Write ${words(goalWords)} today to start a streak.` : "Write something today to start a streak.");
  }
  return out;
}

export interface Leader { name: string; pct: number }

/**
 * The group that gets the most words: in a recent period and over everything in the writing folders.
 * `skip` leaves a group out (works with no genre).
 */
export function leaders(recent: Map<string, number>, library: Map<string, number>, skip = ""): { recent: Leader | null; all: Leader | null } {
  const pick = (m: Map<string, number>): Leader | null => {
    let total = 0, best = "", bestW = 0;
    for (const [k, v] of m) {
      if (k === skip) continue;
      total += v;
      if (v > bestW || (v === bestW && v > 0 && k.localeCompare(best) < 0)) { best = k; bestW = v; }
    }
    return bestW > 0 ? { name: best, pct: Math.round((bestW / total) * 100) } : null;
  };
  return { recent: pick(recent), all: pick(library) };
}

/** Plain-text rows for the chart (a table alternative for screen readers): date, words, revised. */
export function chartRows(data: { key: string; words: number; revised: number }[]): string[][] {
  return data.map((d) => [d.key, n(d.words), n(d.revised)]);
}
