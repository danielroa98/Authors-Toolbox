import { Notice, Platform } from "obsidian";
import { EditorView } from "@codemirror/view";
import type { TransactionSpec } from "@codemirror/state";
import { DocRange, setFind } from "../editor/issues";
import { buildScriptOutline, reorderScenes } from "../screenplay/fountain";
import { buildOutline, plainToDoc, reorder } from "../text/analysis";
import type { Para, Sentence, WordToken } from "../text/analysis";
import type AuthorsToolbox from "../main";

export function wordDocRange(plugin: AuthorsToolbox, w: WordToken): DocRange {
  if (!plugin.state) return { from: 0, to: 0 };
  const p = plugin.state.analysis.paras[w.para];
  return p ? plugin.plainDocRange(p, w.a, w.b) : { from: 0, to: 0 };
}

export function plainDocRange(plugin: AuthorsToolbox, p: Para, a: number, b: number): DocRange {
  return { from: plainToDoc(p, a), to: plainToDoc(p, b) };
  }

export function highlightSentences(plugin: AuthorsToolbox, sents: Sentence[]): void {
  if (!plugin.state) return;
  const a = plugin.state.analysis;
  plugin.showRanges(sents.map((s) => {
    const p = a.paras[s.para];
    return p ? plugin.plainDocRange(p, s.a, s.b) : { from: 0, to: 0 };
  }), 0);
}

export function ensureEditable(plugin: AuthorsToolbox): EditorView | null {
  const v = plugin.target;
  if (!v) return null;
  if (v.getMode && v.getMode() === "preview") return null;
  return plugin.cmOf(v);
}

export function closeDrawerOnPhone(plugin: AuthorsToolbox): void {
  if (Platform.isPhone) {
    try {
      const split = plugin.app.workspace.rightSplit as unknown as { collapse?: () => void };
      if (split && typeof split.collapse === "function") split.collapse();
    } catch { /* ignore */ }
  }
}

export function showRanges(plugin: AuthorsToolbox, ranges: DocRange[], current: number, select?: boolean): void {
  const v = plugin.target;
  if (!v || !ranges.length) return;
  const r = ranges[current] || ranges[0];
  if (!r) return;
  const cm = plugin.ensureEditable();
  if (!cm) {
    const line = v.editor.offsetToPos(r.from).line;
    v.setEphemeralState({ line });
    plugin.closeDrawerOnPhone();
    return;
  }
  const effects = [setFind.of({ ranges, current }), EditorView.scrollIntoView(r.from, { y: "center" })];
  const tr: TransactionSpec = { effects };
  if (select) tr.selection = { anchor: r.from, head: r.to };
  cm.dispatch(tr);
  if (ranges.length > 1) new Notice(`${current + 1} of ${ranges.length}`, 1200);
  plugin.closeDrawerOnPhone();
}

export function jumpToLine(plugin: AuthorsToolbox, line: number): void {
  const v = plugin.target;
  if (!v) return;
  const cm = plugin.ensureEditable();
  if (!cm) { v.setEphemeralState({ line }); plugin.closeDrawerOnPhone(); return; }
  const pos = v.editor.posToOffset({ line, ch: 0 });
  cm.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 40 }) });
  if (!Platform.isMobile) cm.focus();
  plugin.closeDrawerOnPhone();
}

export function selectLines(plugin: AuthorsToolbox, a: number, b: number): void {
  const v = plugin.target;
  if (!v) return;
  const ed = v.editor;
  while (b - 1 > a && !ed.getLine(b - 1).trim()) b--;
  ed.setSelection({ line: a, ch: 0 }, { line: b - 1, ch: ed.getLine(b - 1).length });
  ed.scrollIntoView({ from: { line: a, ch: 0 }, to: { line: a, ch: 0 } }, true);
  ed.focus();
  plugin.closeDrawerOnPhone();
}

export function moveSection(plugin: AuthorsToolbox, parentId: string, kind: string, from: number, to: number): void {
  const v = plugin.target;
  if (!v || !v.editor) return;
  const ed = v.editor;
  const r = kind === "c" ? reorderScenes(buildScriptOutline(ed.getValue()), parentId, from, to)
    : (kind === "h" || kind === "s") ? reorder(buildOutline(ed.getValue()), parentId, kind, from, to)
    : null;
  if (!r) { new Notice("Couldn't move that section — the text changed. Try again."); plugin.refresh(); return; }
  ed.replaceRange(r.text, { line: r.fromLine, ch: 0 }, { line: r.toLine, ch: ed.getLine(r.toLine).length });
  plugin.refresh();
}
