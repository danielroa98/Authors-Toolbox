import { normalizePath } from "obsidian";
import type { DataAdapter } from "obsidian";

/* ======================================================================
   SIDECAR FILES — small JSON files the plugin keeps next to your notes.
   One file per note in a (by default hidden) folder of the vault, so the data
   syncs with the vault, never shows up in search, the graph, Dataview or word
   counts, and stays if the plugin is uninstalled. Used for drafts and for
   submissions.

   Safety rules (they matter on phones and with sync services):
   - a file written by a newer version of the plugin is never overwritten;
   - a file that cannot be read is kept as `<name>.corrupt`, not silently replaced;
   - every save keeps a `<name>.tmp` copy until the real file is written, and a
     half-written file is recovered from it on the next load.
   ====================================================================== */

/** FNV-1a hash of a string, as 8 hex digits. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** File name for a note's sidecar: a readable part plus a hash of the full path. */
export function sidecarFileName(path: string): string {
  const base = (path.split("/").pop() ?? path).replace(/\.md$/i, "");
  const slug = base.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).toLowerCase();
  return `${slug || "note"}-${hash(path)}.json`;
}

export interface SidecarRecord {
  version: number;
  /** Path of the note the record belongs to. */
  path: string;
}

export interface SidecarOptions<T extends SidecarRecord> {
  adapter: DataAdapter;
  /** The folder setting (may be empty: then `defaultFolder` is used). */
  folder: () => string;
  defaultFolder: string;
  /** Schema version this build writes. */
  version: number;
  /** A new, empty record for a note. */
  empty: (path: string) => T;
  /** Check a parsed file and return the record, or null when it isn't one. */
  normalize: (raw: Record<string, unknown>, path: string) => T | null;
  /** An empty record is not worth a file: saving it removes the file. */
  isEmpty: (rec: T) => boolean;
}

export class SidecarStore<T extends SidecarRecord> {
  private readonly cache = new Map<string, T>();
  private readonly locked = new Set<string>();

  constructor(private readonly o: SidecarOptions<T>) {}

  dir(): string { return normalizePath(this.o.folder().trim() || this.o.defaultFolder); }
  fileOf(path: string): string { return `${this.dir()}/${sidecarFileName(path)}`; }

  /** True when the note's file comes from a newer version of the plugin and is therefore left alone. */
  isLocked(path: string): boolean { return this.locked.has(path); }

  private async parse(file: string, path: string): Promise<T | "newer" | null> {
    let raw: unknown;
    try { raw = JSON.parse(await this.o.adapter.read(file)); } catch { return null; }
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.version === "number" && obj.version > this.o.version) return "newer";
    return this.o.normalize(obj, path);
  }

  async load(path: string): Promise<T> {
    const hit = this.cache.get(path);
    if (hit) return hit;
    const f = this.fileOf(path);
    let rec = this.o.empty(path);
    try {
      const a = this.o.adapter;
      let got: T | "newer" | null = null;
      if (await a.exists(f)) {
        got = await this.parse(f, path);
        if (got === null) {
          // unreadable: look for the copy kept by the last save, and keep the damaged file for the writer
          const tmp = await this.recover(f, path);
          try { await a.write(f + ".corrupt", await a.read(f)); } catch { /* ignore */ }
          got = tmp;
        }
      } else if (await a.exists(f + ".tmp")) {
        got = await this.recover(f, path);
      }
      if (got === "newer") { this.locked.add(path); console.warn("Authors Toolbox: the data of", path, "was written by a newer version; leaving it unchanged."); }
      else if (got) rec = got;
    } catch (e) {
      console.error("Authors Toolbox: could not read", f, e);
    }
    this.cache.set(path, rec);
    return rec;
  }

  private async recover(file: string, path: string): Promise<T | null> {
    const tmp = file + ".tmp";
    if (!(await this.o.adapter.exists(tmp))) return null;
    const got = await this.parse(tmp, path);
    return got && got !== "newer" ? got : null;
  }

  private async ensureDir(): Promise<void> {
    let acc = "";
    for (const part of this.dir().split("/")) {
      acc = acc ? `${acc}/${part}` : part;
      if (!(await this.o.adapter.exists(acc))) await this.o.adapter.mkdir(acc);
    }
  }

  async save(rec: T): Promise<void> {
    if (this.locked.has(rec.path)) return;
    const a = this.o.adapter;
    await this.ensureDir();
    const f = this.fileOf(rec.path);
    if (this.o.isEmpty(rec)) {
      if (await a.exists(f)) await a.remove(f);
      if (await a.exists(f + ".tmp")) await a.remove(f + ".tmp");
    } else {
      const json = JSON.stringify({ ...rec, version: this.o.version });
      await a.write(f + ".tmp", json);
      await a.write(f, json);
      await a.remove(f + ".tmp");
    }
    this.cache.set(rec.path, rec);
  }

  /** Every record in the folder (for dashboards). Files that cannot be read are skipped. */
  async all(): Promise<T[]> {
    const a = this.o.adapter;
    const dir = this.dir();
    if (!(await a.exists(dir))) return [];
    const out: T[] = [];
    for (const f of (await a.list(dir)).files) {
      if (!f.endsWith(".json")) continue;
      let path = "";
      try {
        const p = (JSON.parse(await a.read(f)) as { path?: unknown }).path;
        if (typeof p === "string") path = p;
      } catch { continue; }
      if (!path) continue;
      const rec = await this.load(path);
      if (!this.o.isEmpty(rec)) out.push(rec);
    }
    return out;
  }

  /** A renamed note keeps its record. */
  async rename(from: string, to: string): Promise<void> {
    const a = this.o.adapter;
    const src = this.fileOf(from);
    if (!this.cache.has(from) && !(await a.exists(src))) return;
    const rec = await this.load(from);
    if (this.locked.has(from)) return;
    this.cache.delete(from);
    await this.save({ ...rec, path: to });
    if (await a.exists(src)) await a.remove(src);
  }

  /** Forget cached records (after the folder setting changes). */
  clear(): void { this.cache.clear(); this.locked.clear(); }
}
