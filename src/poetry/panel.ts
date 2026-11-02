import type { PoemAnalysis, VerseLine } from "./metrics";

/* ---------- Poem tab of the writing panel ---------- */

export interface PoemPanelHost {
  jumpToLine(line: number): void;
}

export function renderPoem(el: HTMLElement, p: PoemAnalysis, host: PoemPanelHost): void {
  const es = p.lang === "es";
  const hero = el.createDiv({ cls: "at-hero" });
  hero.createDiv({ cls: "at-hero-num at-poem-form", text: p.form });
  hero.createDiv({ cls: "at-hero-sub", text: es ? "forma estimada" : "estimated form" });
  if (!p.lines.length) {
    el.createDiv({ cls: "at-empty", text: es ? "Escribe algunos versos: cada línea es un verso y una línea en blanco separa las estrofas." : "Write a few lines: each line is a line of verse, and a blank line separates stanzas." });
    return;
  }
  const grid = el.createDiv({ cls: "at-grid" });
  const tile = (label: string, value: string, hint?: string) => {
    const d = grid.createDiv({ cls: "at-tile" });
    d.createDiv({ cls: "at-tile-v", text: value });
    d.createDiv({ cls: "at-tile-l", text: label });
    if (hint) d.setAttr("title", hint);
  };
  tile(es ? "Versos" : "Lines", String(p.lines.length));
  tile(es ? "Estrofas" : "Stanzas", String(p.stanzas));
  tile(es ? "Palabras" : "Words", String(p.words));
  if (p.meter) tile(es ? "Metro más común" : "Most common length", `${p.meter.syllables}`, `${p.meter.name}: ${p.meter.count} / ${p.lines.length}`);

  if (p.prosody) {
    const pr = p.prosody, n = pr.departing.length;
    const box = el.createDiv({ cls: "at-section at-poem-prosody" });
    box.createDiv({ cls: "at-label", text: `Scansion: ${pr.label}` });
    box.createDiv({ cls: "at-poem-verdict" + (n ? " at-warn" : " at-ok"), text: n ? `${n} ${n === 1 ? "line departs" : "lines depart"} from it.` : "Every line follows it." });
    box.createDiv({ cls: "at-hint", text: "Stress comes from a pronunciation dictionary of common words; one-syllable words and unknown words fit either way. Poets read some words differently, so treat it as a guide." });
  }
  if (p.target) renderTarget(el, p, es);
  else el.createDiv({ cls: "at-hint at-poem-tip", text: es
    ? "Añade la propiedad meter (por ejemplo 11, endecasílabo o iambic pentameter) para marcar los versos que se salen de la medida."
    : "Add a meter property (for example 11, or iambic pentameter) to flag lines that stray from it." });

  const sch = el.createDiv({ cls: "at-section" });
  sch.createDiv({ cls: "at-label", text: es ? "Esquema de rima" : "Rhyme scheme" });
  sch.createDiv({ cls: "at-poem-scheme", text: p.scheme.join("  ") });
  sch.createDiv({ cls: "at-hint", text: es
    ? "Mayúsculas: arte mayor (9 sílabas o más); minúsculas: arte menor. ′ = rima asonante. - = verso suelto."
    : "Letters group lines that rhyme; - = an unrhymed line." });

  const sec = el.createDiv({ cls: "at-section" });
  sec.createDiv({ cls: "at-label", text: es ? "Versos" : "Lines" });
  sec.createDiv({ cls: "at-hint", text: es
    ? "Sílabas métricas (con sinalefas y ley del acento final). Son estimaciones: toca un verso para ir a él."
    : "Approximate syllables per line. Tap a line to go to it." });
  const list = sec.createDiv({ cls: "at-poem-lines" });
  let stanza = -1;
  for (const l of p.lines) {
    if (l.stanza !== stanza && stanza >= 0) list.createDiv({ cls: "at-poem-gap" });
    stanza = l.stanza;
    const d = l.meterDiff;
    const row = list.createDiv({ cls: "at-poem-line" + (d !== undefined && Math.abs(d) > 1 ? " at-poem-off" : d ? " at-poem-near" : "") });
    row.createSpan({ cls: "at-poem-syl", text: String(l.syllables) + (d ? (d > 0 ? ` (+${d})` : ` (−${-d})`) : "") });
    row.createSpan({ cls: "at-poem-text", text: l.text });
    row.createSpan({ cls: "at-poem-letter", text: l.letter });
    if (p.prosody?.departing.includes(l.line)) row.addClass("at-poem-depart");
    if (l.stress) {
      const sp = row.createSpan({ cls: "at-poem-stress", text: l.stress.replace(/u/g, "˘").replace(/x/g, "·") });
      sp.setAttr("aria-label", l.foot?.label ?? "");
    }
    row.setAttr("title", lineTip(l, es));
    row.onclick = () => host.jumpToLine(l.line);
  }
  renderSound(el, p, host, es);
}

/** Summary of the `meter` target: how many lines stray from it. */
function renderTarget(el: HTMLElement, p: PoemAnalysis, es: boolean): void {
  const t = p.target;
  if (!t) return;
  const box = el.createDiv({ cls: "at-section at-poem-target" });
  box.createDiv({ cls: "at-label", text: es ? `Medida: ${t.label} (${t.syllables} sílabas)` : `Meter: ${t.label} (${t.syllables} syllables)` });
  const ok = t.off === 0;
  box.createDiv({ cls: "at-poem-verdict" + (ok ? " at-ok" : " at-warn"), text: ok
    ? (es ? "Todos los versos están dentro de la medida." : "Every line is within the meter.")
    : (es ? `${t.off} ${t.off === 1 ? "verso se aparta" : "versos se apartan"} más de una sílaba.` : `${t.off} ${t.off === 1 ? "line is" : "lines are"} more than one syllable away.`) });
  if (t.near) box.createDiv({ cls: "at-hint", text: es ? `${t.near} a una sílaba (licencia permitida).` : `${t.near} within one syllable (allowed licence).` });
}

/** Alliteration, repeated words and refrains. */
function renderSound(el: HTMLElement, p: PoemAnalysis, host: PoemPanelHost, es: boolean): void {
  const s = p.sound;
  if (!s.refrains.length && !s.repeated.length && !s.alliterations.length) return;
  const sec = el.createDiv({ cls: "at-section at-poem-sound" });
  sec.createDiv({ cls: "at-label", text: es ? "Sonido y repetición" : "Sound & repetition" });
  if (s.refrains.length) {
    sec.createDiv({ cls: "at-hint", text: es ? "Estribillos (versos que vuelven)" : "Refrains (lines that return)" });
    for (const r of s.refrains) {
      const row = sec.createDiv({ cls: "at-poem-rep" });
      row.createSpan({ cls: "at-poem-syl", text: `×${r.count}` });
      row.createSpan({ cls: "at-poem-text", text: r.text });
      row.onclick = () => host.jumpToLine(r.lines[0]);
    }
  }
  if (s.repeated.length) {
    sec.createDiv({ cls: "at-hint", text: es ? "Palabras repetidas" : "Repeated words" });
    const chips = sec.createDiv({ cls: "at-poem-chips" });
    for (const r of s.repeated) {
      const c = chips.createSpan({ cls: "at-poem-chip", text: `${r.word} ×${r.count}` });
      c.onclick = () => host.jumpToLine(r.lines[0]);
    }
  }
  if (s.alliterations.length) {
    sec.createDiv({ cls: "at-hint", text: es ? "Aliteraciones" : "Alliteration" });
    for (const a of s.alliterations.slice(0, 12)) {
      const row = sec.createDiv({ cls: "at-poem-rep" });
      row.createSpan({ cls: "at-poem-syl", text: a.sound });
      row.createSpan({ cls: "at-poem-text", text: a.words.join(" · ") });
      row.onclick = () => host.jumpToLine(a.line);
    }
  }
}

function lineTip(l: VerseLine, es: boolean): string {
  if (!l.detail) return `${l.syllables} syllables${l.foot ? ` · ${l.foot.label}${l.foot.mismatches ? ` (${l.foot.mismatches} against the grain)` : ""}` : ""} · rhyme “${l.rhyme}”`;
  const d = l.detail;
  const adj = d.adjust > 0 ? " +1 (aguda)" : d.adjust < 0 ? " −1 (esdrújula)" : " (llana)";
  return es
    ? `${d.raw} sílabas${d.sinalefas ? ` − ${d.sinalefas} sinalefa${d.sinalefas > 1 ? "s" : ""}` : ""}${adj} = ${l.syllables} · rima “-${l.rhyme}”, asonante ${l.assonance}`
    : `${l.syllables} syllables · rhyme “${l.rhyme}”`;
}
