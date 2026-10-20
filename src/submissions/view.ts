import { ItemView, Notice, TFile, setIcon } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { fmText, watchWidth } from "../view/helpers";
import { STATUS_LABEL, inDays, pipeline, shortDay, storyWarnings, totals, upcoming } from "./model";
import type { Contest, Entry } from "./model";
import type AuthorsToolbox from "../main";

/* ======================================================================
   SUBMISSIONS — upcoming deadlines, what is out and for how long, where each story has been,
   and which finished stories have not been sent anywhere.
   ====================================================================== */

export const VIEW_SUBMISSIONS = "authors-toolbox-submissions";

const FINISHED = new Set(["final", "finished", "done", "complete", "completed", "ready", "terminado", "terminada", "listo", "lista", "completo"]);
const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
const money = (n: number): string => (Number.isInteger(n) ? fmt(n) : n.toFixed(2));

export class SubmissionsView extends ItemView {
  private entries: Entry[] | null = null;
  private stopWatching: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: AuthorsToolbox) { super(leaf); }
  getViewType(): string { return VIEW_SUBMISSIONS; }
  getDisplayText(): string { return "Submissions"; }
  getIcon(): string { return "send"; }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("at-habits", "at-subs");
    this.stopWatching = watchWidth(this.contentEl);
    this.render();
    await this.loadEntries();
  }

  async onClose(): Promise<void> { this.stopWatching?.(); this.stopWatching = null; this.contentEl.empty(); await Promise.resolve(); }

  async loadEntries(): Promise<void> {
    this.entries = await this.plugin.submissions.store.all();
    this.render();
  }

  /** Redraw; reads the records again when they changed. */
  render(): void {
    if (this.entries === null) { this.paint(); return; }
    void this.plugin.submissions.store.all().then((e) => { this.entries = e; this.paint(); });
  }

  private open(path: string): void {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) void this.app.workspace.getLeaf(false).openFile(f);
  }

  private section(el: HTMLElement, title: string, hint?: string): HTMLElement {
    const s = el.createDiv({ cls: "at-section" });
    s.createDiv({ cls: "at-label", text: title });
    if (hint) s.createDiv({ cls: "at-hint", text: hint });
    return s;
  }

  private paint(): void {
    const el = this.contentEl;
    const scroll = el.scrollTop;
    el.empty();
    const S = this.plugin.submissions;
    const today = S.today();
    const contests = S.contests();
    const byPath = new Map(contests.map((c) => [c.path, c]));
    const entries = this.entries ?? [];

    const head = el.createDiv({ cls: "at-h-head" });
    head.createEl("h2", { text: "Submissions" });
    const actions = head.createDiv({ cls: "at-h-actions" });
    const add = actions.createEl("button", { cls: "mod-cta", text: "Add submission" });
    add.onclick = () => S.addDialog();
    const more = actions.createEl("button", { text: "New contest" });
    more.onclick = () => S.newContestDialog();
    const imp = actions.createEl("button", { text: "Import CSV" });
    imp.onclick = () => S.importDialog();
    const ics = actions.createEl("button", { text: "Calendar file" });
    ics.onclick = () => { void S.exportIcs(); };
    const csv = actions.createEl("button", { text: "Spreadsheet (CSV)" });
    csv.onclick = () => { void S.exportCsv(); };
    const refresh = actions.createEl("button", { attr: { "aria-label": "Refresh" } });
    setIcon(refresh, "refresh-cw");
    refresh.onclick = () => { this.entries = null; void this.loadEntries(); };

    if (this.entries === null) { el.createDiv({ cls: "at-hint", text: "Reading your submissions…" }); return; }

    // totals
    const t = totals(entries);
    const year = today.slice(0, 4);
    const ty = t.byYear.get(year);
    const pipe = pipeline(entries, today);
    const grid = el.createDiv({ cls: "at-grid at-h-grid" });
    const tile = (label: string, value: string, hint?: string): void => {
      const d = grid.createDiv({ cls: "at-tile" });
      d.createDiv({ cls: "at-tile-v", text: value });
      d.createDiv({ cls: "at-tile-l", text: label });
      if (hint) d.setAttr("title", hint);
    };
    tile("Out now", fmt(pipe.waiting.length));
    tile(`Sent in ${year}`, fmt(ty?.sent ?? 0), `${fmt(t.all.sent)} in all`);
    tile("Accepted", fmt(t.all.accepted), ty ? `${fmt(ty.accepted)} in ${year}` : undefined);
    tile("Declined", fmt(t.all.declined));
    tile(`Fees in ${year}`, money(ty?.fees ?? 0), `${money(t.all.fees)} in all`);

    // warnings
    const warns = storyWarnings(entries, (p) => byPath.get(p ?? "")?.simultaneous);
    if (warns.length) {
      const sec = this.section(el, "Look at this");
      for (const w of warns) {
        const r = sec.createDiv({ cls: "at-item at-subs-warn" });
        r.createSpan({ text: "⚠" });
        r.createSpan({ cls: "at-h-link", text: w.text });
        r.onclick = () => this.open(w.path);
      }
    }

    // upcoming
    const up = upcoming(contests, today, 60);
    const upSec = this.section(el, "Upcoming", "Deadlines in the next 60 days and entries about to open.");
    if (!contests.length) upSec.createDiv({ cls: "at-hint", text: "No contest notes yet. Create one with New contest, or import a spreadsheet with Import CSV." });
    else if (!up.length) upSec.createDiv({ cls: "at-hint", text: "Nothing due in the next 60 days." });
    for (const u of up) {
      const r = upSec.createDiv({ cls: "at-item" });
      r.createSpan({ cls: "at-item-n", text: u.kind === "deadline" ? shortDay(u.day, today) : `opens ${shortDay(u.day, today)}` });
      r.createSpan({ cls: "at-h-link", text: u.contest.name });
      r.createSpan({ cls: "at-h-num", text: `${inDays(u.days)}${this.limits(u.contest)}` });
      r.onclick = () => this.open(u.contest.path);
    }

    // pipeline
    const pipeSec = this.section(el, "Pipeline");
    if (!entries.length) pipeSec.createDiv({ cls: "at-hint", text: "Nothing recorded yet. Export a story for a contest, or use Add submission, and it appears here." });
    const group = (title: string, rows: (Entry & { days?: number; usual?: number })[]): void => {
      if (!rows.length) return;
      pipeSec.createDiv({ cls: "at-subs-group", text: `${title} (${rows.length})` });
      for (const e of rows) {
        const r = pipeSec.createDiv({ cls: "at-item" });
        r.createSpan({ cls: `at-chip-s is-${e.sub.status.replace(" ", "-")}`, text: STATUS_LABEL[e.sub.status] });
        r.createSpan({ cls: "at-h-link", text: `${e.title} → ${e.sub.venue}` });
        const when = e.sub.status === "sent" ? `${e.days ?? 0} ${e.days === 1 ? "day" : "days"}${e.usual !== undefined ? ` · usually ${e.usual}` : ""}` : e.sub.decided ? shortDay(e.sub.decided, today) : e.sub.sent ? shortDay(e.sub.sent, today) : "";
        r.createSpan({ cls: "at-h-num", text: when });
        r.onclick = () => S.editDialog(e.path, e.sub);
      }
    };
    group("Planned", pipe.planned);
    group("Waiting", pipe.waiting);
    group("Decided", pipe.decided.slice(0, 15));

    // per story
    const stories = new Map<string, Entry[]>();
    for (const e of entries) stories.set(e.path, [...(stories.get(e.path) ?? []), e]);
    if (stories.size) {
      const sec = this.section(el, "By story");
      for (const [path, list] of [...stories].sort((a, b) => a[1][0].title.localeCompare(b[1][0].title))) {
        const r = sec.createDiv({ cls: "at-item" });
        r.createSpan({ cls: "at-h-link at-h-name", text: list[0].title });
        r.createSpan({ cls: "at-h-num", text: list.map((e) => `${e.sub.venue} (${STATUS_LABEL[e.sub.status].toLowerCase()})`).join(" · ") });
        r.onclick = () => this.open(path);
      }
    }

    // finished stories with no submission
    const sent = new Set(entries.map((e) => e.path));
    const unplaced = this.plugin.writingFiles().filter((f) => {
      if (sent.has(f.path)) return false;
      const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
      return FINISHED.has(fmText(fm.status).toLowerCase()) && !["hub", "anthology", "contest"].includes(fmText(fm.type).toLowerCase());
    });
    if (unplaced.length) {
      const sec = this.section(el, "Finished, not sent anywhere", "Notes whose status property says they are finished.");
      for (const f of unplaced.slice(0, 40)) {
        const r = sec.createDiv({ cls: "at-item" });
        const name = r.createSpan({ cls: "at-h-link", text: f.basename });
        name.onclick = () => { void this.app.workspace.getLeaf(false).openFile(f); };
        const b = r.createEl("button", { cls: "at-ghost", text: "Add submission" });
        b.onclick = () => { if (!this.plugin.submissions.contests().length) new Notice("You can also type a venue that has no contest note."); S.addDialog(f); };
      }
    }
    el.scrollTop = scroll;
  }

  private limits(c: Contest): string {
    const parts: string[] = [];
    if (c.wordMax !== undefined) parts.push(`up to ${fmt(c.wordMax)} words`);
    if (c.fee !== undefined) parts.push(c.fee ? `fee ${money(c.fee)}` : "free");
    return parts.length ? ` · ${parts.join(" · ")}` : "";
  }
}
