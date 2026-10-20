import { Notice, MarkdownView, TFile, TFolder, normalizePath, Editor } from "obsidian";
import { DocRange } from "../editor/issues";
import { TextPrompt } from "../modals/prompts";
import { SCRIPTS_FOLDER_DEFAULT, scriptTemplate } from "./editor";
import { SP_SCENE, SP_TRANS_WORDS, isScriptText, isUpperLine, toFountain } from "./fountain";
import { baseLang, detectLang } from "../text/analysis";
import type AuthorsToolbox from "../main";

export function lineRange(plugin: AuthorsToolbox, n: number): DocRange {
  const ed = plugin.target && plugin.target.editor;
  if (!ed) return { from: 0, to: 0 };
  const from = ed.posToOffset({ line: n, ch: 0 });
  return { from, to: from + ed.getLine(n).length };
}

export function formatLine(plugin: AuthorsToolbox, editor: Editor, kind: string): void {
  const c = editor.getCursor();
  const n = c.line;
  const t = editor.getLine(n);
  const core = t.trim().replace(/^[.!@>~]\s*/, "").replace(/\s*<\s*$/, "").replace(/\^\s*$/, "");
  let out = core, needBlankBefore = true, needBlankAfter = false;
  const up = (s: string): string => s.toUpperCase();
  if (kind === "scene") {
    out = core ? (SP_SCENE.test(core) ? up(core) : up("INT. " + core)) : "INT. ";
    needBlankAfter = !!core;
  } else if (kind === "character") {
    out = up(core);
  } else if (kind === "transition") {
    out = up(core || "CUT TO:"); if (!/(TO|A):$/.test(out) && !SP_TRANS_WORDS.test(out)) out = "> " + out; needBlankAfter = true;
  } else if (kind === "centered") {
    out = "> " + (core || "THE END") + " <"; needBlankAfter = true;
  } else if (kind === "paren") {
    out = "(" + core.replace(/^\(|\)$/g, "") + ")"; needBlankBefore = false;
  } else if (kind === "action") {
    out = isUpperLine(core) || SP_SCENE.test(core) ? "!" + core : core;
  }
  const prevBlank = n === 0 || !editor.getLine(n - 1).trim();
  const nextBlank = n >= editor.lastLine() || !editor.getLine(n + 1).trim();
  const pre = needBlankBefore && !prevBlank ? "\n" : "";
  const post = needBlankAfter && !nextBlank ? "\n" : "";
  editor.replaceRange(pre + out + post, { line: n, ch: 0 }, { line: n, ch: t.length });
  const ln = n + (pre ? 1 : 0);
  editor.setCursor({ line: ln, ch: kind === "paren" ? out.length - 1 : out.length });
}

export function scriptsFolder(plugin: AuthorsToolbox): string {
  return normalizePath(plugin.prefs.scriptsFolder || SCRIPTS_FOLDER_DEFAULT);
  }

export async function createScript(plugin: AuthorsToolbox, title: string, opts: { adapted?: string; lang?: string; format?: string }): Promise<TFile> {
  const folder = plugin.scriptsFolder();
  if (!(plugin.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await plugin.app.vault.createFolder(folder);
  const safe = title.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || "Untitled script";
  let path = `${folder}/${safe}.md`, k = 2;
  while (plugin.app.vault.getAbstractFileByPath(path)) path = `${folder}/${safe} ${k++}.md`;
  const d = new Date(), p = (x: number): string => String(x).padStart(2, "0");
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const guide = !!plugin.app.metadataCache.getFirstLinkpathDest("Screenplay Format Guide", "");
  return await plugin.app.vault.create(path, scriptTemplate({ title, date, author: plugin.prefs.authorName, guide, ...(opts || {}) }));
}

export function newScript(plugin: AuthorsToolbox): void {
  new TextPrompt(plugin.app, "New script", "", (title: string) => {
    void (async (): Promise<void> => {
      const f = await plugin.createScript(title, {});
      await plugin.app.workspace.getLeaf(false).openFile(f);
    })();
  }, "Created in " + plugin.scriptsFolder()).open();
}

export async function adaptStory(plugin: AuthorsToolbox): Promise<void> {
  const v = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!v || !v.file) { new Notice("Open the story you want to adapt first."); return; }
  const story = v.file;
  const text = v.editor ? v.editor.getValue() : await plugin.app.vault.read(story);
  const lang = baseLang(plugin.noteLang(story).code === "auto" ? detectLang(text) : plugin.noteLang(story).code);
  const suffix = lang === "es" ? " (guion)" : " (screenplay)";
  new TextPrompt(plugin.app, "Adapt into a script", story.basename + suffix, (title: string) => {
    void (async (): Promise<void> => {
      const f = await plugin.createScript(title, { adapted: story.basename, lang, format: "short" });
      // story on the left, script on the right
      const leaf = plugin.app.workspace.getLeaf("split", "vertical");
      await leaf.openFile(f);
      new Notice("Script created next to the story. Turn each scene of the story into a scene heading, action and dialogue.");
    })();
  }, "The script opens to the right of the story so you can adapt it scene by scene.").open();
}

export async function exportFountain(plugin: AuthorsToolbox): Promise<void> {
  const v = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!v || !v.file) { new Notice("Open a script first."); return; }
  const text = v.editor ? v.editor.getValue() : await plugin.app.vault.read(v.file);
  if (!isScriptText(text)) { new Notice("This note isn't a script (type: script)."); return; }
  const fm = ((plugin.app.metadataCache.getFileCache(v.file) || {}).frontmatter || {}) as Record<string, unknown>;
  const out = toFountain(text, Object.assign({ title: v.file.basename }, fm));
  const dir = v.file.parent && v.file.parent.path !== "/" ? v.file.parent.path + "/" : "";
  const path = normalizePath(`${dir}Exports/${v.file.basename}.fountain`);
  const folder = path.slice(0, path.lastIndexOf("/"));
  if (folder && !(plugin.app.vault.getAbstractFileByPath(folder) instanceof TFolder)) await plugin.app.vault.createFolder(folder);
  const existing = plugin.app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) await plugin.app.vault.process(existing, () => out);
  else await plugin.app.vault.create(path, out);
  new Notice(`Exported to ${path}. Open it in Final Draft, Fade In, Highland, WriterSolo or Beat.`, 8000);
}

export async function toggleScriptMode(plugin: AuthorsToolbox): Promise<void> {
  const v = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!v || !v.file) return;
  const on = !isScriptText(v.editor ? v.editor.getValue() : "");
  await plugin.app.fileManager.processFrontMatter(v.file, (fm: Record<string, unknown>) => {
    const existingCls = Array.isArray(fm.cssclasses) ? (fm.cssclasses as unknown[]) : typeof fm.cssclasses === "string" ? [fm.cssclasses] : [];
    const cls = existingCls.map((x) => String(x));
    if (on) {
      fm.type = "script";
      if (!cls.includes("screenplay")) cls.push("screenplay");
      fm.cssclasses = cls;
    } else {
      if (typeof fm.type === "string" && fm.type.toLowerCase() === "script") delete fm.type;
      const c2 = cls.filter((x) => x !== "screenplay");
      if (c2.length) fm.cssclasses = c2; else delete fm.cssclasses;
    }
  });
  new Notice(on ? "Script formatting on for this note." : "Script formatting off.");
  window.setTimeout(() => plugin.refresh(), 300);
}
