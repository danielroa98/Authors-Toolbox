/* ======================================================================
   STATUS OF A WORK — where a poem, story or screenplay stands, from its `status` property.
   status: idea | draft | editing | finished | published   (Spanish names work too)
   Pure functions: nothing here touches Obsidian.
   ====================================================================== */

export const WORK_STATUSES = ["idea", "draft", "editing", "finished", "published"] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];

export const WORK_STATUS_NAME: Record<WorkStatus, string> = { idea: "Idea", draft: "Draft", editing: "Editing", finished: "Finished", published: "Published" };
export const WORK_STATUS_HINT: Record<WorkStatus, string> = {
  idea: "Only a seed so far: notes, a title, a first line.",
  draft: "Being written for the first time.",
  editing: "Written through to the end and being revised.",
  finished: "Done: ready to send or to keep.",
  published: "Out in the world: accepted, printed or posted.",
};

const STATUS_KEYS = ["status", "estado", "estatus"];

const fold = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

const ALIASES: Record<string, WorkStatus> = {
  idea: "idea", ideas: "idea", seed: "idea", semilla: "idea",
  draft: "draft", drafting: "draft", "first draft": "draft", wip: "draft", borrador: "draft", "primer borrador": "draft", escribiendo: "draft",
  editing: "editing", edit: "editing", revising: "editing", revision: "editing", "in revision": "editing", rewriting: "editing",
  edicion: "editing", editando: "editing", revisando: "editing", "en revision": "editing", "en edicion": "editing",
  finished: "finished", done: "finished", complete: "finished", completed: "finished", final: "finished",
  terminado: "finished", terminada: "finished", finalizado: "finished", finalizada: "finished", listo: "finished", lista: "finished",
  published: "published", publicado: "published", publicada: "published", printed: "published", impreso: "published",
};

/** The status written in a name or alias ("Borrador" → draft), or null when it is not one of ours. */
export function parseStatus(value: unknown): WorkStatus | null {
  if (typeof value !== "string") return null;
  return ALIASES[fold(value)] ?? null;
}

/** The status of a work from its note properties. */
export function statusOf(fm: Record<string, unknown> | undefined | null): WorkStatus | null {
  if (!fm) return null;
  for (const k of STATUS_KEYS) {
    const v = Array.isArray(fm[k]) ? (fm[k] as unknown[])[0] : fm[k];
    const s = parseStatus(v);
    if (s) return s;
  }
  return null;
}

/* ---------- kinds of work ---------- */

export type WorkKind = "poems" | "stories" | "screenplays" | "other";
export const KIND_NAME: Record<WorkKind, string> = { poems: "Poems", stories: "Stories", screenplays: "Screenplays", other: "Other writing" };
export const KINDS: WorkKind[] = ["poems", "stories", "screenplays", "other"];

/** Poems, stories (stories, novellas, novels and chapters) or screenplays, from a form name such as "Poem". */
export function kindOf(form: string): WorkKind {
  if (form === "Poem") return "poems";
  if (form === "Screenplay") return "screenplays";
  if (["Story", "Novel", "Novella", "Chapter"].includes(form)) return "stories";
  return "other";
}

/* ---------- counts and suggestions ---------- */

/** Works per status; works without one are counted under `none`. */
export function countStatuses(works: { status: WorkStatus | null }[]): Record<WorkStatus | "none", number> {
  const out: Record<WorkStatus | "none", number> = { idea: 0, draft: 0, editing: 0, finished: 0, published: 0, none: 0 };
  for (const w of works) out[w.status ?? "none"]++;
  return out;
}

/**
 * A status worth suggesting for a work that has none, from its submissions: accepted → published;
 * sent anywhere (or answered) → finished. Planned submissions say nothing. Never applied without a tap.
 */
export function suggestStatus(subs: { status: string }[]): WorkStatus | null {
  if (subs.some((s) => s.status === "accepted")) return "published";
  if (subs.some((s) => s.status !== "planned")) return "finished";
  return null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 drafts, 1 editing and 3 finished. 4 works have no status yet." */
export function statusSentence(c: Record<WorkStatus | "none", number>): string {
  const parts: string[] = [];
  if (c.idea) parts.push(plural(c.idea, "idea", "ideas"));
  if (c.draft) parts.push(plural(c.draft, "draft", "drafts"));
  if (c.editing) parts.push(`${c.editing} editing`);
  if (c.finished) parts.push(`${c.finished} finished`);
  if (c.published) parts.push(`${c.published} published`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
  const rest = c.none ? `${plural(c.none, "work has", "works have")} no status yet.` : "";
  if (!list) return c.none ? `${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : "";
  return `Your works: ${list}.${rest ? ` ${rest.charAt(0).toUpperCase()}${rest.slice(1)}` : ""}`;
}
