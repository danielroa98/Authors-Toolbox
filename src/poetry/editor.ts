import type { MarkdownPostProcessorContext } from "obsidian";
import { Decoration, EditorView, GutterMarker, gutter } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import { RangeSetBuilder, StateField } from "@codemirror/state";
import type { EditorState, Extension } from "@codemirror/state";
import { MARK } from "../constants";
import { renderInlineInto } from "../screenplay/editor";
import { detectLang, baseLang } from "../text/analysis";
import { analyzePoem, poemLines } from "./metrics";
import { isPoemFM, isPoemText } from "./poem";

/* ======================================================================
   POEM LAYOUT — in the editor and in Reading view, every line stays a line,
   indentation is kept, and long lines wrap with a hanging indent.
   ====================================================================== */

export function docIsPoem(state: EditorState): boolean {
  return isPoemText(state.doc.sliceString(0, Math.min(state.doc.length, 3000)));
}

/** Marks the editor of a poem note, so the stylesheet can lay lines out as verse. */
export const poemAttrs: Extension = EditorView.editorAttributes.compute(["doc"], (state: EditorState): Record<string, string> => (docIsPoem(state) ? { class: "at-poem" } : {}));

/**
 * Reading view: rebuild each stanza from its source lines. Markdown would otherwise merge lines
 * (with "strict line breaks" on), drop leading spaces, or turn indented lines into code blocks.
 */
export function poemPostProcess(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
  if (!isPoemFM(ctx.frontmatter as Record<string, unknown> | undefined)) return;
  const info = ctx.getSectionInfo(el);
  if (!info) return;
  // leave headings, callouts, embeds, lists, tables and rules as Obsidian renders them
  if (el.querySelector(".callout, .frontmatter, .metadata-container, img, .internal-embed, h1, h2, h3, h4, h5, h6, ul, ol, table, hr")) return;
  const lines = info.text.split("\n").slice(info.lineStart, info.lineEnd + 1);
  // skip code and hidden %% comments (but not %%center%%-style alignment markers)
  const isComment = (l: string) => /^\s*%%/.test(l) && !MARK.test(l.trimStart());
  if (!lines.some((l) => l.trim()) || lines.some((l) => /^\s*(```|~~~)/.test(l) || isComment(l))) return;
  el.empty();
  el.addClass("at-poem-sec");
  const stanza = el.createDiv({ cls: "at-stanza" });
  for (const raw of lines) {
    if (!raw.trim()) continue;
    let line = raw.replace(/^\s*>\s?/, "");
    const lead = /^[ \t]*/.exec(line)?.[0] ?? "";
    line = line.slice(lead.length);
    const mk = MARK.exec(line);
    let align = "";
    if (mk) { align = mk[2]; line = mk[1] + line.slice(mk[0].length); }
    const div = stanza.createDiv({ cls: "at-verse" + (align === "center" || align === "right" ? ` at-verse-${align}` : "") });
    div.setCssProps({ "--at-vi": `${(lead.replace(/\t/g, "    ").length * 0.5).toFixed(1)}em` });
    renderInlineInto(div, line);
  }
}

/* ======================================================================
   LINE NUMBERS — every fifth line of verse is numbered in the margin.
   Titles, epigraphs, dedications and comments are not lines of the poem.
   ====================================================================== */

/** Verse number (1-based) of each line of verse, keyed by 0-based line in the note. */
export function verseNumbers(text: string): Map<number, number> {
  const out = new Map<number, number>();
  poemLines(text).forEach((l, k) => out.set(l.line, k + 1));
  return out;
}

class NumberMarker extends GutterMarker {
  constructor(readonly n: number) { super(); }
  eq(other: GutterMarker): boolean { return other instanceof NumberMarker && other.n === this.n; }
  toDOM(): Node { return document.createTextNode(String(this.n)); }
}

const MAX_DOC = 60000;   // numbering and meter marks are skipped for very long notes

const numbersField = StateField.define<Map<number, number>>({
  create: (state) => numbersOf(state),
  update: (v, tr) => (tr.docChanged ? numbersOf(tr.state) : v),
});

function numbersOf(state: EditorState): Map<number, number> {
  if (state.doc.length > MAX_DOC || !docIsPoem(state)) return new Map();
  return verseNumbers(state.doc.toString());
}

/** Gutter with the number of every fifth line of verse. */
export const poemNumbers: Extension = [
  numbersField,
  gutter({
    class: "at-poem-nums",
    lineMarker(view, block) {
      const n = view.state.field(numbersField).get(view.state.doc.lineAt(block.from).number - 1);
      return n && n % 5 === 0 ? new NumberMarker(n) : null;
    },
    lineMarkerChange: (u) => u.docChanged,
  }),
];

/* ======================================================================
   METER MARKS — lines more than one syllable away from the note's `meter`
   property are underlined (a wavy line), the same lines the Poem tab lists.
   ====================================================================== */

/** A value in the note's front matter, read without parsing the whole YAML. */
export function frontValue(text: string, key: string): string {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!fm) return "";
  const m = new RegExp(`^${key}\\s*:\\s*(.+?)\\s*$`, "mi").exec(fm[1]);
  return m ? m[1].replace(/^["']|["']$/g, "") : "";
}

function meterMarks(state: EditorState): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  if (state.doc.length > MAX_DOC || !docIsPoem(state)) return b.finish();
  const text = state.doc.toString();
  const meter = frontValue(text, "meter");
  if (!meter) return b.finish();
  const lang = frontValue(text, "lang");
  const p = analyzePoem(text, lang ? baseLang(lang) : detectLang(text.slice(0, 2000)), { meter });
  if (!p.target) return b.finish();
  for (const l of p.lines) {
    if (l.meterDiff === undefined || Math.abs(l.meterDiff) < 2) continue;
    const line = state.doc.line(l.line + 1);
    if (line.to > line.from) b.add(line.from, line.to, Decoration.mark({ class: "at-meter-off", attributes: { title: `${l.syllables} syllables (${l.meterDiff > 0 ? "+" : "−"}${Math.abs(l.meterDiff)})` } }));
  }
  return b.finish();
}

export const poemMeterMarks: Extension = StateField.define<DecorationSet>({
  create: meterMarks,
  update: (v, tr) => (tr.docChanged ? meterMarks(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
});
