import { ItemView, TFile, TFolder, setIcon } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import type { DailyLog } from "../constants";
import { proseMap, words } from "../text/analysis";
import { NO_GENRE, formOf, genresOf, projectsOf } from "./genres";
import { poemLines } from "../poetry/metrics";
import { analyzeScript } from "../screenplay/fountain";
import { KINDS, KIND_NAME, WORK_STATUSES, WORK_STATUS_NAME, countStatuses, kindOf, statusOf, statusSentence, suggestStatus } from "./status";
import type { WorkKind, WorkStatus } from "./status";
import { chartRows, leaders, summarize } from "./summary";
import { ideaCount, ideaTarget, sequelOf } from "../ideas/ideas";
import { addDays, calendarWeeks, dayKey, foldName, heatLevel, heatSteps, parseGenreGoals, progress, series, streaks, totals, wordsByGroup } from "./log";
import { fmtClock, sprintWords } from "./sprint";
import { watchWidth } from "../view/helpers";
import type AuthorsToolbox from "../main";

/* ======================================================================
   WRITING HABITS — words per day, goal and streaks, sprints, and where the words go:
   by genre, by form and by project.
   ====================================================================== */

export const VIEW_HABITS = "authors-toolbox-habits";

interface Work {
  file: TFile; genres: string[]; form: string; projects: string[]; words: number;
  status: WorkStatus | null; kind: WorkKind;
  /** "34 lines", "~12 pages · 18 scenes"… */
  detail: string;
  /** What the submissions suggest, for works with no status. */
  suggested: { status: WorkStatus; why: string } | null;
  /** The work this one continues, from `sequel_of`. */
  sequelOf: string;
}

/** A note of ideas for a work. */
interface IdeaNote { file: TFile; target: string; count: number }

export type HabitsTab = "overview" | "works" | "ideas";
export const HABITS_TABS: [HabitsTab, string][] = [["overview", "Overview"], ["works", "Works"], ["ideas", "Ideas"]];

/** "2026-10-14 14:25" in local time. */
const localTime = (iso: string) => { const d = new Date(iso); return `${dayKey(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const fmt = (n: number) => Math.round(n).toLocaleString();
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export class HabitsView extends ItemView {
  private works: Work[] | null = null;
  private ideaNotes: IdeaNote[] = [];
  private loading = false;
  private stopWatching: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: AuthorsToolbox) { super(leaf); }
  getViewType(): string { return VIEW_HABITS; }
  getDisplayText(): string { return "Writing habits"; }
  getIcon(): string { return "flame"; }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("at-habits");
    this.stopWatching = watchWidth(this.contentEl);
    this.render();
    await this.loadWorks();
  }
  async onClose(): Promise<void> { this.stopWatching?.(); this.stopWatching = null; this.contentEl.empty(); await Promise.resolve(); }

  /** Read the works in the writing folders (counts, properties, status). */
  async loadWorks(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      const out: Work[] = [];
      const sent = new Map<string, { status: string; venue: string }[]>();
      try {
        for (const e of await this.plugin.submissions.store.all()) sent.set(e.path, [...(sent.get(e.path) ?? []), { status: e.sub.status, venue: e.sub.venue }]);
      } catch { /* no submissions yet: nothing to suggest */ }
      for (const f of this.plugin.writingFiles()) {
        const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
        if (typeof fm.type === "string" && ["hub", "anthology", "ideas"].includes(fm.type)) continue;
        const form = formOf(fm), kind = kindOf(form), status = statusOf(fm);
        // counting words (and analysing a script) is the slow part: redo it only for a note that changed
        const stamp = `${f.stat.mtime}:${f.stat.size}:${form}`;
        let counted = this.plugin.workCache.get(f.path);
        if (!counted || counted.stamp !== stamp) {
          const text = await this.app.vault.cachedRead(f);
          const words0 = proseMap(text).paras.reduce((t, p) => t + (p.kind === "heading" ? 0 : words(p.plain).length), 0);
          let detail = `${fmt(words0)} words`;
          if (kind === "poems") detail = `${fmt(poemLines(text).length)} lines`;
          else if (kind === "screenplays") { const a = analyzeScript(text, "en"); const pg = Math.max(1, Math.round(a.pages)); detail = `~${pg} ${pg === 1 ? "page" : "pages"} · ${a.scenes.length} ${a.scenes.length === 1 ? "scene" : "scenes"}`; }
          counted = { stamp, n: words0, detail };
          this.plugin.workCache.set(f.path, counted);
        }
        const { n, detail } = counted;
        const subs = sent.get(f.path) ?? [];
        const sug = status ? null : suggestStatus(subs);
        const why = subs.find((x) => x.status === "accepted")?.venue ?? subs.find((x) => x.status !== "planned")?.venue ?? "";
        out.push({ file: f, genres: genresOf(fm), form, projects: projectsOf(fm), words: n, status, kind, detail, suggested: sug ? { status: sug, why } : null, sequelOf: sequelOf(fm) });
      }
      const notes: IdeaNote[] = [];
      for (const f of this.app.vault.getMarkdownFiles()) {
        const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
        if (fm.type !== "ideas") continue;
        notes.push({ file: f, target: ideaTarget(fm), count: ideaCount(await this.app.vault.cachedRead(f)) });
      }
      this.ideaNotes = notes;
      this.works = out;
    } finally {
      this.loading = false;
    }
    this.render();
  }

  render(): void {
    const el = this.contentEl;
    const scroll = el.scrollTop;
    el.empty();
    const P = this.plugin, s = P.prefs, log = s.daily ?? {};
    const today = dayKey(new Date());

    // header
    const head = el.createDiv({ cls: "at-h-head" });
    head.createEl("h2", { text: "Writing habits" });
    const actions = head.createDiv({ cls: "at-h-actions" });
    const seg = actions.createDiv({ cls: "at-seg" });
    for (const r of ["30", "90", "365"]) {
      const b = seg.createEl("button", { text: `${r} days`, cls: s.habitsRange === r || (r === "30" && !["90", "365"].includes(s.habitsRange)) ? "is-active" : "" });
      b.onclick = () => { s.habitsRange = r; P.saveSettingsSoon(); this.render(); };
    }
    const sprintBtn = actions.createEl("button", { cls: P.sprint ? "" : "mod-cta", text: P.sprint ? "Stop sprint" : "Start sprint" });
    sprintBtn.onclick = () => { if (P.sprint) P.finishSprint(true); else P.openSprint(); };
    const refresh = actions.createEl("button", { attr: { "aria-label": "Refresh" } });
    setIcon(refresh, "refresh-cw");
    refresh.onclick = () => { this.works = null; this.render(); void this.loadWorks(); };

    if (P.sprint) {
      const sp = P.sprint;
      const box = el.createDiv({ cls: "at-sprint-live" });
      const w = sprintWords(log, sp, today);
      box.createSpan({ cls: "at-sprint-clock", text: fmtClock(sp.start + sp.minutes * 60000 - Date.now()) });
      box.createSpan({ text: ` left · ${fmt(w)}${sp.target ? ` / ${fmt(sp.target)}` : ""} words` });
    }

    // tabs
    const tab = this.tab();
    const bar = el.createDiv({ cls: "at-htabs", attr: { role: "tablist" } });
    for (const [id, label] of this.tabs()) {
      const b = bar.createEl("button", { cls: "at-htab" + (id === tab ? " is-active" : ""), text: label, attr: { role: "tab", "aria-selected": String(id === tab) } });
      b.onclick = () => { s.habitsTab = id; P.saveSettingsSoon(); this.render(); };
    }
    const body = el.createDiv({ cls: "at-htabpanel", attr: { role: "tabpanel" } });
    if (tab === "works") this.renderWorksTab(body, today);
    else if (tab === "ideas") this.renderIdeasTab(body);
    else this.renderOverview(body, today);
    el.scrollTop = scroll;
  }

  /** Tabs of the page. */
  protected tabs(): [string, string][] { return HABITS_TABS; }
  private tab(): string {
    const want = this.plugin.prefs.habitsTab;
    return this.tabs().some(([id]) => id === want) ? want : "overview";
  }

  /** The works as groups for a path: notes outside the writing folders still count if they have a genre or type. */
  private groupsFor(pick: (w: Work) => string[]): (path: string) => string[] {
    const byPath = new Map((this.works ?? []).map((w) => [w.file.path, w]));
    return (path) => {
      const w = byPath.get(path);
      if (w) return pick(w);
      const f = this.app.vault.getAbstractFileByPath(path);
      if (!(f instanceof TFile)) return [];
      const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
      return pick({ file: f, genres: genresOf(fm), form: formOf(fm), projects: projectsOf(fm), words: 0, status: statusOf(fm), kind: kindOf(formOf(fm)), detail: "", suggested: null, sequelOf: "" });
    };
  }

  /* ---------------- Overview ---------------- */

  private renderOverview(el: HTMLElement, today: string): void {
    const P = this.plugin, s = P.prefs, log = s.daily ?? {};
    const range = s.habitsRange === "90" ? 90 : s.habitsRange === "365" ? 365 : 30;
    const genreOf = this.groupsFor((w) => (w.genres.length ? w.genres : [NO_GENRE]));

    // at a glance, in sentences
    const card = el.createDiv({ cls: "at-summary" });
    card.createDiv({ cls: "at-summary-title", text: "At a glance" });
    const lines = summarize(log, today, s);
    const lead = this.works ? this.leadSentence(today, genreOf) : "";
    if (lead) lines.push(lead);
    if (this.works) { const c = statusSentence(countStatuses(this.works)); if (c) lines.push(c); }
    for (const l of lines) card.createEl("p", { text: l });
    if (!this.works) card.createEl("p", { cls: "at-hint", text: this.loading ? "Reading your works…" : "" });

    // numbers
    const t = totals(log, today);
    const st = streaks(log, today, s.dailyGoal, s.revisionStreak);
    const grid = el.createDiv({ cls: "at-grid at-h-grid" });
    const tile = (label: string, value: string, hint: string) => {
      const d = grid.createDiv({ cls: "at-tile" });
      d.createDiv({ cls: "at-tile-l", text: label });
      d.createDiv({ cls: "at-tile-v", text: value });
      d.createDiv({ cls: "at-tile-h", text: hint });
    };
    tile("Today", s.dailyGoal ? `${fmt(t.today)} (${pct(t.today, s.dailyGoal)}%)` : fmt(t.today), s.dailyGoal ? `of your ${fmt(s.dailyGoal)}-word goal` : "words written today");
    tile("Current streak", `${st.current} ${st.current === 1 ? "day" : "days"}${st.todayDone ? " ✓" : ""}`, s.dailyGoal ? "days in a row at the daily goal" : "days in a row with writing");
    tile("Best streak", `${st.best} ${st.best === 1 ? "day" : "days"}`, "your longest run so far");
    tile("This week", fmt(t.week), "words since Monday");
    tile("This month", fmt(t.month), "words since the 1st");
    tile("Writing days", fmt(t.days), "days with any writing on record");
    const anyRevised = t.revisedMonth > 0 || series(log, today, 90, false).some((d) => d.revised > 0);
    if (anyRevised) tile("Revised today", fmt(t.revisedToday), "smaller of words added and cut");
    if (!s.dailyGoal) {
      const h = el.createDiv({ cls: "at-hempty" });
      h.createSpan({ text: "No daily goal yet. Set one in the plugin settings (Writing habits) to track streaks against it." });
    }

    // most written
    if (this.works) this.renderLeaders(el, today, genreOf);

    this.renderGoals(el, t.week, t.month, today, genreOf);
    this.renderChart(el, log, today, range);
    this.renderHeatmap(el, log, today, s.dailyGoal);
    this.renderSprints(el);
  }

  /** "You write most in Mystery: 43% of the words in the last 30 days." */
  private leadSentence(today: string, genreOf: (path: string) => string[]): string {
    const L = this.genreLeaders(today, genreOf);
    if (L.recent) return `You write most in ${L.recent.name}: ${L.recent.pct}% of the words in the last 30 days.`;
    if (L.all) return `Most of your work is ${L.all.name}: ${L.all.pct}% of the words in your writing folders.`;
    return "";
  }

  private genreLeaders(today: string, genreOf: (path: string) => string[]) {
    const recent = wordsByGroup(this.plugin.prefs.daily ?? {}, addDays(today, -29), today, genreOf);
    const lib = new Map<string, number>();
    for (const w of this.works ?? []) for (const g of (w.genres.length ? w.genres : [NO_GENRE])) lib.set(g, (lib.get(g) ?? 0) + w.words);
    return leaders(recent, lib, NO_GENRE);
  }

  /** Card: the genre that gets the most words, recently and over everything. */
  private renderLeaders(el: HTMLElement, today: string, genreOf: (path: string) => string[]): void {
    const L = this.genreLeaders(today, genreOf);
    const sec = this.section(el, "Most written genre", undefined, "lead");
    if (!L.recent && !L.all) {
      const e = sec.createDiv({ cls: "at-hempty", text: "No genre yet. Give your works a genre and this card shows where your words go." });
      const b = e.createEl("button", { cls: "at-ghost", text: "Open the works" });
      b.onclick = () => { this.plugin.prefs.habitsTab = "works"; this.plugin.saveSettingsSoon(); this.render(); };
      return;
    }
    const row = sec.createDiv({ cls: "at-lead" });
    const cell = (label: string, l: { name: string; pct: number } | null) => {
      const c = row.createDiv({ cls: "at-lead-cell" });
      c.createDiv({ cls: "at-tile-l", text: label });
      c.createDiv({ cls: "at-lead-name", text: l ? l.name : "—" });
      c.createDiv({ cls: "at-tile-h", text: l ? `${l.pct}% of the words` : "nothing written" });
    };
    cell("Last 30 days", L.recent);
    cell("All your works", L.all);
  }

  private renderChart(el: HTMLElement, log: DailyLog, today: string, range: number): void {
    const s = this.plugin.prefs;
    const weekly = range === 365;
    const data = series(log, today, range, weekly);
    const total = data.reduce((a, d) => a + d.words, 0);
    const sec = this.section(el, weekly ? "Words per week" : "Words per day", undefined, "chart");
    const hasRev = data.some((d) => d.revised > 0);
    const max = Math.max(1, ...data.map((d) => Math.max(d.words, d.revised)), weekly ? 0 : s.dailyGoal);
    const best = data.reduce((a, d) => (d.words > a.words ? d : a), data[0] ?? { key: "", words: 0, revised: 0, label: "" });
    const chart = sec.createDiv({ cls: "at-h-chart", attr: { role: "img", "aria-label": `${fmt(total)} words in ${range} days${best.words ? `, best ${weekly ? "week" : "day"} ${best.key} with ${fmt(best.words)}` : ""}.` } });
    if (s.dailyGoal && !weekly) chart.createDiv({ cls: "at-h-goal" }).setCssProps({ "--at-h": `${(s.dailyGoal / max) * 100}%` });
    for (const d of data) {
      const holder = hasRev ? chart.createDiv({ cls: "at-h-col" }) : chart;
      const b = holder.createDiv({ cls: "at-h-bar" + (s.dailyGoal && !weekly && d.words >= s.dailyGoal ? " is-goal" : "") });
      b.setCssProps({ "--at-h": `${Math.max(d.words ? 2 : 0, (d.words / max) * 100)}%` });
      b.setAttr("title", `${weekly ? "Week of " : ""}${d.key}: ${fmt(d.words)} words${hasRev ? `, ${fmt(d.revised)} revised` : ""}`);
      if (hasRev) {
        const r = holder.createDiv({ cls: "at-h-bar is-rev" });
        r.setCssProps({ "--at-h": `${Math.max(d.revised ? 2 : 0, (d.revised / max) * 100)}%` });
      }
    }
    if (hasRev) {
      const key = sec.createDiv({ cls: "at-h-key" });
      key.createSpan({ cls: "at-h-key-w", text: "■ Written" });
      key.createSpan({ cls: "at-h-key-r", text: "■ Revised" });
    }
    const axis = sec.createDiv({ cls: "at-h-axis" });
    axis.createSpan({ text: data[0]?.label ?? "" });
    axis.createSpan({ text: `${fmt(total)} words${hasRev ? ` (${fmt(data.reduce((a, d) => a + d.revised, 0))} revised)` : ""} in ${range} days` });
    axis.createSpan({ text: data[data.length - 1]?.label ?? "" });
    // the same numbers as a table, for screen readers and for reading exact values
    const more = sec.createEl("details", { cls: "at-h-asTable" });
    more.createEl("summary", { text: "Show as a table" });
    const table = more.createEl("table", { cls: "at-h-tbl" });
    const hr = table.createEl("thead").createEl("tr");
    for (const h of [weekly ? "Week of" : "Day", "Words", "Revised"]) hr.createEl("th", { text: h });
    const tb = table.createEl("tbody");
    for (const row of chartRows(data).reverse()) { const tr = tb.createEl("tr"); row.forEach((c, i) => tr.createEl(i ? "td" : "th", { text: c, cls: i ? "at-h-num" : "" })); }
  }

  /* ---------------- Ideas ---------------- */

  private renderIdeasTab(el: HTMLElement): void {
    if (!this.works) { el.createDiv({ cls: "at-hint", text: this.loading ? "Reading your works…" : "" }); return; }
    const works = this.works;
    const done = () => { this.works = null; void this.loadWorks(); };
    const noteFor = (w: Work) => this.ideaNotes.find((n) => n.target.toLowerCase() === w.file.basename.toLowerCase());
    const open = (f: TFile) => { void this.app.workspace.getLeaf(false).openFile(f); };

    // finished or published works with nothing planned next
    const ready = works.filter((w) => (w.status === "finished" || w.status === "published") && !noteFor(w)).sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
    const r = this.section(el, "Ready for a next step", "Finished and published works with no ideas yet. A sequel, a prequel, a loose thread to pull…", "ready");
    if (!ready.length) {
      r.createDiv({ cls: "at-hempty", text: works.some((w) => w.status === "finished" || w.status === "published")
        ? "Every finished work has an ideas note. Well done."
        : "No finished work yet. Mark a work as finished (Works tab) and it shows up here." });
    }
    for (const w of ready.slice(0, 40)) {
      const row = r.createDiv({ cls: "at-item at-work" });
      const name = row.createSpan({ cls: "at-h-link at-work-name", text: w.file.basename });
      name.onclick = () => open(w.file);
      row.createSpan({ cls: "at-item-n", text: `${w.status ? WORK_STATUS_NAME[w.status] : ""} · ${w.detail}` });
      row.createEl("button", { cls: "at-ghost", text: "Add an idea" }).onclick = () => { void this.plugin.openIdea(w.file, done); };
    }

    // the ideas written so far
    const mine = this.section(el, "Your ideas", "One note per work, kept in the ideas folder. Open it to read, reorder or write more.", "mine");
    if (!this.ideaNotes.length) mine.createDiv({ cls: "at-hempty", text: "No ideas yet. Run “Add an idea for this work” on any note, or use the buttons above." });
    for (const n of [...this.ideaNotes].sort((a, b) => b.file.stat.mtime - a.file.stat.mtime)) {
      const row = mine.createDiv({ cls: "at-item at-work" });
      const name = row.createSpan({ cls: "at-h-link at-work-name", text: n.target || n.file.basename });
      name.onclick = () => open(n.file);
      row.createSpan({ cls: "at-item-n", text: `${n.count} ${n.count === 1 ? "idea" : "ideas"}` });
      const w = works.find((x) => x.file.basename.toLowerCase() === n.target.toLowerCase());
      if (w) row.createEl("button", { cls: "at-ghost", text: "Add" }).onclick = () => { void this.plugin.openIdea(w.file, done); };
    }

    // continuations: works that say which work they follow
    const series = new Map<string, Work[]>();
    for (const w of works) if (w.sequelOf) series.set(w.sequelOf, [...(series.get(w.sequelOf) ?? []), w]);
    const sec = this.section(el, "Series", "Works with a sequel_of property, grouped under the work they continue.", "series");
    if (!series.size) sec.createDiv({ cls: "at-hempty", text: "No series yet. Add sequel_of: \"[[Original]]\" to the note of a continuation." });
    for (const [origin, list] of series) {
      const o = works.find((w) => w.file.basename.toLowerCase() === origin.toLowerCase());
      const card = sec.createDiv({ cls: "at-h-project" });
      const top = card.createDiv({ cls: "at-h-project-top" });
      const t = top.createSpan({ cls: "at-h-link at-h-name", text: origin });
      if (o) t.onclick = () => open(o.file);
      top.createSpan({ cls: "at-h-num", text: o ? `${o.status ? WORK_STATUS_NAME[o.status] + " · " : ""}${fmt(o.words)} words` : "not found in the writing folders" });
      for (const w of list) {
        const row = card.createDiv({ cls: "at-item at-work" });
        row.createSpan({ cls: "at-item-n", text: "→" });
        const nm = row.createSpan({ cls: "at-h-link at-work-name", text: w.file.basename });
        nm.onclick = () => open(w.file);
        row.createSpan({ cls: "at-item-n", text: `${w.status ? WORK_STATUS_NAME[w.status] + " · " : ""}${fmt(w.words)} words` });
      }
      const total = list.reduce((a, w) => a + w.words, 0) + (o?.words ?? 0);
      card.createDiv({ cls: "at-hint", text: `${list.length + 1} ${list.length + 1 === 1 ? "work" : "works"} · ${fmt(total)} words in the series` });
    }
  }

  /* ---------------- Works ---------------- */

  private renderWorksTab(el: HTMLElement, today: string): void {
    const range = this.plugin.prefs.habitsRange === "90" ? 90 : this.plugin.prefs.habitsRange === "365" ? 365 : 30;
    const from = addDays(today, -(range - 1));
    if (!this.works) {
      el.createDiv({ cls: "at-hint", text: this.loading ? "Reading your works…" : "" });
      return;
    }
    this.renderBoard(el);
    const genreOf = this.groupsFor((w) => (w.genres.length ? w.genres : [NO_GENRE]));
    this.renderGroups(el, "Genres", from, today, range, genreOf, (w) => (w.genres.length ? w.genres : [NO_GENRE]), true);
    this.renderGroups(el, "Forms", from, today, range, this.groupsFor((w) => [w.form]), (w) => [w.form], false);
    this.renderProjects(el, from, today, range, this.groupsFor((w) => w.projects));
  }

  /** Poems, stories and screenplays by where they stand: idea, draft, editing, finished, published. */
  private renderBoard(el: HTMLElement): void {
    const works = this.works ?? [];
    const sec = this.section(el, "Status of your works", "Set a status from any work below, or with the command “Set status of this note”.", "board");
    if (!works.length) { sec.createDiv({ cls: "at-hempty", text: "No works found in the writing folders yet. Set the folders in the plugin settings (Writing habits)." }); return; }
    const cols = sec.createDiv({ cls: "at-board" });
    for (const kind of KINDS) {
      const list = works.filter((w) => w.kind === kind);
      if (!list.length) continue;
      const count = countStatuses(list);
      const col = cols.createDiv({ cls: "at-board-col" });
      col.createDiv({ cls: "at-board-title", text: `${KIND_NAME[kind]} · ${list.length}` });
      const strip = col.createDiv({ cls: "at-board-strip" });
      for (const st of WORK_STATUSES) {
        const c = strip.createDiv({ cls: "at-board-count" + (count[st] ? "" : " is-zero") + ` is-${st}` });
        c.createSpan({ cls: "at-board-n", text: String(count[st]) });
        c.createSpan({ cls: "at-tile-h", text: WORK_STATUS_NAME[st] });
      }
      if (count.none) {
        const c = strip.createDiv({ cls: "at-board-count is-none" });
        c.createSpan({ cls: "at-board-n", text: String(count.none) });
        c.createSpan({ cls: "at-tile-h", text: "No status" });
      }
      const groups: (WorkStatus | "none")[] = ["none", ...WORK_STATUSES];
      for (const g of groups) {
        const rows = list.filter((w) => (w.status ?? "none") === g).sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
        if (!rows.length) continue;
        const open = this.isOpen(`board-${kind}-${g}`, g === "none" || g === "draft" || g === "editing");
        const box = col.createEl("details", { cls: "at-board-group" });
        box.open = open;
        box.createEl("summary", { text: `${g === "none" ? "No status yet" : WORK_STATUS_NAME[g]} (${rows.length})` });
        box.addEventListener("toggle", () => this.remember(`board-${kind}-${g}`, box.open, g === "none" || g === "draft" || g === "editing"));
        for (const w of rows.slice(0, 60)) this.workRow(box, w);
        if (rows.length > 60) box.createDiv({ cls: "at-hint", text: `…and ${rows.length - 60} more.` });
      }
    }
  }

  private workRow(box: HTMLElement, w: Work): void {
    const r = box.createDiv({ cls: "at-item at-work" });
    const name = r.createSpan({ cls: "at-h-link at-work-name", text: w.file.basename });
    name.onclick = () => { void this.app.workspace.getLeaf(false).openFile(w.file); };
    r.createSpan({ cls: "at-item-n", text: w.detail });
    const done = () => { this.works = null; void this.loadWorks(); };
    if (w.suggested) {
      const sg = w.suggested;
      const b = r.createEl("button", { cls: "at-ghost at-work-suggest", text: `Mark as ${WORK_STATUS_NAME[sg.status].toLowerCase()}`, attr: { title: sg.why ? `Suggested: ${sg.why} is in your submissions` : "Suggested from your submissions" } });
      b.onclick = () => { void this.plugin.setStatus(w.file, sg.status).then(done); };
    }
    const b = r.createEl("button", { cls: "at-ghost", text: w.status ? "Change" : "Set status" });
    b.onclick = () => this.plugin.openStatus(w.file, done, w.suggested?.status ?? null);
  }

  /** Weekly, monthly and per-genre word goals. */
  private renderGoals(el: HTMLElement, week: number, month: number, today: string, genreOf: (path: string) => string[]): void {
    const s = this.plugin.prefs;
    const rows: [string, number, number][] = [];
    if (s.weeklyGoal > 0) rows.push(["This week", week, s.weeklyGoal]);
    if (s.monthlyGoal > 0) rows.push(["This month", month, s.monthlyGoal]);
    const genreGoals = parseGenreGoals(s.genreGoals);
    if (rows.length || genreGoals.size) {
      const sec = this.section(el, "Goals", undefined, "goals");
      const bar = (label: string, done: number, goal: number, extra: string) => {
        const p = progress(done, goal);
        const row = sec.createDiv({ cls: "at-h-goalrow" });
        row.createSpan({ text: label });
        row.createDiv({ cls: "at-bar", attr: { role: "progressbar", "aria-valuenow": String(Math.min(100, p.pct)), "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": label } }).createDiv({ cls: "at-bar-fill" }).setCssProps({ "--at-pct": `${Math.min(100, p.pct)}%` });
        row.createSpan({ cls: "at-h-num", text: `${fmt(done)} / ${fmt(goal)} (${p.pct}%)${done >= goal ? " ✓" : extra}` });
      };
      for (const [label, done, goal] of rows) bar(label, done, goal, ` · ${fmt(goal - done)} to go`);
      if (genreGoals.size && this.works) {
        const monthBy = wordsByGroup(s.daily ?? {}, today.slice(0, 8) + "01", today, genreOf);
        const byFold = new Map<string, number>();
        for (const [g, w] of monthBy) byFold.set(foldName(g), (byFold.get(foldName(g)) ?? 0) + w);
        sec.createDiv({ cls: "at-label at-sub", text: "By genre this month" });
        for (const [k, g] of genreGoals) bar(g.name, byFold.get(k) ?? 0, g.words, "");
      }
    } else {
      const sec = this.section(el, "Goals", undefined, "goals");
      sec.createDiv({ cls: "at-hempty", text: "No weekly or monthly goal yet. Set one in the plugin settings (Writing habits)." });
    }
  }

  /** A year of days as a grid of squares, darker the more was written, with the step values in words. */
  private renderHeatmap(el: HTMLElement, log: DailyLog, today: string, goal: number): void {
    const weeks = calendarWeeks(log, today, 53);
    const best = Math.max(0, ...weeks.flat().map((d) => d.words));
    if (best <= 0) return;
    const steps = heatSteps(goal, best);
    const sec = this.section(el, "Calendar", goal ? "Darker squares are days closer to, or past, your daily goal." : "Darker squares are days closer to your best day.", "calendar", !this.narrow());
    const written = weeks.flat().filter((d) => d.words > 0).length;
    const wrap = sec.createDiv({ cls: "at-heat", attr: { role: "img", "aria-label": `Calendar of the last year: ${written} days with writing, best day ${fmt(best)} words.` } });
    const days = wrap.createDiv({ cls: "at-heat-days" });
    for (const d of ["Mon", "", "Wed", "", "Fri", "", ""]) days.createSpan({ text: d });
    const grid = wrap.createDiv({ cls: "at-heat-grid" });
    let lastMonth = "";
    weeks.forEach((col, i) => {
      const c = grid.createDiv({ cls: "at-heat-col" + (i < weeks.length - 40 ? " is-old" : "") });
      const month = col[0].key.slice(0, 7);
      const label = c.createDiv({ cls: "at-heat-month", text: month !== lastMonth ? new Date(col[0].key + "T12:00:00").toLocaleDateString(undefined, { month: "short" }) : "" });
      if (month !== lastMonth) lastMonth = month;
      label.setAttr("aria-hidden", "true");
      for (const d of col) {
        const cell = c.createDiv({ cls: d.words < 0 ? "at-heat-cell is-future" : `at-heat-cell lv${heatLevel(d.words, steps)}` });
        if (d.words >= 0) cell.setAttr("title", `${d.key}: ${fmt(d.words)} words`);
      }
    });
    const legend = sec.createDiv({ cls: "at-heat-legend" });
    legend.createSpan({ text: "0" });
    legend.createDiv({ cls: "at-heat-cell lv0" });
    steps.forEach((n, k) => {
      legend.createDiv({ cls: `at-heat-cell lv${k + 1}` });
      legend.createSpan({ text: `${fmt(n)}+` });
    });
    sec.createDiv({ cls: "at-hint", text: `${written} days with writing in the last year · best day ${fmt(best)} words.` });
  }

  private narrow(): boolean { return this.contentEl.classList.contains("at-narrow"); }

  /** Is a folding section open? The writer's choice wins over the default. */
  private isOpen(id: string, dflt: boolean): boolean { return this.plugin.prefs.habitsOpen?.[id] ?? dflt; }
  private remember(id: string, open: boolean, dflt: boolean): void {
    if (open === this.isOpen(id, dflt)) return;
    (this.plugin.prefs.habitsOpen ??= {})[id] = open;
    this.plugin.saveSettingsSoon();
  }

  /** A titled section; with an id it folds, and remembers whether the writer opened it. */
  private section(el: HTMLElement, title: string, hint?: string, id?: string, open = true): HTMLElement {
    if (!id) {
      const s = el.createDiv({ cls: "at-section" });
      s.createDiv({ cls: "at-label", text: title });
      if (hint) s.createDiv({ cls: "at-hint", text: hint });
      return s;
    }
    const d = el.createEl("details", { cls: "at-section at-fold" });
    d.open = this.isOpen(id, open);
    d.createEl("summary", { cls: "at-label", text: title });
    d.addEventListener("toggle", () => this.remember(id, d.open, open));
    const body = d.createDiv({ cls: "at-fold-body" });
    if (hint) body.createDiv({ cls: "at-hint", text: hint });
    return body;
  }

  /** Words written per group in the period, plus works and words per group overall. */
  private renderGroups(el: HTMLElement, title: string, from: string, today: string, range: number,
    groupsOfPath: (path: string) => string[], groupsOfWork: (w: Work) => string[], isGenre: boolean): void {
    const works = this.works ?? [];
    const recent = wordsByGroup(this.plugin.prefs.daily ?? {}, from, today, groupsOfPath);
    const lib = new Map<string, { works: number; words: number }>();
    for (const w of works) for (const g of groupsOfWork(w)) {
      const e = lib.get(g) ?? { works: 0, words: 0 };
      e.works++; e.words += w.words; lib.set(g, e);
    }
    const names = [...new Set([...recent.keys(), ...lib.keys()])];
    const sec = this.section(el, title, undefined, `group-${title.toLowerCase()}`, title === "Genres" || !this.narrow());
    if (!names.length) { sec.createDiv({ cls: "at-hint", text: "No works found in the writing folders yet." }); return; }
    const totalRecent = [...recent.values()].reduce((a, b) => a + b, 0);
    const totalLib = [...lib.values()].reduce((a, b) => a + b.words, 0);
    // headline: where most words go (recently, or in the library when nothing was written in the period)
    const rankBy = totalRecent ? (n: string) => recent.get(n) ?? 0 : (n: string) => lib.get(n)?.words ?? 0;
    const ranked = names.filter((n) => !(isGenre && n === NO_GENRE)).sort((a, b) => rankBy(b) - rankBy(a));
    const top = ranked[0];
    if (top && rankBy(top) > 0) {
      const share = pct(rankBy(top), totalRecent || totalLib);
      sec.createDiv({ cls: "at-h-top", text: totalRecent
        ? `You write most ${isGenre ? "in" : "as"} ${top}: ${share}% of the words written in the last ${range} days.`
        : `Most of your work is ${top}: ${share}% of the words in your writing folders.` });
    }
    const max = Math.max(1, ...names.map((n) => recent.get(n) ?? 0));
    const table = sec.createDiv({ cls: "at-h-table" });
    const header = table.createDiv({ cls: "at-h-row at-h-row-head" });
    for (const h of [title.replace(/s$/, ""), `Last ${range} days`, "Works", "Words"]) header.createSpan({ text: h });
    for (const n of names.sort((a, b) => (recent.get(b) ?? 0) - (recent.get(a) ?? 0) || (lib.get(b)?.words ?? 0) - (lib.get(a)?.words ?? 0))) {
      const row = table.createDiv({ cls: "at-h-row" });
      row.createSpan({ cls: "at-h-name", text: n });
      const cell = row.createSpan({ cls: "at-h-barcell" });
      cell.createDiv({ cls: "at-h-hbar" }).setCssProps({ "--at-pct": `${((recent.get(n) ?? 0) / max) * 100}%` });
      cell.createSpan({ cls: "at-h-num", text: fmt(recent.get(n) ?? 0) });
      row.createSpan({ cls: "at-h-num", text: fmt(lib.get(n)?.works ?? 0) });
      row.createSpan({ cls: "at-h-num", text: fmt(lib.get(n)?.words ?? 0) });
    }
    if (isGenre) {
      const untagged = works.filter((w) => !w.genres.length).sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
      if (untagged.length) {
        const box = sec.createEl("details", { cls: "at-h-untagged" });
        box.createEl("summary", { text: `${untagged.length} ${untagged.length === 1 ? "work has" : "works have"} no genre yet` });
        for (const w of untagged.slice(0, 40)) {
          const r = box.createDiv({ cls: "at-item" });
          r.createSpan({ cls: "at-item-n", text: w.form });
          const name = r.createSpan({ cls: "at-h-link", text: w.file.basename });
          name.onclick = () => { void this.app.workspace.getLeaf(false).openFile(w.file); };
          const b = r.createEl("button", { cls: "at-ghost", text: "Set genre" });
          b.onclick = () => this.plugin.openGenre(w.file, () => { this.works = null; void this.loadWorks(); });
        }
      }
    }
  }

  private renderProjects(el: HTMLElement, from: string, today: string, range: number, groupsOfPath: (path: string) => string[]): void {
    const works = this.works ?? [];
    const projects = new Map<string, Work[]>();
    for (const w of works) for (const p of w.projects) projects.set(p, [...(projects.get(p) ?? []), w]);
    if (!projects.size) return;
    const recent = wordsByGroup(this.plugin.prefs.daily ?? {}, from, today, groupsOfPath);
    const sec = this.section(el, "Projects", "Anthologies and collections, from each work's “anthology” property. Add a word_goal property to the project note to track progress.", "projects");
    for (const [name, ws] of [...projects.entries()].sort((a, b) => (recent.get(b[0]) ?? 0) - (recent.get(a[0]) ?? 0))) {
      const total = ws.reduce((a, w) => a + w.words, 0);
      const note = this.app.metadataCache.getFirstLinkpathDest(name, ws[0].file.path);
      const fm = note ? (this.app.metadataCache.getFileCache(note)?.frontmatter ?? {}) as Record<string, unknown> : {};
      const goal = typeof fm.word_goal === "number" ? fm.word_goal : typeof fm.word_goal === "string" ? parseInt(fm.word_goal, 10) || 0 : 0;
      const card = sec.createDiv({ cls: "at-h-project" });
      const top = card.createDiv({ cls: "at-h-project-top" });
      const title = top.createSpan({ cls: "at-h-link at-h-name", text: name });
      if (note) title.onclick = () => { void this.app.workspace.getLeaf(false).openFile(note); };
      top.createSpan({ cls: "at-h-num", text: `${ws.length} ${ws.length === 1 ? "work" : "works"} · ${fmt(total)} words · +${fmt(recent.get(name) ?? 0)} in ${range} days` });
      if (goal) {
        card.createDiv({ cls: "at-bar" }).createDiv({ cls: "at-bar-fill" }).setCssProps({ "--at-pct": `${Math.min(100, pct(total, goal))}%` });
        card.createDiv({ cls: "at-hint", text: `${pct(total, goal)}% of ${fmt(goal)} words` });
      }
    }
  }

  private renderSprints(el: HTMLElement): void {
    const list = this.plugin.prefs.sprints ?? [];
    const sec = this.section(el, "Sprints", undefined, "sprints", !this.narrow());
    if (!list.length) { sec.createDiv({ cls: "at-hint", text: "No sprints yet. A sprint is a timed burst of writing with a word target." }); return; }
    const words = list.reduce((a, r) => a + r.words, 0), minutes = list.reduce((a, r) => a + r.elapsed, 0);
    const best = list.reduce((a, r) => Math.max(a, r.words), 0);
    sec.createDiv({ cls: "at-hint", text: `${list.length} ${list.length === 1 ? "sprint" : "sprints"} · ${fmt(minutes)} min · ${fmt(words)} words · ${(words / Math.max(1, minutes)).toFixed(1)} words per minute · best ${fmt(best)} words` });
    for (const r of list.slice(-6).reverse()) {
      const row = sec.createDiv({ cls: "at-item" });
      row.createSpan({ cls: "at-item-n", text: `${fmt(r.words)}w` });
      row.createSpan({ text: `${localTime(r.start)} · ${Math.round(r.elapsed)} min${r.target ? ` · target ${fmt(r.target)}${r.words >= r.target ? " ✓" : ""}` : ""}` });
    }
  }
}

/** Markdown files inside the given folders (recursively), skipping export folders. */
export function filesIn(folders: TFolder[]): TFile[] {
  const out: TFile[] = [];
  const walk = (f: TFolder) => {
    for (const c of f.children) {
      if (c instanceof TFile && c.extension === "md") out.push(c);
      else if (c instanceof TFolder && c.name !== "Exports") walk(c);
    }
  };
  folders.forEach(walk);
  return [...new Set(out)];
}
