import { bodyStart, detectLang } from "../text/analysis";
import { analyzeScript } from "../screenplay/fountain";
import type { WorkKind } from "../habits/status";

/* ======================================================================
   IDEAS FOR WHAT COMES NEXT — a sequel, a prequel, a spin-off, a "what if", a loose thread to pull.
   Each work gets one plain note (`type: ideas`, `idea-for: [[Work]]`). The prompts are worked out on
   this device from the text itself: nothing is sent anywhere and no model writes anything.
   Pure functions: nothing here touches Obsidian.
   ====================================================================== */

export const IDEA_KINDS = ["sequel", "prequel", "spin-off", "what-if", "loose-thread", "character"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

export const IDEA_LABEL: Record<IdeaKind, string> = {
  sequel: "Sequel", prequel: "Prequel", "spin-off": "Spin-off", "what-if": "What if…", "loose-thread": "Loose thread", character: "Character to follow",
};
/** Headings of the sections in an ideas note. */
export const IDEA_HEADING: Record<IdeaKind, string> = {
  sequel: "Sequel ideas", prequel: "Prequel ideas", "spin-off": "Spin-off ideas", "what-if": "What if…", "loose-thread": "Loose threads", character: "Characters to follow",
};

/* ---------- the note ---------- */

const unsafe = /[\\/:*?"<>|#^[\]]/g;

/** Where the ideas for a work live: `<folder>/<Work> ideas.md`. */
export function ideasPath(folder: string, title: string): string {
  const name = title.replace(unsafe, " ").replace(/\s+/g, " ").trim() || "Untitled";
  const dir = folder.trim().replace(/^\/+|\/+$/g, "");
  return `${dir ? dir + "/" : ""}${name} ideas.md`;
}

export function newIdeasNote(work: string): string {
  return `---\ntype: ideas\nidea-for: "[[${work}]]"\n---\n# Ideas for ${work}\n`;
}

/** The note text with an idea added under the heading of its kind (the heading is created when missing). */
export function addIdea(text: string, kind: IdeaKind, idea: string): string {
  const item = `- ${idea.replace(/\s*\n\s*/g, " ").trim()}`;
  if (item === "- ") return text;
  const heading = `## ${IDEA_HEADING[kind]}`;
  const lines = text.replace(/\s+$/, "").split("\n");
  const at = lines.findIndex((l) => l.trim().toLowerCase() === heading.toLowerCase());
  if (at < 0) return `${lines.join("\n")}\n\n${heading}\n\n${item}\n`;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) if (/^#{1,2}\s/.test(lines[i])) { end = i; break; }
  let last = end - 1;
  while (last > at && !lines[last].trim()) last--;
  const hasItems = last > at;
  lines.splice(last + 1, 0, ...(hasItems ? [] : [""]), item);
  return `${lines.join("\n")}\n`;
}

/** How many ideas a note holds: the bullets and numbered items below the front matter. */
export function ideaCount(text: string): number {
  const lines = text.split("\n");
  let n = 0, fence = false;
  for (let i = bodyStart(lines); i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { fence = !fence; continue; }
    if (!fence && /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(lines[i])) n++;
  }
  return n;
}

/** The work an ideas note is for, from its `idea-for` property: "[[Work]]" or "Work". */
export function ideaTarget(fm: Record<string, unknown> | null | undefined): string {
  const v = fm?.["idea-for"] ?? fm?.["idea_for"];
  const s = Array.isArray(v) ? String(v[0] ?? "") : typeof v === "string" ? v : "";
  return s.replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0].trim();
}

/** The work a continuation comes from, from its `sequel_of` property. */
export function sequelOf(fm: Record<string, unknown> | null | undefined): string {
  const v = fm?.["sequel_of"] ?? fm?.["sequel-of"] ?? fm?.["secuela_de"];
  const s = Array.isArray(v) ? String(v[0] ?? "") : typeof v === "string" ? v : "";
  return s.replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0].trim();
}

/* ---------- prompts from the work itself ---------- */

export interface IdeaPrompt { kind: IdeaKind; text: string }

const CRAFT: Record<"en" | "es", Record<IdeaKind, string[]>> = {
  en: {
    sequel: ["What does the main character want now that this has ended?", "Which question does the ending leave open?", "Who is changed by what happened, and how do they show it a year later?"],
    prequel: ["What happened before the first line that the reader never saw?", "What did the main character lose, or choose, long before this began?"],
    "spin-off": ["Which minor character deserves a story of their own?", "Which place in the story has a history that was never told?"],
    "what-if": ["What if the central choice had gone the other way?", "What if the story were told by the person who was left out?"],
    "loose-thread": ["Which promise made early on is never kept?", "What does someone know that the others never find out?"],
    character: ["Who was left out of the story, and why?", "Who is waiting at the end for a story to begin?"],
  },
  es: {
    sequel: ["¿Qué quiere el personaje principal ahora que esto terminó?", "¿Qué pregunta deja abierta el final?", "¿Quién cambió con lo que pasó, y cómo se nota un año después?"],
    prequel: ["¿Qué pasó antes de la primera línea que el lector nunca vio?", "¿Qué perdió o eligió el personaje principal mucho antes de que esto empezara?"],
    "spin-off": ["¿Qué personaje secundario merece una historia propia?", "¿Qué lugar de la historia tiene un pasado que nunca se contó?"],
    "what-if": ["¿Y si la decisión central hubiera sido la contraria?", "¿Y si la historia la contara quien quedó fuera?"],
    "loose-thread": ["¿Qué promesa hecha al principio nunca se cumple?", "¿Qué sabe alguien que los demás nunca descubren?"],
    character: ["¿Quién quedó fuera de la historia, y por qué?", "¿Quién espera al final a que empiece su historia?"],
  },
};

const NOT_NAMES = new Set(("I The A An And But Or So If When While Then It He She They We You His Her Their Our My Your This That These Those There Here What Who Why How " +
  "Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December " +
  "El La Los Las Un Una Y Pero O Si Cuando Mientras Entonces Ella Ellos Nosotros Tú Usted Su Sus Mi Mis Este Esta Eso Esa Aquí Allí Qué Quién Por Cómo " +
  "Lunes Martes Miércoles Jueves Viernes Sábado Domingo Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre").split(" "));

/** The body of a note as plain paragraphs (front matter, headings, comments and code left out). */
function bodyOf(text: string): string[] {
  const lines = text.split("\n");
  const out: string[] = [];
  let fence = false;
  for (let i = bodyStart(lines); i < lines.length; i++) {
    const L = lines[i];
    if (/^\s*(```|~~~)/.test(L)) { fence = !fence; continue; }
    if (fence || /^\s{0,3}#{1,6}\s/.test(L) || /^\s*%%.*%%\s*$/.test(L)) continue;
    const t = L.replace(/^\s*>\s?/, "").replace(/!\[\[[^\]]*\]\]/g, "").replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").replace(/(\*\*|__|\*|_|==|~~)/g, "").trim();
    out.push(t);
  }
  // join lines into paragraphs
  const paras: string[] = [];
  let cur: string[] = [];
  for (const t of out) { if (!t) { if (cur.length) paras.push(cur.join(" ")); cur = []; } else cur.push(t); }
  if (cur.length) paras.push(cur.join(" "));
  return paras;
}

/** Capitalised words that are not at the start of a sentence, with where they appear (0 = start, 1 = end). */
export function namesIn(paras: string[]): Map<string, { count: number; at: number[] }> {
  const out = new Map<string, { count: number; at: number[] }>();
  const total = paras.reduce((a, p) => a + p.length, 0) || 1;
  let seen = 0;
  for (const p of paras) {
    const re = /(^|[.!?¿¡…]["”’)]*\s+|[,;:]\s+|\s)([\p{Lu}][\p{L}'’]+(?:\s[\p{Lu}][\p{L}'’]+)?)/gu;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) {
      const startOfSentence = m[1] === "" || /[.!?¿¡…]/.test(m[1]);
      if (startOfSentence) continue;
      const name = m[2];
      if (name.split(" ").every((w) => NOT_NAMES.has(w))) continue;
      const first = name.split(" ")[0];
      const n = NOT_NAMES.has(first) ? name.slice(first.length + 1) : name;
      if (!n || n.length < 3) continue;
      const e = out.get(n) ?? { count: 0, at: [] };
      e.count++; e.at.push((seen + m.index) / total);
      out.set(n, e);
    }
    seen += p.length;
  }
  return out;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/**
 * Prompts for what could come next, from the work's own text: how it ends, questions left open in the last
 * part, names mentioned once or twice, and names that disappear before the end — plus a few craft questions.
 */
export function promptsFor(text: string, kind: WorkKind, lang?: "en" | "es"): IdeaPrompt[] {
  const l: "en" | "es" = lang ?? (detectLang(text.slice(0, 3000)) === "es" ? "es" : "en");
  const es = l === "es";
  const out: IdeaPrompt[] = [];
  const paras = bodyOf(text);

  if (kind === "screenplays") {
    const a = analyzeScript(text, l);
    const last = a.scenes[a.scenes.length - 1];
    if (last) out.push({ kind: "sequel", text: es ? `La última escena es ${last.heading}. ¿Quién entra por esa puerta en la siguiente película?` : `The last scene is ${last.heading} Who walks through that door in the next film?` });
    const minor = a.characters.filter((c) => c.speeches <= 3).slice(0, 3);
    for (const c of minor) out.push({ kind: "spin-off", text: es ? `${c.name} habla solo ${c.speeches} ${c.speeches === 1 ? "vez" : "veces"}. ¿Cuál es su historia?` : `${c.name} speaks only ${c.speeches} ${c.speeches === 1 ? "time" : "times"}. What is their story?` });
    const places = a.locations.filter((x) => x.scenes === 1).slice(0, 2);
    for (const p of places) out.push({ kind: "prequel", text: es ? `${p.name} aparece en una sola escena. ¿Qué pasó allí antes?` : `${p.name} appears in a single scene. What happened there before?` });
  } else if (paras.length) {
    const end = paras[paras.length - 1];
    if (kind === "poems") {
      out.push({ kind: "what-if", text: es ? "Responde a este poema con otro: la misma escena vista por la otra persona." : "Answer this poem with a second one: the same moment seen by the other person." });
    } else {
      out.push({ kind: "sequel", text: es ? `Termina así: “${clip(end, 140)}” ¿Qué pasa a la mañana siguiente?` : `It ends: “${clip(end, 140)}” What happens the morning after?` });
    }
    // questions left open near the end
    const tail = paras.slice(Math.max(0, paras.length - Math.max(2, Math.ceil(paras.length / 4)))).join(" ");
    const qs = (tail.match(/[^.!?¿]*\?/g) ?? []).map((q) => q.trim()).filter((q) => q.split(/\s+/).length >= 3).slice(-3);
    for (const q of qs) out.push({ kind: "loose-thread", text: es ? `Queda abierta: “¿${clip(q.replace(/^¿/, ""), 120)}” ¿Quién la responde?` : `Left open: “${clip(q, 120)}” Who answers it?` });
    // names
    if (kind !== "poems") {
      const names = [...namesIn(paras).entries()];
      for (const [n, e] of names.filter(([, e]) => e.count <= 2).sort((a, b) => b[1].count - a[1].count).slice(0, 3)) {
        out.push({ kind: "loose-thread", text: es ? `${n} aparece solo ${e.count === 1 ? "una vez" : "dos veces"}. ¿Hay una historia ahí?` : `${n} appears only ${e.count === 1 ? "once" : "twice"}. Is there a story there?` });
      }
      for (const [n] of names.filter(([, e]) => e.count >= 3 && Math.max(...e.at) < 0.7).sort((a, b) => b[1].count - a[1].count).slice(0, 2)) {
        out.push({ kind: "character", text: es ? `${n} desaparece antes del final. ¿Adónde fue?` : `${n} disappears before the end. Where did they go?` });
      }
    }
  }
  // craft questions, a couple of each kind
  for (const k of IDEA_KINDS) for (const q of CRAFT[l][k].slice(0, k === "sequel" ? 2 : 1)) out.push({ kind: k, text: q });
  return out;
}
