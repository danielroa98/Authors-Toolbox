import type { VerseLine } from "./metrics";

/* ======================================================================
   SOUND & REPETITION — pure functions over the lines of a poem.
   Alliteration clusters, repeated words, refrains (lines that come back), and the two
   forms that are built on refrains: villanelle and pantoum.
   ====================================================================== */

export interface SoundReport {
  /** Three or more words in one line that start with the same consonant sound. */
  alliterations: { line: number; sound: string; words: string[] }[];
  /** Words used three times or more (function words left out), most frequent first. */
  repeated: { word: string; count: number; lines: number[] }[];
  /** Lines that come back word for word (two words or more). */
  refrains: { text: string; count: number; lines: number[] }[];
}

const STOP_EN = new Set("the and but for nor yet are was were been being have has had not with from that this these those then than them they their there what when where which who whom whose will would shall should could can may might must into onto upon over under about after before again all any each every some such only own same too very just also its his her hers him she you your yours our ours out off one".split(" "));
const STOP_ES = new Set("el la los las un una unos unas y e o u ni pero sino que de del al en con por para sin sobre entre hasta desde como cuando donde quien cual cuyo este esta estos estas ese esa esos esas aquel aquella mi tu su sus mis tus nos les lo se me te le ya muy mas menos tan tanto era fue son ser han has hay habia hemos esta estan estaba".split(" "));

const strip = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const wordsOf = (t: string): string[] => t.match(/[\p{L}]+(?:['’][\p{L}]+)*/gu) ?? [];

/** Initial consonant sound of a word, or "" for a vowel start. Close enough for spotting alliteration. */
export function initialSound(word: string, lang: "es" | "en"): string {
  let w = strip(word).replace(/[^a-zñ]/g, "");
  if (lang === "es") w = w.replace(/^h/, "");   // silent h
  if (!w) return "";
  const two = w.slice(0, 2);
  if (two === "sh" || two === "ch" || two === "th" || two === "ll") return two;
  if (two === "ph") return "f";
  if (two === "qu") return "k";
  if (lang === "en" && (two === "kn" || two === "gn")) return "n";
  if (lang === "en" && two === "wr") return "r";
  const c = w[0];
  if ("aeiou".includes(c)) return "";
  if (c === "c") return "ei".includes(w[1] ?? "") || (lang === "en" && w[1] === "y") ? "s" : "k";
  if (c === "k" || c === "q") return "k";
  if (c === "z") return lang === "es" ? "s" : "z";
  if (c === "v" && lang === "es") return "b";
  if (c === "g" && "ei".includes(w[1] ?? "") && lang === "es") return "j";
  if (c === "y" || c === "w") return "";   // glides: leave them out
  return c;
}

/** A line of verse with the same initial consonant sound in three or more of its content words. */
function alliterations(lines: VerseLine[], lang: "es" | "en"): SoundReport["alliterations"] {
  const stop = lang === "es" ? STOP_ES : STOP_EN;
  const out: SoundReport["alliterations"] = [];
  for (const l of lines) {
    const groups = new Map<string, string[]>();
    for (const w of wordsOf(l.text)) {
      if (w.length < 2 || stop.has(strip(w))) continue;
      const snd = initialSound(w, lang);
      if (!snd) continue;
      (groups.get(snd) ?? groups.set(snd, []).get(snd) ?? []).push(w);
    }
    for (const [sound, ws] of groups) if (ws.length >= 3) out.push({ line: l.line, sound, words: ws });
  }
  return out;
}

function repeatedWords(lines: VerseLine[], lang: "es" | "en"): SoundReport["repeated"] {
  const stop = lang === "es" ? STOP_ES : STOP_EN;
  const seen = new Map<string, { word: string; count: number; lines: Set<number> }>();
  for (const l of lines) {
    for (const w of wordsOf(l.text)) {
      const k = strip(w);
      if (k.length < 3 || stop.has(k)) continue;
      const e = seen.get(k) ?? { word: w.toLowerCase(), count: 0, lines: new Set<number>() };
      e.count++; e.lines.add(l.line);
      seen.set(k, e);
    }
  }
  return [...seen.values()].filter((e) => e.count >= 3)
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 12).map((e) => ({ word: e.word, count: e.count, lines: [...e.lines] }));
}

/** A line reduced to what has to match for it to be "the same line". */
const norm = (t: string) => wordsOf(t).map(strip).join(" ");

function refrains(lines: VerseLine[]): SoundReport["refrains"] {
  const by = new Map<string, { text: string; lines: number[] }>();
  for (const l of lines) {
    const k = norm(l.text);
    if (k.split(" ").length < 2) continue;
    const e = by.get(k) ?? { text: l.text, lines: [] };
    e.lines.push(l.line);
    by.set(k, e);
  }
  return [...by.values()].filter((e) => e.lines.length >= 2).map((e) => ({ text: e.text, count: e.lines.length, lines: e.lines }));
}

export function soundReport(lines: VerseLine[], lang: "es" | "en"): SoundReport {
  return { alliterations: alliterations(lines, lang), repeated: repeatedWords(lines, lang), refrains: refrains(lines) };
}

/* ---------- forms built on repetition ---------- */

const sizesOf = (lines: VerseLine[], stanzas: number): number[] => {
  const sizes: number[] = [];
  for (let s = 0; s < stanzas; s++) sizes.push(lines.filter((l) => l.stanza === s).length);
  return sizes;
};

/** Villanelle (19 lines, two refrains that alternate) or pantoum (quatrains whose lines 2 and 4 return as 1 and 3); "" if neither. */
export function refrainForm(lines: VerseLine[], stanzas: number): string {
  const n = lines.length;
  const key = lines.map((l) => norm(l.text));
  const sizes = sizesOf(lines, stanzas);
  if (n === 19 && sizes.join() === "3,3,3,3,3,4") {
    // 1-based: refrain A1 on lines 1, 6, 12, 18 and A2 on lines 3, 9, 15, 19
    const same = (idx: number[]) => idx.filter((i) => key[i - 1] === key[idx[0] - 1]).length;
    const a1 = same([1, 6, 12, 18]), a2 = same([3, 9, 15, 19]);
    if (a1 >= 3 && a2 >= 3 && key[0] !== key[2]) return a1 === 4 && a2 === 4 ? "Villanelle (refrains A1, A2)" : "Villanelle (refrains vary a little)";
  }
  if (stanzas >= 3 && sizes.every((x) => x === 4)) {
    let total = 0, hits = 0;
    for (let s = 0; s + 1 < stanzas; s++) {
      for (const [from, to] of [[1, 0], [3, 2]]) {
        total++;
        if (key[s * 4 + from] && key[s * 4 + from] === key[(s + 1) * 4 + to]) hits++;
      }
    }
    if (total >= 4 && hits / total >= 0.75) return "Pantoum";
  }
  return "";
}
