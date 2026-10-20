import type { DataAdapter } from "obsidian";
import { SidecarStore } from "../storage/sidecar";
import { STATUSES } from "./model";
import type { Entry, Submission } from "./model";

/* One JSON file per story with everything sent from it: .authors-toolbox/submissions/<story>-<hash>.json */

export interface SubmissionFile { version: 1; path: string; items: Submission[] }

const titleOf = (path: string): string => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

export class SubmissionStore {
  private readonly files: SidecarStore<SubmissionFile>;

  constructor(adapter: DataAdapter, folder: () => string) {
    this.files = new SidecarStore<SubmissionFile>({
      adapter, folder, defaultFolder: ".authors-toolbox/submissions", version: 1,
      empty: (path) => ({ version: 1, path, items: [] }),
      normalize: (raw, path) => {
        if (!Array.isArray(raw.items)) return null;
        // a hand-edited file may have wrong entries: keep what is usable
        const items = (raw.items as Partial<Submission>[]).filter((s): s is Submission => !!s && typeof s.id === "string" && typeof s.venue === "string")
          .map((s) => (STATUSES.includes(s.status) ? s : { ...s, status: "planned" as const }));
        return { version: 1, path, items };
      },
      isEmpty: (f) => !f.items.length,
    });
  }

  async list(path: string): Promise<Submission[]> { return (await this.files.load(path)).items; }

  async add(path: string, sub: Omit<Submission, "id">, now = Date.now()): Promise<Submission> {
    const f = await this.files.load(path);
    const s: Submission = { id: now.toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0"), ...sub };
    f.items.push(s);
    await this.files.save(f);
    return s;
  }

  async replace(path: string, sub: Submission): Promise<void> {
    const f = await this.files.load(path);
    const i = f.items.findIndex((x) => x.id === sub.id);
    if (i < 0) return;
    f.items[i] = sub;
    await this.files.save(f);
  }

  async remove(path: string, id: string): Promise<void> {
    const f = await this.files.load(path);
    f.items = f.items.filter((x) => x.id !== id);
    await this.files.save(f);
  }

  /** Every submission of every story. */
  async all(): Promise<Entry[]> {
    const out: Entry[] = [];
    for (const f of await this.files.all()) for (const sub of f.items) out.push({ path: f.path, title: titleOf(f.path), sub });
    return out;
  }

  /** The most recent submission of a story. */
  async latest(path: string): Promise<Submission | null> {
    const items = await this.list(path);
    return items.length ? [...items].sort((a, b) => (a.sent ?? "").localeCompare(b.sent ?? "") || a.id.localeCompare(b.id))[items.length - 1] : null;
  }

  rename(from: string, to: string): Promise<void> { return this.files.rename(from, to); }

  /** A renamed contest note keeps its link in every submission. */
  async renameVenue(from: string, to: string, name: string): Promise<void> {
    for (const f of await this.files.all()) {
      let changed = false;
      for (const s of f.items) if (s.venuePath === from) { s.venuePath = to; s.venue = name; changed = true; }
      if (changed) await this.files.save(f);
    }
  }

  clear(): void { this.files.clear(); }
}
