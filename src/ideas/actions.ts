import { Notice, TFile, TFolder, normalizePath } from "obsidian";
import { IdeaModal } from "./modal";
import { addIdea, ideaTarget, ideasPath, newIdeasNote, promptsFor } from "./ideas";
import type { IdeaKind } from "./ideas";
import { formOf } from "../habits/genres";
import { kindOf } from "../habits/status";
import { baseLang } from "../text/analysis";
import type AuthorsToolbox from "../main";

const fmOf = (plugin: AuthorsToolbox, f: TFile): Record<string, unknown> => (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {});
const folderOf = (plugin: AuthorsToolbox): string => plugin.prefs.ideasFolder.trim() || "Ideas";

/** The ideas note for a work: the one at the usual path, or any note whose `idea-for` names the work. */
export function findIdeas(plugin: AuthorsToolbox, work: TFile): TFile | null {
  const vault = plugin.app.vault;
  const direct = vault.getAbstractFileByPath(normalizePath(ideasPath(folderOf(plugin), work.basename)));
  if (direct instanceof TFile) return direct;
  const name = work.basename.toLowerCase();
  return vault.getMarkdownFiles().find((f) => {
    const fm = fmOf(plugin, f);
    return fm.type === "ideas" && ideaTarget(fm).toLowerCase() === name;
  }) ?? null;
}

/** Adds an idea to the work's ideas note, creating the note (and its folder) the first time. */
export async function addIdeaFor(plugin: AuthorsToolbox, work: TFile, kind: IdeaKind, idea: string): Promise<TFile | null> {
  const vault = plugin.app.vault;
  try {
    let note = findIdeas(plugin, work);
    if (!note) {
      const path = normalizePath(ideasPath(folderOf(plugin), work.basename));
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir && !(vault.getAbstractFileByPath(dir) instanceof TFolder)) await vault.createFolder(dir);
      note = await vault.create(path, newIdeasNote(work.basename));
    }
    await vault.process(note, (t) => addIdea(t, kind, idea));
    return note;
  } catch (e) {
    new Notice("Couldn't save the idea: " + (e instanceof Error ? e.message : String(e)));
    return null;
  }
}

export function openIdeaNote(plugin: AuthorsToolbox, work: TFile): void {
  const note = findIdeas(plugin, work);
  if (note) void plugin.app.workspace.getLeaf(false).openFile(note);
  else new Notice("No ideas note for this work yet.");
}

/** Command: write an idea for what could follow this work. */
export async function openIdeaModal(plugin: AuthorsToolbox, work: TFile, after?: () => void): Promise<void> {
  const text = await plugin.app.vault.cachedRead(work);
  const fm = fmOf(plugin, work);
  const lang = plugin.noteLang(work).code;
  const prompts = promptsFor(text, kindOf(formOf(fm)), lang === "auto" ? undefined : baseLang(lang));
  new IdeaModal(plugin.app, work.basename, prompts, !!findIdeas(plugin, work), (kind, idea) => {
    void addIdeaFor(plugin, work, kind, idea).then((note) => { if (note) { new Notice(`Idea saved in “${note.basename}”.`); after?.(); } });
  }, () => openIdeaNote(plugin, work)).open();
}
