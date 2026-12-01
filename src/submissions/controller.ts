import { Notice, TFile, debounce, normalizePath } from "obsidian";
import { todayKey, fmText } from "../view/helpers";
import { ConfirmModal } from "../revision/modals";
import { ContestPicker, ImportCsvModal, NewContestModal, SubmissionModal } from "./modals";
import { SubmissionStore } from "./store";
import { buildIcs, contestFileName, contestNote, inDays, nextDeadline, parseContest, rollContest, shortDay, submissionsCsv, upcoming, withStatus } from "./model";
import type { Contest, ContestProps, Status, Submission } from "./model";
import { SubmissionsView, VIEW_SUBMISSIONS } from "./view";
import type AuthorsToolbox from "../main";

/* ======================================================================
   SUBMISSIONS — contest notes (normal notes with `type: contest`), a record of what was
   sent where (one JSON file per story), the Submissions page, the status bar and the
   export for a contest.
   ====================================================================== */

export interface ContestExport { contest: Contest; path?: string; files: string[]; words: number }

export class Submissions {
  readonly store: SubmissionStore;
  private nextEl: HTMLElement | null = null;
  /** Latest submission of notes shown in the Revise tab (render is synchronous). */
  private latest = new Map<string, Submission | null>();

  constructor(private readonly plugin: AuthorsToolbox) {
    this.store = new SubmissionStore(plugin.app.vault.adapter, () => plugin.prefs.submissionsFolder);
  }

  private get app() { return this.plugin.app; }
  private get prefs() { return this.plugin.prefs; }

  today(): string { return todayKey(); }

  forget(): void { this.store.clear(); this.latest.clear(); }

  /* ---------- contests ---------- */

  static isContest(fm: Record<string, unknown> | undefined): boolean {
    const t = fmText(fm?.type).toLowerCase().replace(/\[\[|\]\]/g, "").trim();
    return t === "contest" || t === "concurso";
  }

  /** Contest notes anywhere in the vault, with yearly dates rolled forward, soonest deadline first. */
  contests(): Contest[] {
    const today = this.today();
    if (this.contestCache && this.contestCache.today === today) return [...this.contestCache.list];
    const out: Contest[] = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
      if (Submissions.isContest(fm)) out.push(rollContest(parseContest(f.path, f.basename, fm), today));
    }
    out.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.name.localeCompare(b.name));
    this.contestCache = { today, list: out };
    return [...out];
  }

  /** The scanned list of contest notes, kept until a contest note changes (or the day does). */
  private contestCache: { today: string; list: Contest[] } | null = null;

  /** Forget the scanned list: a contest note was added, edited, renamed or deleted. */
  invalidate(): void { this.contestCache = null; }

  /** A note changed: if it is (or was) a contest, rescan and refresh the status bar. */
  private noteChanged(file: { path: string }, fm?: Record<string, unknown> | null): void {
    const was = this.contestCache?.list.some((c) => c.path === file.path) ?? false;
    if (!was && !Submissions.isContest(fm ?? {})) return;
    this.invalidate();
    this.statusSoon();
  }

  contestAt(path: string | undefined): Contest | undefined { return path ? this.contests().find((c) => c.path === path) : undefined; }

  /** Names and contact lines to look for in an anonymous entry. */
  identities(): string[] {
    const p = this.prefs;
    return [p.authorName, ...p.exportContact.split(/\n/)].map((x) => x.trim()).filter((x) => x.length >= 3);
  }

  /* ---------- status bar and opening notice ---------- */

  start(): void {
    this.nextEl = this.plugin.addStatusBarItem();
    this.nextEl.addClass("at-next-deadline", "mod-clickable");
    this.nextEl.onclick = () => { void this.openView(); };
    this.updateStatus();
    window.setTimeout(() => { this.invalidate(); this.updateStatus(); this.startupNotice(); }, 2500); // the metadata cache needs a moment at start
    const p = this.plugin;
    p.registerEvent(this.app.metadataCache.on("changed", (file, _data, cache) => { this.noteChanged(file, cache.frontmatter); }));
    p.registerEvent(this.app.metadataCache.on("deleted", (file) => { this.noteChanged(file); }));
    p.registerEvent(this.app.vault.on("rename", (file) => { this.noteChanged(file); }));
  }

  private statusSoon = debounce(() => { this.updateStatus(); this.views().forEach((v) => v.render()); }, 500, true);

  updateStatus(): void {
    const el = this.nextEl;
    if (!el) return;
    const n = this.prefs.showNextDeadline ? nextDeadline(this.contests(), this.today()) : null;
    el.setText(n ? `Next: ${n.contest.name}, ${inDays(n.days)}` : "");
    el.setAttr("aria-label", n ? `Next contest deadline: ${shortDay(n.contest.deadline as string)}. Click to open submissions.` : "");
    el.toggleClass("at-hidden", !n);
  }

  /** Once a day, when Obsidian opens: deadlines within the window. */
  startupNotice(): void {
    const days = this.prefs.noticeDays;
    const today = this.today();
    if (!(days > 0) || this.prefs.noticeDay === today) return;
    const due = upcoming(this.contests(), today, days);
    if (!due.length) return;
    this.prefs.noticeDay = today;
    void this.plugin.saveSettings();
    const lines = due.slice(0, 5).map((d) => `• ${d.contest.name}: ${d.kind === "deadline" ? "deadline" : "opens"} ${inDays(d.days)} (${shortDay(d.day, today)})`);
    if (due.length > 5) lines.push(`…and ${due.length - 5} more`);
    new Notice(["Contest deadlines coming up", ...lines].join("\n"), 10000);
  }

  /* ---------- contest notes ---------- */

  newContestDialog(): void {
    new NewContestModal(this.app, (props) => { void this.createContest(props).then((f) => { if (f) void this.app.workspace.getLeaf(false).openFile(f); }); }).open();
  }

  private async ensureFolder(folder: string): Promise<void> {
    if (!folder || this.app.vault.getAbstractFileByPath(folder)) return;
    await this.app.vault.createFolder(folder);
  }

  /** Writes a contest note; null when a note of that name already exists. */
  async createContest(props: ContestProps, blank = true): Promise<TFile | null> {
    const folder = normalizePath((this.prefs.contestsFolder.trim() || "Contests"));
    await this.ensureFolder(folder);
    const path = normalizePath(`${folder}/${contestFileName(String(props.name))}.md`);
    if (this.app.vault.getAbstractFileByPath(path)) { new Notice(`A note called “${String(props.name)}” already exists.`); return null; }
    const f = await this.app.vault.create(path, contestNote(props, blank));
    this.invalidate();
    this.updateStatus();
    this.views().forEach((v) => v.render());
    return f;
  }

  importDialog(): void {
    new ImportCsvModal(this.app, (list) => { void this.importContests(list); }).open();
  }

  async importContests(list: ContestProps[]): Promise<{ created: number; skipped: number }> {
    let created = 0, skipped = 0;
    const folder = normalizePath(this.prefs.contestsFolder.trim() || "Contests");
    await this.ensureFolder(folder);
    for (const props of list) {
      const path = normalizePath(`${folder}/${contestFileName(String(props.name))}.md`);
      if (this.app.vault.getAbstractFileByPath(path)) { skipped++; continue; }
      await this.app.vault.create(path, contestNote(props));
      created++;
    }
    this.invalidate();
    new Notice(`${created} contest ${created === 1 ? "note" : "notes"} created${skipped ? `, ${skipped} skipped because a note with that name exists` : ""}.`);
    this.updateStatus();
    this.views().forEach((v) => v.render());
    return { created, skipped };
  }

  /* ---------- records ---------- */

  views(): SubmissionsView[] {
    return this.app.workspace.getLeavesOfType(VIEW_SUBMISSIONS).map((l) => l.view).filter((v): v is SubmissionsView => v instanceof SubmissionsView);
  }

  private async changed(path: string): Promise<void> {
    this.latest.set(path, await this.store.latest(path));
    this.views().forEach((v) => v.render());
    this.plugin.renderPanels();
  }

  /** The latest submission of a story, for the Revise tab: undefined while loading. */
  latestFor(path: string): Submission | null | undefined {
    if (!this.latest.has(path)) {
      this.latest.set(path, null);
      void this.store.latest(path).then((s) => { if (s) { this.latest.set(path, s); this.plugin.renderPanels(); } });
    }
    return this.latest.get(path);
  }

  /** Add a submission for a story (the active note by default). */
  addDialog(file?: TFile, preset?: Partial<Submission>): void {
    const f = file ?? this.plugin.target?.file ?? this.app.workspace.getActiveFile();
    if (!f || f.extension !== "md") { new Notice("Open the story you sent first."); return; }
    new SubmissionModal(this.app, {
      story: f.basename, contests: this.contests(), today: this.today(),
      sub: { venue: "", status: "planned", sent: this.today(), ...preset },
      onDone: (sub) => { void this.store.add(f.path, sub as Omit<Submission, "id">).then(() => this.changed(f.path)); },
    }).open();
  }

  editDialog(path: string, sub: Submission): void {
    new SubmissionModal(this.app, {
      story: (path.split("/").pop() ?? path).replace(/\.md$/i, ""), contests: this.contests(), today: this.today(), sub,
      onDone: (next) => { void this.store.replace(path, next as Submission).then(() => this.changed(path)); },
      onDelete: () => new ConfirmModal(this.app, { title: "Delete this submission?", text: `The record of “${sub.venue}” is removed. The story is not touched.`, action: "Delete", warning: true,
        onYes: () => { void this.store.remove(path, sub.id).then(() => this.changed(path)); } }).open(),
    }).open();
  }

  /** Change only the status (the page's quick action). */
  async setStatus(path: string, sub: Submission, status: Status): Promise<void> {
    await this.store.replace(path, withStatus(sub, status, this.today()));
    await this.changed(path);
  }

  async rename(from: string, to: string): Promise<void> {
    await this.store.rename(from, to);
    this.latest.delete(from);
    const f = this.app.vault.getAbstractFileByPath(to);
    if (f instanceof TFile) {
      const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
      if (Submissions.isContest(fm)) await this.store.renameVenue(from, to, f.basename);
    }
    this.views().forEach((v) => v.render());
  }

  /* ---------- the page and the files ---------- */

  async openView(): Promise<void> {
    const ws = this.app.workspace;
    const existing = ws.getLeavesOfType(VIEW_SUBMISSIONS)[0];
    const leaf = existing ?? ws.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_SUBMISSIONS, active: true });
    await ws.revealLeaf(leaf);
  }

  /** Deadlines as a calendar file in the vault (phones can open it in their calendar). */
  async exportIcs(): Promise<string | null> {
    const list = this.contests().filter((c) => c.deadline || c.opens);
    const text = buildIcs(list, new Date().toISOString(), this.today());
    if (!text.includes("BEGIN:VEVENT")) { new Notice("No upcoming deadlines to export."); return null; }
    return this.writeText(normalizePath(`${this.prefs.contestsFolder.trim() || "Contests"}/Contest deadlines.ics`), text);
  }

  async exportCsv(): Promise<string | null> {
    const entries = await this.store.all();
    if (!entries.length) { new Notice("No submissions to export yet."); return null; }
    return this.writeText(normalizePath(`${this.prefs.contestsFolder.trim() || "Contests"}/Submissions.csv`), submissionsCsv(entries));
  }

  private async writeText(path: string, text: string): Promise<string> {
    await this.ensureFolder(path.slice(0, path.lastIndexOf("/")));
    const old = this.app.vault.getAbstractFileByPath(path);
    if (old instanceof TFile) await this.app.vault.modify(old, text); else await this.app.vault.create(path, text);
    new Notice(`Saved ${path}`);
    return path;
  }

  /* ---------- export for a contest ---------- */

  /** Choose a contest, then open the export window for the story with its checks. */
  exportFor(file?: TFile): void {
    const f = file ?? this.plugin.target?.file ?? this.app.workspace.getActiveFile();
    if (!f || f.extension !== "md") { new Notice("Open the story you want to send first."); return; }
    const contests = this.contests();
    if (!contests.length) { new Notice("No contest notes yet. Create one with the command to make a contest note first."); return; }
    new ContestPicker(this.app, { title: "Export for which contest?", contests, today: this.today(), onPick: (c) => { void this.plugin.exportManuscript(f, c.path); } }).open();
  }

  /** After a contest export: keep the exact version as a draft and offer to log the submission. */
  async afterExport(info: ContestExport): Promise<void> {
    if (!info.path) return;
    const f = this.app.vault.getAbstractFileByPath(info.path);
    if (!(f instanceof TFile)) return;
    const today = this.today();
    const draft = await this.plugin.revision.addDraft(info.path, `Sent to ${info.contest.name}, ${shortDay(today)}`, "Exported for the contest.");
    this.addDialog(f, {
      venue: info.contest.name, venuePath: info.contest.path, status: "sent", sent: today, draftId: draft?.id, files: info.files,
      ...(info.contest.fee !== undefined ? { fee: info.contest.fee } : {}),
    });
  }
}
