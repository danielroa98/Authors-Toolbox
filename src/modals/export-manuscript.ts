import { watchWidth } from "../view/helpers";
import { Modal, Notice, Platform, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type { App } from "obsidian";
import type { ExportPreset, ToolboxPrefs } from "../constants";
import { buildDocx } from "../export/docx";
import { coverLink, coverType, coverWarning } from "../export/cover";
import { buildEpub } from "../export/epub";
import { layoutManuscript, pageMarks } from "../export/layout";
import type { PageLayout } from "../export/layout";
import { labels, roundedWords } from "../export/manuscript";
import type { CoverImage, ExportOptions, Manuscript, SceneBreak } from "../export/manuscript";
import { buildPdf } from "../export/pdf";
import { buildText } from "../export/text";
import { TextPrompt } from "./prompts";
import { ConfirmModal } from "../revision/modals";
import { contestFileName, preflight } from "../submissions/model";
import type { Contest, LayoutFix, PreflightRow } from "../submissions/model";
import { todayKey } from "../view/helpers";

/* ======================================================================
   EXPORT MANUSCRIPT — options on one side, a live page preview on the other.
   The preview draws the exact page layout the PDF is printed from.
   ====================================================================== */

export interface ExportHost {
  prefs: ToolboxPrefs;
  saveSettings(): Promise<void>;
  settingChanged?(key: string): void;
  /** Contest notes, for the "Check for" list. */
  contests?(): Contest[];
  /** Called after an export made for a contest (keeps a draft, offers to log the submission). */
  afterContestExport?(info: { contest: Contest; path?: string; files: string[]; words: number }): Promise<void>;
}

/** What is being exported: one note, or a compiled project. */
export interface ExportTarget {
  ms: Manuscript;
  /** Folder whose `Exports` subfolder receives the files. */
  folder: string;
  baseName: string;
  lang: "es" | "en";
  /** Pen name from the note's `pseudonym` property, if any. */
  pseudonym?: string;
  /** Short description for the summary line ("3 stories"). */
  note?: string;
  /** Path of the note, and its whole text (properties included), for contest checks and drafts. */
  path?: string;
  raw?: string;
  /** Path of a contest note to check against from the start. */
  contest?: string;
  /** Cover image for the EPUB: the note's `cover` property (a path or a link). */
  cover?: string;
}

const FORMATS: [string, string][] = [["docx", "Word"], ["pdf", "PDF"], ["epub", "EPUB"], ["txt", "Plain text"]];
const MAX_PREVIEW_PAGES = 40;

export class ExportManuscriptModal extends Modal {
  private stopWatching: (() => void) | null = null;
  private previewEl!: HTMLElement;
  private summaryEl!: HTMLElement;
  private nameRow!: Setting;
  private contactRow!: Setting;
  private pseudonymRow!: Setting;
  private pseudonym: string;
  private renderTimer = 0;
  private contest: Contest | null = null;
  private checksEl!: HTMLElement;
  private contestBtn!: Setting;
  private coverRow!: Setting;
  private coverPath = "";
  private coverMsg = "";

  constructor(app: App, private host: ExportHost, private target: ExportTarget) {
    super(app);
    this.pseudonym = target.pseudonym?.trim() || host.prefs.exportPseudonym;
    this.coverPath = coverLink(target.cover);
    if (target.contest) this.contest = host.contests?.().find((c) => c.path === target.contest) ?? null;
  }

  private options(): ExportOptions {
    const s = this.host.prefs;
    return {
      layout: s.exportLayout, font: s.exportFont, spacing: parseFloat(s.exportSpacing) || 2, page: s.exportPage,
      author: s.authorName, contact: s.exportContact, pseudonym: this.pseudonym,
      chapterBreaks: s.exportChapterBreaks, keepJustify: s.exportKeepJustify, sceneBreak: s.exportSceneBreak,
      coverPage: s.exportCoverPage, lang: this.target.lang, lineNumbers: s.poemLineNumbers, toc: s.exportToc,
    };
  }

  private coverNote(): string {
    return "A JPEG or PNG in your vault (a path or a link), used by the EPUB. Taken from the note's cover property when it has one." + (this.coverMsg ? ` ${this.coverMsg}` : "");
  }

  /** Find and read the cover image. Returns null (and says why) when it can't be used. */
  private async loadCover(): Promise<CoverImage | null> {
    if (!this.coverPath) return null;
    const f = this.app.metadataCache.getFirstLinkpathDest(this.coverPath, this.target.path ?? "") ?? this.app.vault.getAbstractFileByPath(normalizePath(this.coverPath));
    if (!(f instanceof TFile)) { this.coverMsg = "Image not found."; return null; }
    const data = new Uint8Array(await this.app.vault.readBinary(f));
    const type = coverType(data);
    if (!type) { this.coverMsg = "That isn't a JPEG or PNG image."; return null; }
    this.coverMsg = coverWarning(data.length);
    return { data, type };
  }

  private async checkCover(): Promise<void> {
    this.coverMsg = "";
    if (this.coverPath) await this.loadCover();
    this.coverRow.setDesc(this.coverNote());
  }

  private formats(): Set<string> {
    return new Set(this.host.prefs.exportFormats.split(",").map((x) => x.trim()).filter(Boolean));
  }

  onOpen(): void {
    this.modalEl.addClass("at-export-modal");
    this.titleEl.setText(this.target.note ? "Export project" : "Export manuscript");
    this.stopWatching = watchWidth(this.contentEl);
    this.build();
  }

  onClose(): void {
    this.stopWatching?.(); this.stopWatching = null;
    window.clearTimeout(this.renderTimer);
    this.contentEl.empty();
  }

  private build(): void {
    this.contentEl.empty();
    const wrap = this.contentEl.createDiv({ cls: "at-export" });
    const left = wrap.createDiv({ cls: "at-export-opts" });
    const right = wrap.createDiv({ cls: "at-export-preview" });
    const s = this.host.prefs;
    const changed = () => { void this.host.saveSettings(); this.updateRows(); this.schedulePreview(); };

    // presets
    const names = Object.keys(s.exportPresets).sort((a, b) => a.localeCompare(b));
    const presetRow = new Setting(left).setName("Preset");
    if (names.length) {
      presetRow.addDropdown((d) => {
        d.addOption("", "Choose…");
        for (const n of names) d.addOption(n, n);
        d.onChange((v) => { if (v) this.applyPreset(v); });
      });
      presetRow.addExtraButton((b) => b.setIcon("trash").setTooltip("Delete a preset").onClick(() => this.deletePreset()));
    } else presetRow.setDesc("Save the current options under a name, for example one per contest.");
    presetRow.addExtraButton((b) => b.setIcon("save").setTooltip("Save these options as a preset").onClick(() => this.savePreset()));

    const contests = this.host.contests?.() ?? [];
    if (contests.length && this.target.path) {
      new Setting(left).setName("Check for a contest").setDesc("Compares this story with a contest note: length, anonymity, language, layout and deadline.").addDropdown((d) => {
        d.addOption("", "None");
        for (const c of contests) d.addOption(c.path, c.name);
        d.setValue(this.contest?.path ?? "");
        d.onChange((v) => { this.contest = contests.find((c) => c.path === v) ?? null; this.renderChecks(); });
      });
      this.checksEl = left.createDiv({ cls: "at-pf" });
    } else this.checksEl = createDiv({ cls: "at-pf" });

    new Setting(left).setName("Layout").addDropdown((d) => d
      .addOptions({ manuscript: "Standard manuscript", contest: "Contest (anonymous)" })
      .setValue(s.exportLayout).onChange((v) => { s.exportLayout = v === "contest" ? "contest" : "manuscript"; changed(); }));
    this.nameRow = new Setting(left).setName("Your name").addText((t) => t.setValue(s.authorName).onChange((v) => { s.authorName = v.trim(); changed(); }));
    this.contactRow = new Setting(left).setName("Contact details").setDesc("One item per line.")
      .addTextArea((t) => t.setValue(s.exportContact).onChange((v) => { s.exportContact = v; changed(); }));
    this.pseudonymRow = new Setting(left).setName("Pseudonym").setDesc("Your name appears nowhere in the files, not even in their properties.")
      .addText((t) => t.setValue(this.pseudonym).onChange((v) => { this.pseudonym = v.trim(); s.exportPseudonym = v.trim(); changed(); }));
    new Setting(left).setName("Font").addDropdown((d) => d
      .addOptions({ times: "Times New Roman", courier: "Courier", arial: "Arial" })
      .setValue(s.exportFont).onChange((v) => { s.exportFont = v === "courier" || v === "arial" ? v : "times"; changed(); }));
    new Setting(left).setName("Line spacing").addDropdown((d) => d
      .addOptions({ "2": "Double", "1.5": "1.5 lines" })
      .setValue(s.exportSpacing).onChange((v) => { s.exportSpacing = v; changed(); }));
    new Setting(left).setName("Page size").addDropdown((d) => d
      .addOptions({ letter: "Letter", a4: "A4" })
      .setValue(s.exportPage).onChange((v) => { s.exportPage = v === "a4" ? "a4" : "letter"; changed(); }));
    new Setting(left).setName("Scene breaks").addDropdown((d) => d
      .addOptions({ "#": "#", "* * *": "* * *", "—": "—", blank: "Blank line" })
      .setValue(s.exportSceneBreak).onChange((v) => { s.exportSceneBreak = (["#", "* * *", "—", "blank"].includes(v) ? v : "#") as SceneBreak; changed(); }));
    new Setting(left).setName("Keep justified paragraphs").setDesc("The contest layout always keeps them.").addToggle((t) => t
      .setValue(s.exportKeepJustify).onChange((v) => { s.exportKeepJustify = v; changed(); }));
    new Setting(left).setName("Cover page").addToggle((t) => t
      .setValue(s.exportCoverPage).onChange((v) => { s.exportCoverPage = v; changed(); }));
    new Setting(left).setName("Table of contents").setDesc("A contents page after the title page, in the printed and document formats.").addToggle((t) => t
      .setValue(s.exportToc).onChange((v) => { s.exportToc = v; changed(); }));
    this.coverRow = new Setting(left).setName("Cover image for e-books").setDesc(this.coverNote())
      .addText((t) => t.setPlaceholder("covers/book.jpg").setValue(this.coverPath).onChange((v) => { this.coverPath = v.trim(); void this.checkCover(); }));
    new Setting(left).setName("Number poem lines").setDesc("Numbers every fifth line of a poem in the exported file.").addToggle((t) => t
      .setValue(s.poemLineNumbers).onChange((v) => { s.poemLineNumbers = v; this.host.settingChanged?.("poemLineNumbers"); changed(); }));
    new Setting(left).setName("Chapters on a new page").addToggle((t) => t
      .setValue(s.exportChapterBreaks).onChange((v) => { s.exportChapterBreaks = v; changed(); }));

    const fmtRow = new Setting(left).setName("Formats");
    const box = fmtRow.controlEl.createDiv({ cls: "at-formats" });
    const chosen = this.formats();
    for (const [id, label] of FORMATS) {
      const lab = box.createEl("label", { cls: "at-format" });
      const cb = lab.createEl("input", { type: "checkbox" });
      cb.checked = chosen.has(id);
      lab.appendText(label);
      cb.onchange = () => {
        const f = this.formats();
        if (cb.checked) f.add(id); else f.delete(id);
        s.exportFormats = FORMATS.map(([k]) => k).filter((k) => f.has(k)).join(",");
        void this.host.saveSettings();
      };
    }
    new Setting(left).addButton((b) => b.setButtonText("Export").setCta().onClick(() => { void this.export(); }));
    this.contestBtn = new Setting(left).setDesc("Applies the contest's layout, exports, keeps this version as a draft and offers to log the submission.")
      .addButton((b) => b.setButtonText("Export for this contest").setCta().onClick(() => { void this.exportForContest(); }));

    this.summaryEl = right.createDiv({ cls: "at-export-summary" });
    this.previewEl = right.createDiv({ cls: "at-export-pages" });
    this.updateRows();
    // wait for the modal to have a width before scaling the pages
    window.requestAnimationFrame(() => this.renderPreview());
  }

  /* ---------- presets ---------- */

  private currentPreset(): ExportPreset {
    const s = this.host.prefs;
    return {
      layout: s.exportLayout, font: s.exportFont, spacing: s.exportSpacing, page: s.exportPage, formats: s.exportFormats,
      keepJustify: s.exportKeepJustify, sceneBreak: s.exportSceneBreak, coverPage: s.exportCoverPage, chapterBreaks: s.exportChapterBreaks,
    };
  }

  private applyPreset(name: string): void {
    const p = this.host.prefs.exportPresets[name];
    if (!p) return;
    Object.assign(this.host.prefs, {
      exportLayout: p.layout, exportFont: p.font, exportSpacing: p.spacing, exportPage: p.page, exportFormats: p.formats,
      exportKeepJustify: p.keepJustify, exportSceneBreak: p.sceneBreak, exportCoverPage: p.coverPage, exportChapterBreaks: p.chapterBreaks,
    });
    void this.host.saveSettings();
    this.build();
    new Notice(`Preset “${name}” applied.`);
  }

  private savePreset(): void {
    new TextPrompt(this.app, "Save preset", "", (name) => {
      this.host.prefs.exportPresets[name] = this.currentPreset();
      void this.host.saveSettings();
      this.build();
      new Notice(`Preset “${name}” saved.`);
    }, "Saves layout, font, spacing, page size, scene breaks and formats. Your name and contact details are not saved in presets.").open();
  }

  private deletePreset(): void {
    const names = Object.keys(this.host.prefs.exportPresets);
    if (!names.length) return;
    new TextPrompt(this.app, "Delete preset", names.length === 1 ? names[0] : "", (name) => {
      if (!(name in this.host.prefs.exportPresets)) { new Notice(`No preset called “${name}”.`); return; }
      delete this.host.prefs.exportPresets[name];
      void this.host.saveSettings();
      this.build();
      new Notice(`Preset “${name}” deleted.`);
    }, "Type the name of the preset to delete: " + names.join(", ")).open();
  }

  /* ---------- preview ---------- */

  private updateRows(): void {
    const contest = this.host.prefs.exportLayout === "contest";
    this.nameRow.settingEl.toggleClass("at-hidden", contest);
    this.contactRow.settingEl.toggleClass("at-hidden", contest);
    this.pseudonymRow.settingEl.toggleClass("at-hidden", !contest);
    this.renderChecks();
  }

  /* ---------- checks for a contest ---------- */

  private rows(): PreflightRow[] {
    const c = this.contest;
    if (!c) return [];
    const o = this.options();
    const s = this.host.prefs;
    const printed = buildText(this.target.ms, { ...o, layout: "contest" });
    const props = /^---\r?\n([\s\S]*?)\r?\n---/.exec(this.target.raw ?? "")?.[1] ?? "";
    const identities = [s.authorName, ...s.exportContact.split(/\n/)].map((x) => x.trim()).filter((x) => x.length >= 3);
    return preflight(c, { words: this.target.ms.words, lang: o.lang, text: printed, props, identities, layout: o.layout, font: o.font, spacing: o.spacing, page: o.page, today: todayKey() });
  }

  private renderChecks(): void {
    this.checksEl.empty();
    this.contestBtn.settingEl.toggleClass("at-hidden", !this.contest);
    if (!this.contest) return;
    for (const r of this.rows()) {
      const row = this.checksEl.createDiv({ cls: `at-pf-row is-${r.level}` });
      row.createSpan({ cls: "at-pf-icon", text: r.level === "pass" ? "✓" : r.level === "warn" ? "!" : "✕", attr: { "aria-label": r.level } });
      row.createSpan({ cls: "at-pf-text", text: r.text });
      const fix = r.fix;
      if (fix) row.createEl("button", { cls: "at-ghost", text: "Apply" }).onclick = () => { this.applyFix(fix); this.build(); };
    }
  }

  private applyFix(fix: LayoutFix): void {
    const s = this.host.prefs;
    if (fix.layout) s.exportLayout = fix.layout;
    if (fix.font) s.exportFont = fix.font;
    if (fix.spacing) s.exportSpacing = String(fix.spacing);
    if (fix.page) s.exportPage = fix.page;
    void this.host.saveSettings();
  }

  private async exportForContest(): Promise<void> {
    const c = this.contest;
    if (!c) return;
    const fix: LayoutFix = {};
    for (const r of this.rows()) Object.assign(fix, r.fix);
    if (c.anonymous === true) fix.layout = "contest";
    this.applyFix(fix);
    this.build();
    const bad = this.rows().filter((r) => r.level === "fail");
    if (!bad.length) { await this.export(c); return; }
    new ConfirmModal(this.app, { title: "Some checks fail", text: `${bad.map((r) => r.text).join(" ")} Export anyway?`, action: "Export anyway", warning: true, onYes: () => { void this.export(c); } }).open();
  }

  private schedulePreview(): void {
    window.clearTimeout(this.renderTimer);
    this.renderTimer = window.setTimeout(() => this.renderPreview(), 250);
  }

  private renderPreview(): void {
    const o = this.options();
    const ms = this.target.ms;
    const layout = layoutManuscript(ms, o);
    const L = labels(o.lang);
    const n = layout.pages.length;
    const parts = [ms.title, this.target.note ?? "", `${ms.words.toLocaleString()} ${L.words} (${L.about} ${roundedWords(ms.words).toLocaleString()})`, `${n} ${n === 1 ? "page" : "pages"}`];
    this.summaryEl.setText(parts.filter(Boolean).join(" · "));
    renderPages(this.previewEl, layout, o, ms.title, MAX_PREVIEW_PAGES);
  }

  /* ---------- export ---------- */

  private async export(forContest?: Contest): Promise<void> {
    const o = this.options();
    const fmts = this.formats();
    if (!fmts.size) { new Notice("Choose at least one format."); return; }
    if (o.layout === "contest" && !o.pseudonym) { new Notice("Add a pseudonym for the contest layout first."); return; }
    const t = this.target;
    const dir = t.folder && t.folder !== "/" ? t.folder + "/" : "";
    const folder = normalizePath(`${dir}Exports`);
    const base = forContest ? `${t.baseName} - ${contestFileName(forContest.name)}` : t.baseName + (o.layout === "contest" ? ` (${o.lang === "es" ? "concurso" : "contest"})` : "");
    const written: string[] = [];
    try {
      if (!(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await this.app.vault.createFolder(folder);
      const save = async (ext: string, data: Uint8Array) => {
        const path = normalizePath(`${folder}/${base}.${ext}`);
        const buf = data.slice().buffer;
        const existing = this.app.vault.getAbstractFileByPath(path);
        if (existing instanceof TFile) await this.app.vault.modifyBinary(existing, buf);
        else await this.app.vault.createBinary(path, buf);
        written.push(path);
      };
      if (fmts.has("docx")) await save("docx", buildDocx(t.ms, o));
      if (fmts.has("pdf")) await save("pdf", buildPdf(layoutManuscript(t.ms, o), o, t.ms.title));
      if (fmts.has("epub")) {
        const cover = await this.loadCover();
        if (this.coverPath && !cover) new Notice(`EPUB made without a cover: ${this.coverMsg}`);
        else if (this.coverMsg) new Notice(this.coverMsg, 8000);
        await save("epub", buildEpub(t.ms, { ...o, cover }));
      }
      if (fmts.has("txt")) await save("txt", new TextEncoder().encode(buildText(t.ms, o)));
    } catch (e) {
      console.error("Authors Toolbox:", e);
      new Notice("Couldn't export: " + (e instanceof Error ? e.message : String(e)));
      return;
    }
    this.close();
    new Notice(`Exported to ${written.join(", ")}.`, 8000);
    if (forContest) { await this.host.afterContestExport?.({ contest: forContest, path: t.path, files: written, words: t.ms.words }); return; }
    // open the PDF in Obsidian so it can be checked or shared right away
    const pdf = written.find((p) => p.endsWith(".pdf"));
    const f = pdf ? this.app.vault.getAbstractFileByPath(pdf) : null;
    if (f instanceof TFile && !Platform.isPhone) await this.app.workspace.getLeaf("tab").openFile(f);
  }
}

/** Draw pages of a layout as scaled-down sheets. */
export function renderPages(el: HTMLElement, layout: PageLayout, o: ExportOptions, title: string, max: number): void {
  el.empty();
  const width = el.clientWidth || 320;
  const scale = Math.min(1, (width - 8) / layout.width);
  layout.pages.slice(0, max).forEach((p, idx) => {
    const sheet = el.createDiv({ cls: "at-pv-sheet" });
    sheet.setCssProps({ "--at-pw": `${layout.width * scale}px`, "--at-ph": `${layout.height * scale}px` });
    const page = sheet.createDiv({ cls: `at-pv-page at-pv-${o.font}` });
    page.setCssProps({ "--at-pw": `${layout.width}px`, "--at-ph": `${layout.height}px`, "--at-scale": String(scale), "--at-size": `${layout.size}px` });
    for (const line of p.lines) {
      for (const seg of line.segments) {
        const span = page.createSpan({ cls: `at-pv-t at-pv-${seg.font}`, text: seg.text });
        span.setCssProps({ "--at-x": `${seg.x}px`, "--at-y": `${line.y}px`, "--at-ws": `${line.wordSpace}px` });
      }
    }
    const mark = pageMarks(o, title, idx + 1, layout);
    if (mark) page.createSpan({ cls: "at-pv-t at-pv-r", text: mark.text }).setCssProps({ "--at-x": `${mark.x}px`, "--at-y": `${mark.y}px`, "--at-ws": "0px" });
  });
  if (layout.pages.length > max) el.createDiv({ cls: "at-hint", text: `Preview shows the first ${max} of ${layout.pages.length} pages.` });
}
