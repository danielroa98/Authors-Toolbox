import type { SprintRecord } from "./habits/sprint";
// Each aligned paragraph carries a hidden Obsidian comment at its start, e.g.  %%center%%Some text
export const MARK = /^(\s{0,3}(?:#{1,6}[ \t]+)?)%%(center|right|left|justify)%%/;

export type AlignMode = "center" | "right" | "left" | "justify";
/** An alignment target; "none" clears the marker. */
export type AlignTarget = AlignMode | "none";

export const MODES: Record<AlignMode, { label: string; icon: string }> = {
  center: { label: "Center", icon: "align-center" },
  right: { label: "Align right", icon: "align-right" },
  left: { label: "Align left", icon: "align-left" },
  justify: { label: "Justify", icon: "align-justify" },
};
export const IMG_EXT = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"];
export const VIEW_WRITING = "authors-toolbox-writing";

export type ImageAlign = "none" | "center" | "left" | "right";
export type CheckScope = "selection" | "section" | "note";

/** Words written in one note on one day: s = count at the start of the day, l = latest count, r = words revised (the smaller of words added and words cut since the day's first draft). */
export interface DailyEntry { s: number; l: number; r?: number }
/** daily[YYYY-MM-DD][notePath] */
export type DailyLog = Record<string, Record<string, DailyEntry>>;

/** A saved set of export options. Never holds names or contact details. */
export interface ExportPreset {
  layout: "manuscript" | "contest";
  font: "times" | "courier" | "arial";
  spacing: string;
  page: "letter" | "a4";
  formats: string;
  keepJustify: boolean;
  sceneBreak: "#" | "* * *" | "—" | "blank";
  coverPage: boolean;
  chapterBreaks: boolean;
}

export interface ToolboxPrefs {
  imageFolder: string;
  defaultWidth: number;
  defaultAlign: ImageAlign;
  // writing panel
  panelTab: string;
  panelAutoOpened: boolean;
  defaultLang: string;
  readingWpm: number;
  speakingWpm: number;
  longSentence: number;
  echoWindow: number;
  crutchEn: string;
  crutchEs: string;
  defaultGoal: number;
  daily: DailyLog;
  // grammar
  ltConsent: boolean;
  ltServer: string;
  ltUser: string;
  ltKey: string;
  ltPicky: boolean;
  ltDictionary: string;
  ltDisabledRules: string;
  checkScope: CheckScope;
  // screenplay
  panelTabScript: string;
  scriptsFolder: string;
  smartEnter: boolean;
  authorName: string;
  // stories
  autoRaya: boolean;
  storyFolders: string;
  // manuscript export
  exportLayout: "manuscript" | "contest";
  /** Comma-separated: docx, pdf, epub, txt */
  exportFormats: string;
  exportKeepJustify: boolean;
  exportSceneBreak: "#" | "* * *" | "—" | "blank";
  exportCoverPage: boolean;
  /** A table of contents page in PDF and Word exports. */
  exportToc: boolean;
  exportPresets: Record<string, ExportPreset>;
  /** Count every line as a paragraph in the statistics. */
  linesAsParagraphs: boolean;
  // writing habits
  dailyGoal: number;
  /** Folders with your works (one per line); empty = story folders + scripts folder. */
  writingFolders: string;
  sprintMinutes: number;
  sprintTarget: number;
  sprints: SprintRecord[];
  habitsRange: string;
  /** Tab of the writing habits page, and which folding sections the writer opened or closed. */
  habitsTab: string;
  habitsOpen: Record<string, boolean>;
  exportFont: "times" | "courier" | "arial";
  exportSpacing: string;
  exportPage: "letter" | "a4";
  exportContact: string;
  exportPseudonym: string;
  exportChapterBreaks: boolean;
  // revision
  /** Keep a draft automatically the first time a writing note is opened each day. */
  autoDrafts: boolean;
  /** Days to keep automatic drafts. */
  autoDraftDays: number;
  /** Folder (in the vault) for drafts; hidden by default. */
  draftsFolder: string;
  /** Revision view: "changes" (changed paragraphs and their neighbours) or "all". */
  revisionShow: "changes" | "all";
  // submissions
  /** Folder of contest notes; empty means any note with `type: contest`. */
  contestsFolder: string;
  /** Folder for the notes of ideas for sequels and continuations. */
  ideasFolder: string;
  /** Folder (in the vault) for submission records; hidden by default. */
  submissionsFolder: string;
  /** Days ahead to announce deadlines when Obsidian opens; 0 = never. */
  noticeDays: number;
  /** Show the next deadline in the status bar. */
  showNextDeadline: boolean;
  /** Last day the opening notice was shown (so it appears once a day). */
  noticeDay: string;
  // goals and revision days
  /** Words to write each week and each month; 0 = no goal. */
  weeklyGoal: number;
  monthlyGoal: number;
  /** One line per genre, "genre: words per month". */
  genreGoals: string;
  /** Days of revising (as many revised words as the daily goal, or any when there is none) keep a streak going. */
  revisionStreak: boolean;
  // poetry
  /** Number every fifth line of verse, in the editor and in exports. */
  poemLineNumbers: boolean;
  /** Underline lines that stray from the note's `meter` property. */
  poemMeterMarks: boolean;
}

export const DEFAULTS: ToolboxPrefs = {
  imageFolder: "", defaultWidth: 400, defaultAlign: "center",
  // writing panel
  panelTab: "overview", panelAutoOpened: false, defaultLang: "auto", readingWpm: 230, speakingWpm: 150,
  longSentence: 35, echoWindow: 40, crutchEn: "", crutchEs: "", defaultGoal: 0,
  daily: {},
  // grammar
  ltConsent: false, ltServer: "https://api.languagetool.org", ltUser: "", ltKey: "", ltPicky: false,
  ltDictionary: "", ltDisabledRules: "WHITESPACE_RULE", checkScope: "section",
  // screenplay
  panelTabScript: "sp-stats", scriptsFolder: "Scripts", smartEnter: true, authorName: "",
  // stories
  autoRaya: true, storyFolders: "",
  // manuscript export
  exportLayout: "manuscript", exportFormats: "docx,pdf", exportKeepJustify: false, exportSceneBreak: "#", exportCoverPage: false, exportToc: false,
  exportPresets: {}, linesAsParagraphs: false,
  dailyGoal: 0, writingFolders: "", sprintMinutes: 25, sprintTarget: 500, sprints: [], habitsRange: "30", habitsTab: "overview", habitsOpen: {}, exportFont: "times", exportSpacing: "2", exportPage: "letter",
  exportContact: "", exportPseudonym: "", exportChapterBreaks: false,
  autoDrafts: true, autoDraftDays: 30, draftsFolder: ".authors-toolbox/drafts", revisionShow: "changes",
  contestsFolder: "", ideasFolder: "", submissionsFolder: ".authors-toolbox/submissions", noticeDays: 14, showNextDeadline: true, noticeDay: "",
  weeklyGoal: 0, monthlyGoal: 0, genreGoals: "", revisionStreak: false,
  poemLineNumbers: false, poemMeterMarks: true,
};
