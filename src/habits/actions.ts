import { Notice, TFile, TFolder, normalizePath } from "obsidian";
import { GenreModal } from "./genre-modal";
import { genresOf } from "./genres";
import { StatusModal } from "./status-modal";
import { WORK_STATUS_NAME, statusOf } from "./status";
import type { WorkStatus } from "./status";
import { HISTORY_DAYS, dayKey, prune, streaks } from "./log";
import { SprintSummaryModal, StartSprintModal, fmtClock, sprintWords } from "./sprint";
import type { SprintRecord } from "./sprint";
import { HabitsView, VIEW_HABITS, filesIn } from "./view";
import { todayKey } from "../view/helpers";
import type AuthorsToolbox from "../main";

export function trackDaily(plugin: AuthorsToolbox, path: string, wordCount: number): void {
  const d = plugin.prefs.daily || (plugin.prefs.daily = {});
  const key = todayKey();
  // keep about 13 months of history for the writing-habits dashboard
  if (prune(d, key, HISTORY_DAYS)) plugin.saveSettingsSoon();
  const day = d[key] || (d[key] = {});
  const e = day[path];
  if (!e) { day[path] = { s: wordCount, l: wordCount }; plugin.saveSettingsSoon(); }
  else if (e.l !== wordCount) { e.l = wordCount; plugin.saveSettingsSoon(); }
}

export async function openHabits(plugin: AuthorsToolbox): Promise<void> {
  const ws = plugin.app.workspace;
  const existing = ws.getLeavesOfType(VIEW_HABITS)[0];
  const leaf = existing ?? ws.getLeaf("tab");
  if (!existing) await leaf.setViewState({ type: VIEW_HABITS, active: true });
  await ws.revealLeaf(leaf);
}

export function habitViews(plugin: AuthorsToolbox): HabitsView[] {
  return plugin.app.workspace.getLeavesOfType(VIEW_HABITS).map((l) => l.view).filter((v): v is HabitsView => v instanceof HabitsView);
}

/** Markdown notes in the writing folders (setting), or the story folders and the scripts folder. */
export function writingFiles(plugin: AuthorsToolbox): TFile[] {
  const lines = (plugin.prefs.writingFolders.trim() ? plugin.prefs.writingFolders : `${plugin.prefs.storyFolders}\n${plugin.prefs.scriptsFolder}`)
    .split(/[\n,]/).map((x) => normalizePath(x.trim())).filter((x) => x && x !== "/");
  const folders = lines.map((p) => plugin.app.vault.getAbstractFileByPath(p)).filter((f): f is TFolder => f instanceof TFolder);
  return filesIn(folders);
}

/** Genres already used in the writing folders, for the genre picker. */
export function knownGenres(plugin: AuthorsToolbox): string[] {
  const out = new Set<string>();
  for (const f of plugin.writingFiles()) for (const g of genresOf(plugin.app.metadataCache.getFileCache(f)?.frontmatter)) out.add(g);
  return [...out];
}

export function openGenre(plugin: AuthorsToolbox, file: TFile, after?: () => void): void {
  const fm = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
  new GenreModal(plugin.app, file.basename, genresOf(fm), plugin.knownGenres(), (genres) => {
    void plugin.app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
      for (const k of ["genres", "género", "genero"]) delete f[k];
      if (genres.length) f.genre = genres; else delete f.genre;
    }).then(() => { new Notice(genres.length ? `Genre: ${genres.join(", ")}` : "Genre removed."); after?.(); });
  }).open();
}

/** Set (or remove) the `status` property of a note. */
export async function setStatus(plugin: AuthorsToolbox, file: TFile, status: WorkStatus | null): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
    for (const k of ["estado", "estatus"]) delete f[k];
    if (status) f.status = status; else delete f.status;
  });
  new Notice(status ? `Status: ${WORK_STATUS_NAME[status]}` : "Status removed.");
}

export function openStatus(plugin: AuthorsToolbox, file: TFile, after?: () => void, suggested: WorkStatus | null = null): void {
  const current = statusOf(plugin.app.metadataCache.getFileCache(file)?.frontmatter);
  new StatusModal(plugin.app, file.basename, current, suggested, (s) => { void setStatus(plugin, file, s).then(() => after?.()); }).open();
}

export function openSprint(plugin: AuthorsToolbox): void {
  if (plugin.sprint) { new Notice("A sprint is already running."); return; }
  new StartSprintModal(plugin.app, plugin.prefs.sprintMinutes || 25, plugin.prefs.sprintTarget, (minutes, target) => plugin.startSprint(minutes, target)).open();
}

export function startSprint(plugin: AuthorsToolbox, minutes: number, target: number): void {
  // make sure the current note's count is in the log before taking the starting point
  if (plugin.target) plugin.refresh();
  const today = dayKey(new Date());
  const log = plugin.prefs.daily ?? {};
  let start = 0;
  for (const e of Object.values(log[today] ?? {})) start += Math.max(0, e.l - e.s);
  plugin.sprint = { start: Date.now(), minutes, target, startDay: today, startWords: start };
  plugin.prefs.sprintMinutes = minutes; plugin.prefs.sprintTarget = target;
  void plugin.saveSettings();
  new Notice(`Sprint started: ${minutes} min${target ? `, ${target} words` : ""}. Go!`);
  plugin.sprintTick();
}

export function finishSprint(plugin: AuthorsToolbox, early: boolean): void {
  const sp = plugin.sprint;
  if (!sp) return;
  if (plugin.target) plugin.refresh();
  plugin.sprint = null;
  const words = sprintWords(plugin.prefs.daily ?? {}, sp, dayKey(new Date()));
  const elapsed = Math.min(sp.minutes, (Date.now() - sp.start) / 60000);
  const rec: SprintRecord = { start: new Date(sp.start).toISOString(), minutes: sp.minutes, elapsed, target: sp.target, words };
  const best = (plugin.prefs.sprints ?? []).reduce((a, r) => Math.max(a, r.words), 0);
  if (elapsed >= 1 || words > 0) {
    plugin.prefs.sprints = [...(plugin.prefs.sprints ?? []), rec].slice(-200);
    void plugin.saveSettings();
  }
  plugin.statusEl?.setText("");
  new SprintSummaryModal(plugin.app, rec, best, early).open();
  plugin.renderPanels();
  plugin.habitViews().forEach((v) => v.render());
}

/** Runs every second: updates the countdown and ends the sprint on time. */
export function sprintTick(plugin: AuthorsToolbox): void {
  const sp = plugin.sprint;
  if (!sp) return;
  const left = sp.start + sp.minutes * 60000 - Date.now();
  if (left <= 0) { plugin.finishSprint(false); return; }
  const words = sprintWords(plugin.prefs.daily ?? {}, sp, dayKey(new Date()));
  const text = `Sprint ${fmtClock(left)} · ${words}${sp.target ? `/${sp.target}` : ""} words`;
  plugin.statusEl?.setText(text);
  // live countdown in the writing panel and the habits dashboard
  for (const el of [...plugin.panels().map((p) => p.contentEl), ...plugin.habitViews().map((v) => v.contentEl)]) {
    el.querySelectorAll(".at-sprint-clock").forEach((c) => c.setText(fmtClock(left)));
    el.querySelectorAll(".at-sprint-words").forEach((c) => c.setText(`${words}${sp.target ? ` / ${sp.target}` : ""}`));
  }
}

/** Streak and goal for the Stats tab. */
export function habitSummary(plugin: AuthorsToolbox): { goal: number; today: number; streak: number; todayDone: boolean } {
  const log = plugin.prefs.daily ?? {};
  const today = dayKey(new Date());
  let t = 0;
  for (const e of Object.values(log[today] ?? {})) t += Math.max(0, e.l - e.s);
  const st = streaks(log, today, plugin.prefs.dailyGoal, plugin.prefs.revisionStreak);
  return { goal: plugin.prefs.dailyGoal, today: t, streak: st.current, todayDone: st.todayDone };
}

export function todayWords(plugin: AuthorsToolbox, path: string): { total: number; note: number } {
  const day = (plugin.prefs.daily || {})[todayKey()] || {};
  let total = 0;
  for (const e of Object.values(day)) total += e.l - e.s;
  const e = day[path];
  return { total, note: e ? e.l - e.s : 0 };
}
