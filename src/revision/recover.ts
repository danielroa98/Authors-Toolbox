import type { Draft, DraftFile } from "./store";

/* ======================================================================
   RECOVER A DELETED NOTE — notes whose drafts are still kept but whose file no longer exists.
   Pure functions; the window and the vault work are in modals and the controller.
   ====================================================================== */

export interface Recoverable {
  /** Where the note was. */
  path: string;
  name: string;
  /** Drafts, newest first. */
  drafts: Draft[];
}

/** Notes with drafts that are no longer in the vault, the most recently drafted first. */
export function recoverable(files: DraftFile[], exists: (path: string) => boolean): Recoverable[] {
  const out: Recoverable[] = [];
  for (const f of files) {
    if (!f.drafts.length || exists(f.path)) continue;
    const drafts = f.drafts.slice().sort((a, b) => b.created - a.created);
    out.push({ path: f.path, name: f.path.split("/").pop()?.replace(/\.md$/i, "") ?? f.path, drafts });
  }
  return out.sort((a, b) => b.drafts[0].created - a.drafts[0].created);
}

/** A path inside `Recovered/` that does not collide with an existing one ("Recovered/Story.md", "Recovered/Story (2).md"…). */
export function recoveredPath(name: string, taken: (path: string) => boolean): string {
  const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "Note";
  let path = `Recovered/${clean}.md`;
  for (let n = 2; taken(path); n++) path = `Recovered/${clean} (${n}).md`;
  return path;
}

/** Folders to create, outermost first, so that `path` can be written ("A/B/C.md" → ["A", "A/B"]). */
export function missingFolders(path: string, exists: (folder: string) => boolean): string[] {
  const parts = path.split("/").slice(0, -1);
  const out: string[] = [];
  let cur = "";
  for (const p of parts) { cur = cur ? `${cur}/${p}` : p; if (!exists(cur)) out.push(cur); }
  return out;
}
