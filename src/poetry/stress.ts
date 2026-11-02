import { syllablesEn } from "../text/analysis";
import { STRESS_DATA } from "./stress-data";

/* ======================================================================
   ENGLISH STRESS — which syllables of a line are stressed, and which foot it scans as.
   Stress patterns come from the CMU Pronouncing Dictionary (Carnegie Mellon University),
   limited to the ~25,000 most frequent words and decoded the first time an English poem
   is analysed. Other words fall back to the syllable estimate, with stress left open.
   One-syllable words and secondary stresses count as flexible: verse bends them either way.
   ====================================================================== */

let table: Map<string, string> | null = null;

/** Decode the packed list: entries of [shared prefix length][rest of word][stress letters A/B/C]. */
function dictionary(): Map<string, string> {
  if (table) return table;
  table = new Map();
  let prev = "";
  const re = /(\d)([a-z']*)([ABC]+)/g;
  for (let m = re.exec(STRESS_DATA); m; m = re.exec(STRESS_DATA)) {
    const word = prev.slice(0, Number(m[1])) + m[2];
    table.set(word, m[3].replace(/A/g, "0").replace(/B/g, "1").replace(/C/g, "2"));
    prev = word;
  }
  return table;
}

/** Stress digits per syllable (1 primary, 2 secondary, 0 none), or null if the word is not in the list. */
export function stressOf(word: string): string | null {
  const w = word.toLowerCase().replace(/’/g, "'");
  const d = dictionary();
  // a possessive keeps the stress of its noun ("summer's" sounds like "summer" plus a z)
  return d.get(w) ?? (w.endsWith("'s") && w.length > 3 ? d.get(w.slice(0, -2)) ?? null : null);
}

export interface LineStress {
  syllables: number;
  /** One character per syllable: `/` stressed, `u` unstressed, `x` flexible. */
  pattern: string;
  /** Words found in the dictionary / words in the line. */
  known: number;
  words: number;
}

export function lineStress(text: string): LineStress {
  const ws = text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g) ?? [];
  let pattern = "", known = 0;
  for (const w of ws) {
    const s = stressOf(w);
    if (s) {
      known++;
      if (s.length === 1) pattern += "x";
      else for (const d of s) pattern += d === "1" ? "/" : d === "0" ? "u" : "x";
    } else pattern += "x".repeat(syllablesEn(w));
  }
  return { syllables: pattern.length, pattern, known, words: ws.length };
}

/* ---------- feet ---------- */

const FOOT = {
  iambic: { unit: "u/", size: 2, round: Math.floor },
  trochaic: { unit: "/u", size: 2, round: Math.ceil },
  anapestic: { unit: "uu/", size: 3, round: Math.floor },
  dactylic: { unit: "/uu", size: 3, round: Math.ceil },
} as const;
export type FootName = keyof typeof FOOT;
const LENGTH = ["", "monometer", "dimeter", "trimeter", "tetrameter", "pentameter", "hexameter", "heptameter", "octameter"];

export interface Scan { foot: FootName; label: string; mismatches: number; feet: number }

/** Best-fitting foot for a stress pattern: the one with the fewest stresses against the grain. */
export function scan(pattern: string): Scan | null {
  if (pattern.length < 4) return null;
  let best: Scan | null = null;
  for (const foot of Object.keys(FOOT) as FootName[]) {
    const f = FOOT[foot];
    let miss = 0;
    for (let i = 0; i < pattern.length; i++) {
      const want = f.unit[i % f.size], got = pattern[i];
      if (got !== "x" && got !== want) miss++;
    }
    const feet = f.round(pattern.length / f.size);
    if (!best || miss < best.mismatches) best = { foot, mismatches: miss, feet, label: `${foot} ${LENGTH[feet] ?? feet + " feet"}` };
  }
  return best;
}
