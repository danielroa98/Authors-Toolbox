/* Authors Toolbox — tools for fiction writers and screenwriters in Obsidian (desktop, iPhone and iPad).
 * See README.md for the feature list. Plain TypeScript (ES modules) bundled with esbuild; no Node/Electron APIs.
 */
import { Plugin, Notice, MarkdownView, Platform, debounce, TFile, TFolder, normalizePath, Editor, Debouncer } from "obsidian";
import { ViewPlugin, EditorView, ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { DEFAULTS, MARK, ToolboxPrefs, VIEW_WRITING } from "./constants";
import { registerCommands } from "./commands";
import { registerMenus } from "./menus";
import { alignView } from "./editor/alignment";
import { DocRange, issueField } from "./editor/issues";
import { rayaExtension } from "./editor/raya";
import { NumberPrompt } from "./modals/prompts";
import { poemAttrs, poemPostProcess, poemNumbers, poemMeterMarks } from "./poetry/editor";
import { isPoemFM, isPoemText } from "./poetry/poem";
import { analyzePoem } from "./poetry/metrics";
import { renamePath } from "./habits/log";
import type { SprintState } from "./habits/sprint";
import { HabitsView, VIEW_HABITS } from "./habits/view";
import { ScriptSuggest, spAttrs, spKeymap, spPostProcess, spView } from "./screenplay/editor";
import { analyzeScript, buildScriptOutline, isScriptFM, isScriptText } from "./screenplay/fountain";
import { ToolboxSettings } from "./settings";
import { DEFAULT_CRUTCH, analyze, buildOutline, proseMap, splitSentences, words } from "./text/analysis";
import type { AnalyzeOptions, Analysis, LtIssue, Para, Sentence, WordToken } from "./text/analysis";
import { LANGS, normLang } from "./view/helpers";
import { PluginState, WritingView } from "./view/writing-view";
import { Revision } from "./revision/controller";
import { revisionExtension } from "./revision/editor";
import { RevisionView, VIEW_REVISION } from "./revision/view";
import { Submissions } from "./submissions/controller";
import type { ContestExport } from "./submissions/controller";
import type { Contest } from "./submissions/model";
import { SubmissionsView, VIEW_SUBMISSIONS } from "./submissions/view";
import * as check from "./check/languagetool";
import * as nav from "./view/navigation";
import * as habits from "./habits/actions";
import * as ideas from "./ideas/actions";
import type { IdeaKind } from "./ideas/ideas";
import type { WorkStatus } from "./habits/status";
import * as script from "./screenplay/actions";
import * as exp from "./export/actions";

/* ======================================================================
   PLUGIN
   ====================================================================== */

export interface SelectionWatcherPlugin {
  onSelection(view: EditorView): void;
}

export function selectionWatcherFor(plugin: SelectionWatcherPlugin): Extension {
  return ViewPlugin.fromClass(class {
    update(u: ViewUpdate): void { if (u.selectionSet && !u.docChanged) plugin.onSelection(u.view); }
  });
}

export interface ClickHandlerPlugin {
  onEditorClick(e: MouseEvent, view: EditorView): boolean;
}

export function clickHandlerFor(plugin: ClickHandlerPlugin): Extension {
  return EditorView.domEventHandlers({ click: (e: MouseEvent, view: EditorView) => plugin.onEditorClick(e, view) });
}

export default class AuthorsToolbox extends Plugin {
  prefs!: ToolboxPrefs;
  state: PluginState | null = null;
  target: MarkdownView | null = null;
  check: { path: string; issues: Map<string, LtIssue>; scopeLabel: string; lang: string } | null = null;
  checking: boolean = false;
  checkStatus: string = "";
  sent: { t: number; bytes: number }[] = [];
  issueSeq: number = 0;
  saveSettingsSoon!: Debouncer<[], Promise<void>>;
  refreshSoon!: Debouncer<[], void>;
  selectionSoon!: Debouncer<[], void>;
  revision!: Revision;
  /** Word counts of the works on the Writing habits page, kept until a note changes. */
  workCache = new Map<string, { stamp: string; n: number; detail: string }>();
  submissions!: Submissions;

  override async onload(): Promise<void> {
    const loadedData = (await this.loadData()) as Partial<ToolboxPrefs> | null;
    this.prefs = Object.assign({}, DEFAULTS, loadedData || {});
    this.state = null; this.target = null; this.check = null; this.checking = false; this.checkStatus = "";
    this.sent = []; this.issueSeq = 0;
    this.saveSettingsSoon = debounce(() => this.saveSettings(), 4000, true);

    const selectionWatcher = selectionWatcherFor(this);
    const clicks = clickHandlerFor(this);
    this.registerEditorExtension([alignView, issueField, selectionWatcher, clicks, spView, spAttrs, poemAttrs]);
    if (this.prefs.smartEnter) this.registerEditorExtension(spKeymap);
    this.registerEditorExtension(rayaExtension(this));
    this.registerEditorExtension(this.poemExt);
    this.syncPoemExt();
    this.revision = new Revision(this);
    this.registerEditorExtension(revisionExtension);
    this.submissions = new Submissions(this);
    this.registerMarkdownPostProcessor((el, ctx) => spPostProcess(el, ctx));
    this.registerMarkdownPostProcessor((el, ctx) => poemPostProcess(el, ctx));
    this.registerEditorSuggest(new ScriptSuggest(this.app, this));

    // Reading view: tag each rendered paragraph whose source starts with an alignment marker
    this.registerMarkdownPostProcessor((el, ctx) => {
      const info = ctx.getSectionInfo(el);
      if (!info) return;
      const line = info.text.split("\n")[info.lineStart];
      const m = line && MARK.exec(line);
      if (m && m[2]) el.addClasses(["at-sec", `at-sec-${m[2]}`]);
    });

    this.registerView(VIEW_WRITING, (leaf) => new WritingView(leaf, this));
    this.addRibbonIcon("pen-line", "Writing panel", () => { void this.activatePanel(); });

    registerCommands(this);
    registerMenus(this);

    this.refreshSoon = debounce(() => this.refresh(), Platform.isMobile ? 1200 : 600, true);
    this.selectionSoon = debounce(() => this.updateSelection(), 350, true);
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      if (leaf && leaf.view instanceof MarkdownView) { this.setTarget(leaf.view); }
    }));
    this.registerEvent(this.app.workspace.on("file-open", () => {
      const v = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (v) this.setTarget(v, true); else this.refreshSoon();
    }));
    this.registerEvent(this.app.workspace.on("editor-change", (editor, info) => {
      if (this.target && info && info.file && this.target.file && info.file.path === this.target.file.path) this.refreshSoon();
    }));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (this.target && this.target.file && file.path === this.target.file.path) this.refreshSoon();
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      // keep a renamed note's writing history
      if (this.prefs.daily && renamePath(this.prefs.daily, oldPath, file.path)) this.saveSettingsSoon();
      if (file instanceof TFile) { void this.revision.rename(oldPath, file.path); void this.submissions.rename(oldPath, file.path); }
      this.refreshSoon();
    }));

    // writing habits
    this.registerView(VIEW_HABITS, (leaf) => new HabitsView(leaf, this));
    this.addRibbonIcon("flame", "Writing habits", () => { void this.openHabits(); });
    // revision
    this.registerView(VIEW_REVISION, (leaf) => new RevisionView(leaf, this));
    // submissions and contests
    this.registerView(VIEW_SUBMISSIONS, (leaf) => new SubmissionsView(leaf, this));
    this.addRibbonIcon("send", "Submissions", () => { void this.submissions.openView(); });
    this.submissions.start();
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("at-sprint-status");
    this.registerInterval(window.setInterval(() => this.sprintTick(), 1000));

    this.addSettingTab(new ToolboxSettings(this.app, this));

    this.app.workspace.onLayoutReady(() => {
      const v = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (v) this.setTarget(v);
      if (!this.prefs.panelAutoOpened) {
        this.prefs.panelAutoOpened = true;
        void this.saveSettings();
        void this.activatePanel(false);
      }
    });
  }

  override onunload(): void {
    this.app.workspace.getLeavesOfType(VIEW_WRITING).forEach((l) => l.detach());
    this.app.workspace.getLeavesOfType(VIEW_HABITS).forEach((l) => l.detach());
    this.app.workspace.getLeavesOfType(VIEW_REVISION).forEach((l) => l.detach());
    this.app.workspace.getLeavesOfType(VIEW_SUBMISSIONS).forEach((l) => l.detach());
  }

  /** Editor extensions for poems that follow the settings (the array is changed in place, then the editors are told). */
  private poemExt: Extension[] = [];
  syncPoemExt(): void {
    this.poemExt.length = 0;
    if (this.prefs.poemLineNumbers) this.poemExt.push(poemNumbers);
    if (this.prefs.poemMeterMarks) this.poemExt.push(poemMeterMarks);
    this.app.workspace.updateOptions();
  }

  settingChanged(key: string): void {
    if (key === "poemLineNumbers" || key === "poemMeterMarks") this.syncPoemExt();
    if (key === "draftsFolder") this.revision.forget();
    if (key === "submissionsFolder") this.submissions.forget();
    if (key === "contestsFolder" || key === "showNextDeadline") void this.submissions.updateStatus();
  }

  async saveSettings(): Promise<void> { await this.saveData(this.prefs); }

  /* ---------- panel plumbing ---------- */

  async activatePanel(reveal = true): Promise<void> {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW_WRITING)[0];
    if (!leaf) {
      const right = ws.getRightLeaf(false);
      if (!right) return;
      leaf = right;
      await leaf.setViewState({ type: VIEW_WRITING, active: reveal });
    }
    if (reveal) await ws.revealLeaf(leaf);
    this.refresh();
  }

  panels(): WritingView[] {
    return this.app.workspace.getLeavesOfType(VIEW_WRITING)
      .map((l) => l.view)
      .filter((v): v is WritingView => v instanceof WritingView);
  }
  renderPanels(): void { this.panels().forEach((p) => p.render()); }

  setTarget(view: MarkdownView | null, force?: boolean): void {
    const changed = !this.target || this.target !== view || (this.state && view && view.file && this.state.file && this.state.file.path !== view.file.path);
    if (changed && this.check && (!view || !view.file || this.check.path !== view.file.path)) { this.check = null; this.checkStatus = ""; }
    this.target = view;
    if (changed || force) this.refresh(); else this.refreshSoon();
  }

  cmOf(view: MarkdownView | null): EditorView | null {
    if (!view || !view.editor) return null;
    const ed = view.editor as unknown as { cm?: EditorView };
    return ed.cm ?? null;
  }

  noteLang(file: TFile): { code: string; source: "note" | "default" | "auto" } {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const v = normLang(fm?.lang);
    if (v) return { code: v, source: "note" };
    const d = normLang(this.prefs.defaultLang);
    return { code: d || "auto", source: d ? "default" : "auto" };
  }

  refresh(): void {
    const v = this.target;
    if (!v || !v.file) { this.state = null; this.renderPanels(); return; }
    if (!this.panels().length) {
      // panel closed: only keep today's word count up to date (cheap)
      const text = v.editor ? v.editor.getValue() : (v as unknown as { data?: string }).data || "";
      const n = proseMap(text).paras.reduce((t, p) => t + (p.kind === "heading" ? 0 : words(p.plain).length), 0);
      this.trackDaily(v.file.path, n);
      this.revision.trackRevised(v.file.path, text);
      void this.revision.checkpoint(v.file.path, text);
      return;
    }
    this.computeState(v);
    this.renderPanels();
  }

  computeState(view: MarkdownView): void {
    const file = view.file;
    if (!file) { this.state = null; return; }
    const text = view.editor ? view.editor.getValue() : (view as unknown as { data?: string }).data || "";
    const L = this.noteLang(file);
    const s = this.prefs;
    const analysis = analyze(text, this.analyzeOptions(L.code));
    const outline = buildOutline(text);
    const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter || {}) as Record<string, unknown>;
    const rawGoal = fm.word_goal;
    const goalStr = typeof rawGoal === "number" || typeof rawGoal === "string" ? String(rawGoal) : "";
    const goal = parseInt(goalStr, 10) || s.defaultGoal || 0;
    let cursorLine: number | null = null;
    try { cursorLine = view.editor.getCursor().line; } catch { /* reading view */ }
    const isSp = isScriptFM(fm) || isScriptText(text);
    const script = isSp ? analyzeScript(text, analysis.lang) : null;
    const sOutline = isSp ? buildScriptOutline(text) : null;
    const poem = !isSp && (isPoemFM(fm) || isPoemText(text)) ? analyzePoem(text, analysis.lang, { meter: fm.meter }) : null;
    this.state = {
      file: { basename: file.basename, path: file.path },
      text,
      analysis,
      outline,
      goal,
      cursorLine,
      script,
      sOutline,
      poem,
      fm,
      langCode: L.code,
      langSource: L.source,
      ltLang: L.code,
      selection: this.state && this.state.file.path === file.path ? this.state.selection : null,
    };
    // hyphenation & screen readers follow the note language
    try { view.contentEl.setAttr("lang", L.code === "auto" ? analysis.lang : L.code.slice(0, 2)); } catch { /* ignore */ }
    this.trackDaily(file.path, analysis.words);
    this.revision.trackRevised(file.path, text);
    void this.revision.checkpoint(file.path, text);
  }

  analyzeOptions(lang: string): AnalyzeOptions {
    const s = this.prefs;
    const crutch = { en: s.crutchEn || DEFAULT_CRUTCH.en, es: s.crutchEs || DEFAULT_CRUTCH.es };
    return { lang, longSentence: s.longSentence, echoWindow: s.echoWindow, crutch, linesAsParagraphs: s.linesAsParagraphs };
  }

  /** Style analysis of any text, in the note's language. */
  analyzeText(text: string, file: TFile | null): Analysis {
    return analyze(text, this.analyzeOptions(file ? this.noteLang(file).code : "auto"));
  }

  /** Is the note in one of the writing folders (see `writingFiles`)? */
  isWritingPath(path: string): boolean {
    const lines = (this.prefs.writingFolders.trim() ? this.prefs.writingFolders : `${this.prefs.storyFolders}\n${this.prefs.scriptsFolder}`)
      .split(/[\n,]/).map((x) => normalizePath(x.trim())).filter((x) => x && x !== "/");
    return lines.some((f) => path.startsWith(f + "/"));
  }

  onSelection(cmView: EditorView): void {
    const cm = this.cmOf(this.target);
    if (cm && cm === cmView) this.selectionSoon();
  }

  updateSelection(): void {
    const v = this.target;
    if (!v || !v.editor || !this.state) return;
    const txt = v.editor.getSelection() || "";
    let selection: { words: number; chars: number; sentences: number } | null = null;
    if (txt.trim()) {
      const { paras } = proseMap(txt);
      let w = 0, c = 0, sents = 0;
      for (const p of paras) { if (p.kind === "heading") continue; w += words(p.plain).length; c += p.plain.length; sents += splitSentences(p.plain).length; }
      selection = { words: w, chars: c, sentences: sents };
    }
    try { this.state.cursorLine = v.editor.getCursor().line; } catch { /* ignore */ }
    const prev = this.state.selection;
    this.state.selection = selection;
    const tab = this.prefs.panelTab;
    if (JSON.stringify(prev) !== JSON.stringify(selection) || tab === "outline") this.renderPanels();
  }

  /* ---------- writing habits ---------- */

  sprint: SprintState | null = null;
  statusEl: HTMLElement | null = null;

  /* ---------- note properties ---------- */

  async setNoteLang(code: string): Promise<void> {
    const f = this.target && this.target.file;
    if (!f) { new Notice("Open a note first."); return; }
    await this.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => {
      if (code === "auto") delete fm.lang; else fm.lang = code;
    });
    if (this.check && this.check.path === f.path) this.clearCheck();
    const langKey = code as keyof typeof LANGS;
    new Notice(code === "auto" ? "Language: auto-detect" : `Language for this note: ${LANGS[langKey] || code}`);
    window.setTimeout(() => this.refresh(), 250);
  }

  editGoal(): void {
    const f = this.target && this.target.file;
    if (!f) return;
    new NumberPrompt(this.app, "Word goal for this note", this.state ? this.state.goal : 0, (n: number) => {
      void this.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => { if (n > 0) fm.word_goal = n; else delete fm.word_goal; });
      window.setTimeout(() => this.refresh(), 250);
    }).open();
  }

  async saveUpload(file: File, sourcePath: string): Promise<TFile> {
    const folder = normalizePath(this.prefs.imageFolder || "");
    const data = await file.arrayBuffer();
    if (!this.prefs.imageFolder) {
      // follow Obsidian's own "Default location for new attachments" setting
      const path = await this.app.fileManager.getAvailablePathForAttachment(file.name, sourcePath || "");
      return await this.app.vault.createBinary(path, data);
    }
    if (!(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await this.app.vault.createFolder(folder);
    const dot = file.name.lastIndexOf(".");
    const base = dot > 0 ? file.name.slice(0, dot) : file.name;
    const ext = dot > 0 ? file.name.slice(dot) : "";
    let path = normalizePath(`${folder}/${base}${ext}`), n = 1;
    while (this.app.vault.getAbstractFileByPath(path)) path = normalizePath(`${folder}/${base} ${n++}${ext}`);
    return await this.app.vault.createBinary(path, data);
  }

  /* ---------- delegates: the work lives in the topic modules ---------- */
  // spelling and grammar (check/languagetool)
  scopeRange(scope: string, ed: Editor, text: string): { from: number; to: number; label: string } { return check.scopeRange(this, scope, ed, text); }
  waitForRateLimit(bytes: number): Promise<void> { return check.waitForRateLimit(this, bytes); }
  runCheck(scope: string): Promise<void> { return check.runCheck(this, scope); }
  clearCheck(): void { return check.clearCheck(this); }
  dropIssue(id: string): void { return check.dropIssue(this, id); }
  applyFix(id: string, value: string): void { return check.applyFix(this, id, value); }
  ignoreIssue(id: string): void { return check.ignoreIssue(this, id); }
  addToDictionary(id: string): Promise<void> { return check.addToDictionary(this, id); }
  onEditorClick(e: MouseEvent, view: EditorView): boolean { return check.onEditorClick(this, e, view); }
  // navigation and highlights (view/navigation)
  wordDocRange(w: WordToken): DocRange { return nav.wordDocRange(this, w); }
  plainDocRange(p: Para, a: number, b: number): DocRange { return nav.plainDocRange(this, p, a, b); }
  highlightSentences(sents: Sentence[]): void { return nav.highlightSentences(this, sents); }
  ensureEditable(): EditorView | null { return nav.ensureEditable(this); }
  closeDrawerOnPhone(): void { return nav.closeDrawerOnPhone(this); }
  showRanges(ranges: DocRange[], current: number, select?: boolean): void { return nav.showRanges(this, ranges, current, select); }
  jumpToLine(line: number): void { return nav.jumpToLine(this, line); }
  selectLines(a: number, b: number): void { return nav.selectLines(this, a, b); }
  moveSection(parentId: string, kind: string, from: number, to: number): void { return nav.moveSection(this, parentId, kind, from, to); }
  // writing habits (habits/actions)
  trackDaily(path: string, wordCount: number): void { return habits.trackDaily(this, path, wordCount); }
  openHabits(): Promise<void> { return habits.openHabits(this); }
  habitViews(): HabitsView[] { return habits.habitViews(this); }
  writingFiles(): TFile[] { return habits.writingFiles(this); }
  knownGenres(): string[] { return habits.knownGenres(this); }
  openGenre(file: TFile, after?: () => void): void { return habits.openGenre(this, file, after); }
  openStatus(file: TFile, after?: () => void, suggested: WorkStatus | null = null): void { return habits.openStatus(this, file, after, suggested); }
  setStatus(file: TFile, status: WorkStatus | null): Promise<void> { return habits.setStatus(this, file, status); }
  openIdea(file: TFile, after?: () => void): Promise<void> { return ideas.openIdeaModal(this, file, after); }
  openIdeaNote(file: TFile): void { return ideas.openIdeaNote(this, file); }
  findIdeas(file: TFile): TFile | null { return ideas.findIdeas(this, file); }
  addIdea(file: TFile, kind: IdeaKind, idea: string): Promise<TFile | null> { return ideas.addIdeaFor(this, file, kind, idea); }
  openSprint(): void { return habits.openSprint(this); }
  startSprint(minutes: number, target: number): void { return habits.startSprint(this, minutes, target); }
  finishSprint(early: boolean): void { return habits.finishSprint(this, early); }
  sprintTick(): void { return habits.sprintTick(this); }
  habitSummary(): { goal: number; today: number; streak: number; todayDone: boolean } { return habits.habitSummary(this); }
  todayWords(path: string): { total: number; note: number } { return habits.todayWords(this, path); }
  // screenplay (screenplay/actions)
  lineRange(n: number): DocRange { return script.lineRange(this, n); }
  formatLine(editor: Editor, kind: string): void { return script.formatLine(this, editor, kind); }
  scriptsFolder(): string { return script.scriptsFolder(this); }
  createScript(title: string, opts: { adapted?: string; lang?: string; format?: string }): Promise<TFile> { return script.createScript(this, title, opts); }
  newScript(): void { return script.newScript(this); }
  adaptStory(): Promise<void> { return script.adaptStory(this); }
  exportFountain(): Promise<void> { return script.exportFountain(this); }
  toggleScriptMode(): Promise<void> { return script.toggleScriptMode(this); }
  // export (export/actions)
  exportManuscript(file?: TFile, contest?: string): Promise<void> { return exp.exportManuscript(this, file, contest); }
  // contests for the export window
  contests(): Contest[] { return this.submissions.contests(); }
  afterContestExport(info: ContestExport): Promise<void> { return this.submissions.afterExport(info); }
  copyForSubstack(file?: TFile): Promise<void> { return exp.copyForSubstack(this, file); }
  langOf(f: TFile, text: string): "es" | "en" { return exp.langOf(this, f, text); }
  exportProject(source: TFile | TFolder): Promise<void> { return exp.exportProject(this, source); }
  sortNotes(files: TFile[]): TFile[] { return exp.sortNotes(this, files); }
  folderNotes(folder: TFolder): TFile[] { return exp.folderNotes(this, folder); }
  anthologyNotes(anth: TFile): TFile[] { return exp.anthologyNotes(this, anth); }
}
