/* Command palette entries, grouped by area. Each group registers its own commands. */
import { Editor, MarkdownView, Notice, TFile } from "obsidian";
import { AlignMode, MODES } from "../constants";
import { applyAlign } from "../editor/alignment";
import { convertDialogueDashes } from "../editor/raya";
import { InsertImageModal } from "../modals/insert-image";
import { t } from "../i18n";
import type AuthorsToolbox from "../main";

/** A command that is only available while a Markdown note is the active file. */
export function mdFile(p: AuthorsToolbox, run: (f: TFile) => void): (checking: boolean) => boolean {
  return (checking: boolean): boolean => {
    const f = p.app.workspace.getActiveFile();
    if (!f || f.extension !== "md") return false;
    if (!checking) run(f);
    return true;
  };
}

export function registerCommands(p: AuthorsToolbox): void {
  writingCommands(p);
  checkCommands(p);
  scriptCommands(p);
  exportCommands(p);
  languageCommands(p);
  habitCommands(p);
  revisionCommands(p);
  submissionCommands(p);
}

function writingCommands(p: AuthorsToolbox): void {
  for (const [mode, info] of Object.entries(MODES) as [AlignMode, { label: string; icon: string }][]) {
    p.addCommand({ id: `align-${mode}`, name: t("cmd.align-mode", { label: info.label }), icon: info.icon, editorCallback: (editor: Editor) => applyAlign(editor, mode) });
  }
  p.addCommand({ id: "align-clear", name: t("cmd.align-clear"), editorCallback: (editor: Editor) => applyAlign(editor, "none") });
  p.addCommand({ id: "insert-image", name: t("cmd.insert-image"), icon: "image-plus", editorCallback: (editor: Editor, view) => { if (view instanceof MarkdownView) new InsertImageModal(p.app, p, editor, view).open(); } });
  p.addCommand({ id: "open-writing-panel", name: t("cmd.open-writing-panel"), icon: "pen-line", callback: () => { void p.activatePanel(); } });
  p.addCommand({ id: "raya-convert", name: t("cmd.raya-convert"), icon: "minus", editorCallback: (editor: Editor) => {
    const r = convertDialogueDashes(editor.getValue());
    if (!r.changed) { new Notice("No lines starting with a dash found."); return; }
    const last = editor.lastLine();
    editor.replaceRange(r.text, { line: 0, ch: 0 }, { line: last, ch: editor.getLine(last).length });
    new Notice(`${r.changed} dialogue line${r.changed === 1 ? "" : "s"} now start with a raya (—).`);
  } });
}

function checkCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "check-selection", name: t("cmd.check-selection"), icon: "spell-check", editorCallback: () => { void p.runCheck("selection"); } });
  p.addCommand({ id: "check-section", name: t("cmd.check-section"), icon: "spell-check", editorCallback: () => { void p.runCheck("section"); } });
  p.addCommand({ id: "check-note", name: t("cmd.check-note"), icon: "spell-check", editorCallback: () => { void p.runCheck("note"); } });
  p.addCommand({ id: "check-clear", name: t("cmd.check-clear"), callback: () => p.clearCheck() });
}

function scriptCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "script-new", name: t("cmd.script-new"), icon: "clapperboard", callback: () => p.newScript() });
  p.addCommand({ id: "script-adapt", name: t("cmd.script-adapt"), icon: "clapperboard", callback: () => { void p.adaptStory(); } });
  p.addCommand({ id: "script-export", name: t("cmd.script-export"), icon: "file-output", callback: () => { void p.exportFountain(); } });
  p.addCommand({ id: "script-toggle", name: t("cmd.script-toggle"), icon: "film", callback: () => { void p.toggleScriptMode(); } });
  for (const [k, label, icon] of [["scene", "Scene heading", "clapperboard"], ["action", "Action", "pilcrow"], ["character", "Character", "user"], ["paren", "Parenthetical", "parentheses"], ["transition", "Transition", "arrow-right"], ["centered", "Centered", "align-center"]]) {
    p.addCommand({ id: "script-el-" + k, name: t("cmd.script-el", { label }), icon, editorCallback: (editor: Editor) => p.formatLine(editor, k) });
  }
  p.addCommand({ id: "script-pagebreak", name: t("cmd.script-pagebreak"), icon: "separator-horizontal", editorCallback: (editor: Editor) => { const c = editor.getCursor(); editor.replaceRange("\n===\n\n", { line: c.line, ch: editor.getLine(c.line).length }); } });
}

function exportCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "manuscript-export", name: t("cmd.manuscript-export"), icon: "file-down", callback: () => { void p.exportManuscript(); } });
  p.addCommand({ id: "substack-copy", name: t("cmd.substack-copy"), icon: "clipboard-copy", callback: () => { void p.copyForSubstack(); } });
}

function languageCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "lang-es", name: t("cmd.lang-es"), callback: () => { void p.setNoteLang("es"); } });
  p.addCommand({ id: "lang-en", name: t("cmd.lang-en"), callback: () => { void p.setNoteLang("en-US"); } });
  p.addCommand({ id: "lang-auto", name: t("cmd.lang-auto"), callback: () => { void p.setNoteLang("auto"); } });
}

function habitCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "habits-open", name: t("cmd.habits-open"), icon: "flame", callback: () => { void p.openHabits(); } });
  p.addCommand({ id: "sprint-start", name: t("cmd.sprint-start"), icon: "timer", callback: () => p.openSprint() });
  p.addCommand({ id: "sprint-stop", name: t("cmd.sprint-stop"), icon: "timer-off", checkCallback: (checking) => { if (!p.sprint) return false; if (!checking) p.finishSprint(true); return true; } });
  p.addCommand({ id: "status-set", name: t("cmd.status-set"), icon: "circle-dot", checkCallback: mdFile(p, (f) => p.openStatus(f)) });
  p.addCommand({ id: "idea-add", name: t("cmd.idea-add"), icon: "lightbulb", checkCallback: mdFile(p, (f) => { void p.openIdea(f); }) });
  p.addCommand({ id: "genre-set", name: t("cmd.genre-set"), icon: "tags", checkCallback: mdFile(p, (f) => p.openGenre(f)) });
}

function revisionCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "draft-save", name: t("cmd.draft-save"), icon: "save", checkCallback: mdFile(p, (f) => { void p.revision.saveDraft(f); }) });
  p.addCommand({ id: "revision-open", name: t("cmd.revision-open"), icon: "git-compare", checkCallback: mdFile(p, (f) => { void p.revision.open(f); }) });
  p.addCommand({ id: "revision-marks", name: t("cmd.revision-marks"), icon: "diff", checkCallback: mdFile(p, (f) => { void p.revision.toggleMarks(f.path); }) });
  p.addCommand({ id: "revision-word", name: t("cmd.revision-word"), icon: "file-diff", checkCallback: mdFile(p, (f) => { void p.revision.exportTracked(f.path); }) });
  p.addCommand({ id: "draft-recover", name: t("cmd.draft-recover"), icon: "archive-restore", callback: () => { void p.revision.recover(); } });
  p.addCommand({ id: "revision-goal", name: t("cmd.revision-goal"), icon: "target", checkCallback: mdFile(p, (f) => p.revision.setGoal(f.path)) });
}

function submissionCommands(p: AuthorsToolbox): void {
  p.addCommand({ id: "submissions-open", name: t("cmd.submissions-open"), icon: "send", callback: () => { void p.submissions.openView(); } });
  p.addCommand({ id: "contest-new", name: t("cmd.contest-new"), icon: "trophy", callback: () => p.submissions.newContestDialog() });
  p.addCommand({ id: "contest-import", name: t("cmd.contest-import"), icon: "file-input", callback: () => p.submissions.importDialog() });
  p.addCommand({ id: "submission-add", name: t("cmd.submission-add"), icon: "send", checkCallback: mdFile(p, (f) => p.submissions.addDialog(f)) });
  p.addCommand({ id: "contest-export", name: t("cmd.contest-export"), icon: "file-check", checkCallback: mdFile(p, (f) => p.submissions.exportFor(f)) });
  p.addCommand({ id: "contest-ics", name: t("cmd.contest-ics"), icon: "calendar-plus", callback: () => { void p.submissions.exportIcs(); } });
}
