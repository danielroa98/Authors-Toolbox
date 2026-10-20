/* Items added to Obsidian's file menu (right-click in the explorer) and editor menu. */
import { MarkdownView, TFile, TFolder } from "obsidian";
import { AlignMode, MODES } from "./constants";
import { applyAlign } from "./editor/alignment";
import { InsertImageModal } from "./modals/insert-image";
import { isScriptText } from "./screenplay/fountain";
import type AuthorsToolbox from "./main";

export function registerMenus(p: AuthorsToolbox): void {
  p.registerEvent(p.app.workspace.on("file-menu", (menu, file) => {
    if (file instanceof TFolder) {
      menu.addItem((i) => i.setTitle("Export folder as one manuscript…").setIcon("book-down").setSection("action").onClick(() => { void p.exportProject(file); }));
      return;
    }
    if (!(file instanceof TFile) || file.extension !== "md") return;
    menu.addItem((i) => i.setTitle("Export manuscript…").setIcon("file-down").setSection("action").onClick(() => { void p.exportManuscript(file); }));
    menu.addItem((i) => i.setTitle("Copy for Substack…").setIcon("clipboard-copy").setSection("action").onClick(() => { void p.copyForSubstack(file); }));
    menu.addItem((i) => i.setTitle("Save a draft…").setIcon("save").setSection("action").onClick(() => { void p.revision.saveDraft(file); }));
    menu.addItem((i) => i.setTitle("Compare drafts").setIcon("git-compare").setSection("action").onClick(() => { void p.revision.open(file); }));
  }));
  p.registerEvent(p.app.workspace.on("editor-menu", (menu, editor, view) => {
    menu.addSeparator();
    for (const [mode, info] of Object.entries(MODES) as [AlignMode, { label: string; icon: string }][]) {
      menu.addItem((i) => i.setTitle(info.label).setIcon(info.icon).setSection("authors-toolbox").onClick(() => applyAlign(editor, mode)));
    }
    menu.addItem((i) => i.setTitle("Clear alignment").setIcon("eraser").setSection("authors-toolbox").onClick(() => applyAlign(editor, "none")));
    menu.addItem((i) => i.setTitle("Insert image…").setIcon("image-plus").setSection("authors-toolbox").onClick(() => new InsertImageModal(p.app, p, editor, view instanceof MarkdownView ? view : null).open()));
    if (view instanceof MarkdownView && view.file && isScriptText(editor.getValue())) {
      for (const [k, label, icon] of [["scene", "Scene heading", "clapperboard"], ["character", "Character", "user"], ["paren", "Parenthetical", "parentheses"], ["transition", "Transition", "arrow-right"], ["action", "Action", "pilcrow"]]) {
        menu.addItem((i) => i.setTitle("Format as " + label).setIcon(icon).setSection("authors-toolbox-script").onClick(() => p.formatLine(editor, k)));
      }
    }
    if (editor.somethingSelected()) menu.addItem((i) => i.setTitle("Check spelling & grammar").setIcon("spell-check").setSection("authors-toolbox").onClick(() => { void p.runCheck("selection"); }));
  }));
}
