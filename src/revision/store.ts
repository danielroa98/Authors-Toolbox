import type { DataAdapter } from "obsidian";
import { SidecarStore, hash, sidecarFileName } from "../storage/sidecar";

/* ======================================================================
   DRAFTS — copies of a note kept for revision.
   One JSON file per note in a (by default hidden) folder of the vault, so
   drafts sync with the vault but never appear in search, the graph,
   Dataview or word counts, and survive uninstalling the plugin.
   ====================================================================== */

export interface Draft {
  id: string;
  name: string;
  /** Milliseconds since 1970. */
  created: number;
  /** Kept automatically (daily checkpoint, before a restore); pruned after some days. */
  auto?: boolean;
  /** The writer's note about this draft. */
  note?: string;
  words: number;
  /** The whole note, front matter included. */
  text: string;
}

export interface RevisionGoal {
  /** "cut": cut `value` percent of the words; "words": reach `value` words. */
  kind: "cut" | "words";
  value: number;
  /** Draft the goal is measured from. */
  from: string;
}

export interface DraftFile {
  version: 1;
  path: string;
  drafts: Draft[];
  goal?: RevisionGoal;
}

export { hash };

/** File name for a note's drafts: a readable part plus a hash of the full path. */
export const draftFileName = sidecarFileName;

const DAY = 86400000;

/** Short date (and time) of a draft: "14 Oct, 09:30"; the year only when it isn't this year. */
export function draftWhen(d: Draft | number, withTime = true): string {
  const t = new Date(typeof d === "number" ? d : d.created);
  const date = t.toLocaleDateString(undefined, { day: "numeric", month: "short", year: t.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  return withTime ? `${date}, ${t.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : date;
}

export class DraftStore {
  private readonly files: SidecarStore<DraftFile>;

  constructor(adapter: DataAdapter, folder: () => string) {
    this.files = new SidecarStore<DraftFile>({
      adapter, folder, defaultFolder: ".authors-toolbox/drafts", version: 1,
      empty: (path) => ({ version: 1, path, drafts: [] }),
      normalize: (raw, path) => {
        if (!Array.isArray(raw.drafts)) return null;
        const drafts = (raw.drafts as Draft[]).slice().sort((x, y) => x.created - y.created);
        return { version: 1, path, drafts, goal: raw.goal as RevisionGoal | undefined };
      },
      isEmpty: (df) => !df.drafts.length && !df.goal,
    });
  }

  load(path: string): Promise<DraftFile> { return this.files.load(path); }
  save(df: DraftFile): Promise<void> { return this.files.save(df); }

  /** Every note that has drafts (for recovering deleted notes). */
  all(): Promise<DraftFile[]> { return this.files.all(); }

  async list(path: string): Promise<Draft[]> { return (await this.load(path)).drafts; }

  async latest(path: string): Promise<Draft | null> { const d = await this.list(path); return d.length ? d[d.length - 1] : null; }

  async get(path: string, id: string): Promise<Draft | null> { return (await this.list(path)).find((d) => d.id === id) ?? null; }

  async add(path: string, text: string, words: number, opts: { name: string; note?: string; auto?: boolean; now?: number }): Promise<Draft> {
    const df = await this.load(path);
    const created = opts.now ?? Date.now();
    const d: Draft = { id: created.toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0"), name: opts.name, created, words, text };
    if (opts.note) d.note = opts.note;
    if (opts.auto) d.auto = true;
    df.drafts.push(d);
    df.drafts.sort((x, y) => x.created - y.created);
    await this.save(df);
    return d;
  }

  async update(path: string, id: string, change: Partial<Pick<Draft, "name" | "note" | "auto">>): Promise<void> {
    const df = await this.load(path);
    const d = df.drafts.find((x) => x.id === id);
    if (!d) return;
    Object.assign(d, change);
    if (!d.note) delete d.note;
    if (!d.auto) delete d.auto;
    await this.save(df);
  }

  async remove(path: string, id: string): Promise<void> {
    const df = await this.load(path);
    df.drafts = df.drafts.filter((d) => d.id !== id);
    if (df.goal && df.goal.from === id) delete df.goal;
    await this.save(df);
  }

  async setGoal(path: string, goal: RevisionGoal | null): Promise<void> {
    const df = await this.load(path);
    if (goal) df.goal = goal; else delete df.goal;
    await this.save(df);
  }

  /** Automatic drafts older than `days` are dropped (never the latest draft, never the goal's draft). */
  async pruneAuto(path: string, days: number, now = Date.now()): Promise<number> {
    const df = await this.load(path);
    const last = df.drafts[df.drafts.length - 1];
    const keep = df.drafts.filter((d) => !d.auto || d === last || d.id === df.goal?.from || now - d.created < days * DAY);
    const n = df.drafts.length - keep.length;
    if (n) { df.drafts = keep; await this.save(df); }
    return n;
  }

  /** A renamed note keeps its drafts. */
  rename(from: string, to: string): Promise<void> { return this.files.rename(from, to); }

  /** Forget cached files (after the folder setting changes). */
  clear(): void { this.files.clear(); }
}
