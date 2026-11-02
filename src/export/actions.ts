import { Notice, MarkdownView, TFile, TFolder } from "obsidian";
import { ExportManuscriptModal } from "../modals/export-manuscript";
import { SubstackModal } from "../modals/substack";
import { buildSubstack, substackNotes } from "./substack";
import { buildManuscript, compileProject } from "./manuscript";
import type { ProjectEntry } from "./manuscript";
import { isPoemFM, isPoemText } from "../poetry/poem";
import { isScriptText } from "../screenplay/fountain";
import { baseLang, detectLang } from "../text/analysis";
import { fmText } from "../view/helpers";
import type AuthorsToolbox from "../main";

/** Open the manuscript export window for a story or poem note (the active one by default). Anthology notes export as a project. */
export async function exportManuscript(plugin: AuthorsToolbox, file?: TFile, contest?: string): Promise<void> {
  const v = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  const f = file ?? v?.file ?? null;
  if (!f || f.extension !== "md") { new Notice("Open the story you want to export first."); return; }
  const fm = (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
  if (fmText(fm.type).toLowerCase().replace(/\[\[|\]\]/g, "") === "anthology") { await plugin.exportProject(f); return; }
  const text = v && v.file === f && v.editor ? v.editor.getValue() : await plugin.app.vault.read(f);
  if (isScriptText(text)) { new Notice("This note is a script. Use the screenplay export command for it instead."); return; }
  const ms = buildManuscript(text, { fallbackTitle: f.basename, fmTitle: typeof fm.title === "string" ? fm.title : undefined, authorNames: [plugin.prefs.authorName], poem: isPoemFM(fm) || isPoemText(text) });
  new ExportManuscriptModal(plugin.app, plugin, {
    ms, folder: f.parent?.path ?? "", baseName: f.basename, lang: plugin.langOf(f, text),
    pseudonym: typeof fm.pseudonym === "string" ? fm.pseudonym : undefined,
    path: f.path, raw: text, contest, cover: fmText(fm.cover) || undefined,
  }).open();
}

/** Open the Substack window for a story or poem note (the active one by default): title, subtitle and text to paste. */
export async function copyForSubstack(plugin: AuthorsToolbox, file?: TFile): Promise<void> {
  const v = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  const f = file ?? v?.file ?? null;
  if (!f || f.extension !== "md") { new Notice("Open the story or poem you want to post first."); return; }
  const text = v && v.file === f && v.editor ? v.editor.getValue() : await plugin.app.vault.read(f);
  if (isScriptText(text)) { new Notice("This note is a script. Substack posts are made from stories and poems."); return; }
  const fm = (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
  const poem = isPoemFM(fm) || isPoemText(text);
  const ms = buildManuscript(text, { fallbackTitle: f.basename, fmTitle: typeof fm.title === "string" ? fm.title : undefined, authorNames: [plugin.prefs.authorName], poem, links: true });
  const post = buildSubstack(ms, typeof fm.subtitle === "string" ? fm.subtitle : undefined);
  if (!post.blocks.length) { new Notice("This note has no text to post yet."); return; }
  new SubstackModal(plugin.app, post, substackNotes(text, ms), poem).open();
}

/** Language of a note for labels ("FIN" / "END"). */
export function langOf(plugin: AuthorsToolbox, f: TFile, text: string): "es" | "en" {
  const code = plugin.noteLang(f).code;
  return baseLang(code === "auto" ? detectLang(text) : code);
}

/**
 * Export several notes as one manuscript: an anthology note (the stories whose `anthology`
 * property links to it, plus any it links to in its text) or a folder of chapter notes.
 */
export async function exportProject(plugin: AuthorsToolbox, source: TFile | TFolder): Promise<void> {
  const files = source instanceof TFolder ? plugin.folderNotes(source) : plugin.anthologyNotes(source);
  if (!files.length) {
    new Notice(source instanceof TFolder ? "No notes to export in this folder." : "No stories found for this anthology. Link it from a story's “anthology” property.");
    return;
  }
  const entries: ProjectEntry[] = [];
  let sample = "";
  for (const f of files) {
    const text = await plugin.app.vault.cachedRead(f);
    if (isScriptText(text)) continue;
    const fm = (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
    entries.push({ text, title: f.basename, fmTitle: typeof fm.title === "string" ? fm.title : undefined, poem: isPoemFM(fm) || isPoemText(text) });
    if (sample.length < 20000) sample += text.slice(0, 20000 - sample.length);
  }
  const fm = source instanceof TFile ? (plugin.app.metadataCache.getFileCache(source)?.frontmatter ?? {}) as Record<string, unknown> : {};
  const title = typeof fm.title === "string" && fm.title.trim() ? fm.title.trim() : source instanceof TFile ? source.basename : source.name;
  const ms = compileProject(title, entries, [plugin.prefs.authorName]);
  const lang = source instanceof TFile ? plugin.langOf(source, sample) : baseLang(detectLang(sample));
  const kind = lang === "es" ? (entries.length === 1 ? "texto" : "textos") : (entries.length === 1 ? "note" : "notes");
  new ExportManuscriptModal(plugin.app, plugin, {
    ms, folder: source instanceof TFile ? source.parent?.path ?? "" : source.path, baseName: title, lang,
    pseudonym: typeof fm.pseudonym === "string" ? fm.pseudonym : undefined, note: `${entries.length} ${kind}`, cover: fmText(fm.cover) || undefined,
  }).open();
}

/** Sort notes by their `order` property, then `date_created`, then name. */
export function sortNotes(plugin: AuthorsToolbox, files: TFile[]): TFile[] {
  const key = (f: TFile) => {
    const fm = (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
    const order = typeof fm.order === "number" ? fm.order : parseFloat(fmText(fm.order));
    return { order: Number.isFinite(order) ? order : Infinity, date: fmText(fm.date_created), name: f.basename };
  };
  return files.map((f) => ({ f, k: key(f) })).sort((a, b) =>
    (a.k.order === b.k.order ? 0 : a.k.order - b.k.order) || a.k.date.localeCompare(b.k.date) || a.k.name.localeCompare(b.k.name, undefined, { numeric: true }))
    .map((x) => x.f);
}

/** Markdown notes of a folder and its subfolders (subfolders after the notes, alphabetically). */
export function folderNotes(plugin: AuthorsToolbox, folder: TFolder): TFile[] {
  const notes = folder.children.filter((c): c is TFile => c instanceof TFile && c.extension === "md");
  const subs = folder.children.filter((c): c is TFolder => c instanceof TFolder && c.name !== "Exports").sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return [...plugin.sortNotes(notes), ...subs.flatMap((s) => plugin.folderNotes(s))];
}

/** Stories of an anthology: linked from the anthology's text (in that order), then those whose `anthology` property points to it. */
export function anthologyNotes(plugin: AuthorsToolbox, anth: TFile): TFile[] {
  const mc = plugin.app.metadataCache;
  const out: TFile[] = [];
  const isStory = (f: TFile) => f !== anth && f.extension === "md";
  for (const l of mc.getFileCache(anth)?.links ?? []) {
    const f = mc.getFirstLinkpathDest(l.link.split("#")[0], anth.path);
    if (f && isStory(f) && !out.includes(f)) out.push(f);
  }
  const members: TFile[] = [];
  // notes that link here (resolved links include front matter links); keep those whose anthology property names this note
  for (const [src, dests] of Object.entries(mc.resolvedLinks)) {
    if (!dests[anth.path]) continue;
    const f = plugin.app.vault.getAbstractFileByPath(src);
    if (!(f instanceof TFile) || !isStory(f) || out.includes(f)) continue;
    const fm = (mc.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
    const raw: unknown[] = Array.isArray(fm.anthology) ? fm.anthology as unknown[] : [fm.anthology];
    const hit = raw.some((x) => {
      const link = fmText(x).replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0].trim();
      return !!link && mc.getFirstLinkpathDest(link, f.path) === anth;
    });
    if (hit) members.push(f);
  }
  return [...out, ...plugin.sortNotes(members)];
}
