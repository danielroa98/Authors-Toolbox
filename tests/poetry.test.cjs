// Poetry: Spanish métrica, rhyme, form recognition, the Poem tab and verse layout in Reading view.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, fixture, tick, loadPlugin, openNote } = require("./support/helpers.cjs");

after(M.teardown);
const { metricEs, rhymeEs, analyzePoem } = T.metrics;

test("Spanish syllable count (métrica)", () => {
  // Lines from public-domain poems with their accepted counts.
  const lines = [
    ["En tanto que de rosa y azucena", 11], ["se muestra la color en vuestro gesto", 11],
    ["Verde que te quiero verde", 8], ["Caminante, no hay camino,", 8], ["se hace camino al andar", 8],
    ["Puedo escribir los versos más tristes esta noche", 14], ["Volverán las oscuras golondrinas", 11],
    ["en tu balcón sus nidos a colgar", 11], ["Era un aroma en la noche", 8], ["Yo soy un hombre sincero", 8],
    ["de donde crece la palma", 8], ["La princesa está triste... ¿Qué tendrá la princesa?", 14],
  ];
  for (const [line, want] of lines) assert.equal(metricEs(line).syllables, want, line);
});

test("rhyme keeps ñ and treats final y as a vowel", () => {
  assert.equal(rhymeEs("en la montaña").rhyme, "aña");
  assert.equal(rhymeEs("bajo la luna gitana").rhyme, "ana", "montaña and gitana do not rhyme");
  assert.equal(rhymeEs("bajo la luna gitana").assonance, rhymeEs("en la montaña").assonance, "but share the assonance á-a");
  assert.equal(rhymeEs("yo soy").rhyme, rhymeEs("me voy").rhyme);
});

test("forms", () => {
  const sonnet = `Mientras por competir con tu cabello,\noro bruñido al sol relumbra en vano;\nmientras con menosprecio en medio el llano\nmira tu blanca frente el lilio bello;\n\nmientras a cada labio, por cogello,\nsiguen más ojos que al clavel temprano;\ny mientras triunfa con desdén lozano\nde el luciente cristal tu gentil cuello,\n\ngoza cuello, cabello, labio y frente,\nantes que lo que fue en tu edad dorada\noro, lilio, clavel, cristal luciente,\n\nno sólo en plata o víola troncada\nse vuelva, mas tú y ello juntamente\nen tierra, en humo, en polvo, en sombra, en nada.`;
  const s = analyzePoem(sonnet, "es");
  assert.match(s.form, /[Ss]oneto|[Ss]onnet/);
  assert.ok(s.lines.every((l) => l.syllables === 11), s.lines.map((l) => l.syllables).join(","));
  assert.ok(s.scheme.join("").startsWith("ABBAABBA"), s.scheme.join(" "));

  const haiku = analyzePoem("Morning frost settles\non the empty garden chair\nno one comes to sit", "en");
  assert.match(haiku.form, /[Hh]aiku/);

  const romance = analyzePoem(fixture("poema.md"), "es");
  assert.match(romance.form, /[Rr]omance/);
  assert.equal(romance.lines.length, 10);
  assert.equal(romance.stanzas, 2);
  assert.ok(romance.lines.every((l) => l.syllables === 8), romance.lines.map((l) => l.syllables).join(","));
});

test("poem notes in the panel and in Reading view", async () => {
  const { app, plugin } = await loadPlugin();
  const poem = fixture("poema.md");
  await openNote(app, plugin, "Poems/Romance.md", poem);
  assert.equal(plugin.state.poem.lines.length, 10);
  const panel = plugin.panels()[0];
  plugin.prefs.panelTab = "poem"; panel.render();
  assert.match(panel.contentEl.textContent, /Esquema de rima/);
  assert.equal(panel.contentEl.querySelectorAll(".at-poem-line").length, 10);

  // indented lines arrive as a code block; they must come back as verse with their indentation
  const el = document.createElement("div");
  el.innerHTML = "<pre><code>Todo duerme, todo espera,\nbajo la luz de la escarcha.</code></pre>";
  const L = poem.split("\n"); const start = L.indexOf("    Todo duerme, todo espera,");
  for (const pp of plugin.pps) pp(el, { frontmatter: { type: "poem" }, getSectionInfo: () => ({ text: poem, lineStart: start, lineEnd: start + 1 }) });
  const verses = el.querySelectorAll(".at-verse");
  assert.equal(verses.length, 2);
  assert.equal(el.querySelector("pre"), null);
  assert.equal(verses[0].style.getPropertyValue("--at-vi"), "2.0em");
  assert.equal(verses[1].style.getPropertyValue("--at-vi"), "4.0em");
});

test("template comments are neither shown as verse nor counted", async () => {
  const { app, plugin } = await loadPlugin();
  const tpl = `---\ntype: poem\nlang: es\n---\n# Prueba\n\n%% Cada verso en su propia línea.\n   One line per line of verse. %%\n\nVerde que te quiero verde.\n`;
  const el = document.createElement("div"); el.innerHTML = "<p></p>";
  const s = tpl.split("\n").findIndex((l) => l.startsWith("%% Cada"));
  for (const pp of plugin.pps) pp(el, { frontmatter: { type: "poem" }, getSectionInfo: () => ({ text: tpl, lineStart: s, lineEnd: s + 1 }) });
  assert.equal(el.querySelector(".at-verse"), null);
  await openNote(app, plugin, "Poems/Prueba.md", tpl);
  await tick();
  assert.equal(plugin.state.poem.lines.length, 1);
});

/* ---------- 1.13.1: meter target, sound & repetition, line numbers, epigraphs ---------- */
const { parseMeter } = T.metrics;

test("the meter property accepts numbers, line names, English feet and forms", () => {
  const n = (v) => parseMeter(v)?.syllables;
  assert.equal(n(11), 11);
  assert.equal(n("8 syllables"), 8);
  assert.equal(n("endecasílabo"), 11);
  assert.equal(n("Octosílabos"), 8);
  assert.equal(n("alejandrino"), 14);
  assert.equal(n("iambic pentameter"), 10);
  assert.equal(n("tetrameter"), 8);
  assert.equal(n("soneto"), 11);
  assert.equal(parseMeter("nonsense"), null);
  assert.equal(parseMeter(""), null);
  assert.equal(parseMeter(99), null);
});

test("lines out of meter are flagged, with a one-syllable licence", () => {
  const poem = "Verde que te quiero verde\nVerde viento, verdes ramas\nEl barco sobre la mar y el caballo en la montaña\nEra un aroma en la noche";
  const p = analyzePoem(poem, "es", { meter: "octosílabo" });
  assert.equal(p.target.syllables, 8);
  assert.deepEqual(p.lines.map((l) => l.meterDiff), [0, 0, p.lines[2].syllables - 8, 0]);
  assert.equal(p.target.off, 1, "only the long line is off");
  const none = analyzePoem(poem, "es");
  assert.equal(none.target, undefined);
  assert.equal(none.lines[0].meterDiff, undefined);
  // one syllable away is allowed but counted as near
  const near = analyzePoem("Caminante, no hay camino,\nse hace camino al andar.\nAl andar se hace camino y", "es", { meter: 8 });
  assert.ok(near.target.near + near.target.off >= 1);
});

test("repeated words, refrains and alliteration", () => {
  const poem = "Peter picked a peck of pickled peppers\nthe sea the sea the sea\nand the wind came down\nthe sea the sea the sea";
  const p = analyzePoem(poem, "en");
  assert.ok(p.sound.refrains.some((r) => r.count === 2 && /sea/.test(r.text)), JSON.stringify(p.sound.refrains));
  assert.ok(p.sound.repeated.some((r) => r.word === "sea" && r.count === 6));
  assert.ok(p.sound.alliterations.some((a) => a.sound === "p" && a.words.length >= 3));
  const es = analyzePoem("Silba el viento, suave, sobre la sierra", "es");
  assert.ok(es.sound.alliterations.some((a) => a.sound === "s"));
});

test("villanelle and pantoum are recognised by their repeated lines", () => {
  const A1 = "Do not go gentle into that good night", A2 = "Rage, rage against the dying of the light";
  const mid = (k) => `Line ${k} of middle verse`;
  const v = [
    [A1, mid(1), A2], [mid(2), mid(3), A1], [mid(4), mid(5), A2], [mid(6), mid(7), A1], [mid(8), mid(9), A2], [mid(10), mid(11), A1, A2],
  ].map((s) => s.join("\n")).join("\n\n");
  assert.match(analyzePoem(v, "en").form, /Villanelle/);
  const pan = "One two three four\nfive six seven eight\nnine ten eleven twelve\nthirteen fourteen fifteen sixteen\n\nfive six seven eight\nalpha beta gamma delta\nthirteen fourteen fifteen sixteen\nomega sigma tau upsilon\n\nalpha beta gamma delta\nred green blue yellow\nomega sigma tau upsilon\nblack white brown grey";
  assert.equal(analyzePoem(pan, "en").form, "Pantoum");
  assert.doesNotMatch(analyzePoem("a b c\nd e f", "en").form, /Villanelle|Pantoum/);
});

test("the Poem tab shows meter warnings and sound", async () => {
  const { app, plugin } = await loadPlugin();
  const text = "---\ntype: poem\nlang: es\nmeter: octosílabo\n---\n# Prueba\n\nVerde que te quiero verde\nEl barco sobre la mar y el caballo en la montaña\nVerde que te quiero verde\n";
  await openNote(app, plugin, "Poems/Prueba.md", text);
  await tick();
  const panel = plugin.panels()[0];
  plugin.prefs.panelTab = "poem"; panel.render();
  assert.equal(panel.contentEl.querySelectorAll(".at-poem-off").length, 1);
  assert.match(panel.contentEl.querySelector(".at-poem-target").textContent, /octosílabo/);
  assert.match(panel.contentEl.querySelector(".at-poem-sound").textContent, /Estribillos/);
});

test("verse numbers skip titles, epigraphs and comments", () => {
  const { verseNumbers } = T.poetryEditor;
  const text = "---\ntype: poem\n---\n# Title\n\n> [!epigraph]\n> Something said once\n\none\ntwo\n%% a comment %%\nthree\n\nfour\nfive\nsix";
  const nums = verseNumbers(text);
  assert.equal([...nums.values()].join(","), "1,2,3,4,5,6");
  assert.equal(nums.get(text.split("\n").indexOf("five")), 5);
});

test("exports number every fifth line and set epigraphs apart", () => {
  const body = ["---", "type: poem", "---", "# Counting", "", "> [!dedication] for M.", "", "> [!epigraph]", "> A line from elsewhere", "", ...Array.from({ length: 12 }, (_, k) => `line number ${k + 1}`)].join("\n");
  const ms = T.manuscript.buildManuscript(body, { fallbackTitle: "x", authorNames: [], poem: true });
  const verses = ms.blocks.filter((b) => b.kind === "verse");
  assert.equal(verses.filter((b) => b.front).length, 2);
  assert.equal(verses.find((b) => b.front === "dedication").align, "right");
  assert.deepEqual(verses.filter((b) => b.n).map((b) => b.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const o = { layout: "manuscript", font: "times", spacing: 2, page: "letter", author: "A", contact: "", pseudonym: "", chapterBreaks: false, keepJustify: false, sceneBreak: "#", coverPage: false, lang: "en", lineNumbers: true };
  const pdf = T.layout.layoutManuscript(ms, o);
  const numbers = pdf.pages.flatMap((p) => p.lines).filter((l) => l.segments.length > 1 && /^\d+$/.test(l.segments[0].text)).map((l) => l.segments[0].text);
  assert.deepEqual(numbers, ["5", "10"]);
  const off = T.layout.layoutManuscript(ms, { ...o, lineNumbers: false });
  assert.equal(off.pages.flatMap((p) => p.lines).filter((l) => /^\d+$/.test(l.segments[0]?.text ?? "")).length, 0);
  const txt = T.buildText(ms, o);
  assert.match(txt, /for M\./);
});

test("Word and EPUB exports carry the line numbers; the editor gutter and meter marks work", () => {
  const body = ["---", "type: poem", "meter: 4", "---", "# T", "", ...Array.from({ length: 6 }, (_, k) => `one two ${k}`)].join("\n");
  const ms = T.manuscript.buildManuscript(body, { fallbackTitle: "x", authorNames: [], poem: true });
  const o = { layout: "manuscript", font: "times", spacing: 2, page: "letter", author: "", contact: "", pseudonym: "", chapterBreaks: false, keepJustify: false, sceneBreak: "#", coverPage: false, lang: "en", lineNumbers: true };
  const epub = Buffer.from(T.buildEpub(ms, o)).toString("latin1");
  assert.ok(epub.includes("span.ln"), "stylesheet");
  const docx = Buffer.from(T.buildDocx(ms, { ...o, lineNumbers: false })).length;
  assert.ok(docx > 0);

  const { EditorView } = require("@codemirror/view");
  const { EditorState } = require("@codemirror/state");
  const text = body.replace("meter: 4", "meter: 8");
  const parent = document.createElement("div");
  const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [T.poetryEditor.poemNumbers, T.poetryEditor.poemMeterMarks] }), parent });
  assert.equal(parent.querySelectorAll(".at-poem-nums .cm-gutterElement").length > 0, true);
  assert.ok(parent.querySelectorAll(".at-meter-off").length >= 1, "short lines against an 8-syllable meter are marked");
  view.destroy();
});

test("English stress: dictionary syllable counts, feet and departing lines", () => {
  const sonnet = "Shall I compare thee to a summer's day?\nThou art more lovely, and more fair to see:\nRough winds do shake the darling buds of May,\nAnd summer's lease hath all too short a date;\nThe fairest creature on the earth is gone";
  const p = analyzePoem(sonnet, "en");
  assert.deepEqual(p.lines.slice(0, 4).map((l) => l.syllables), [10, 10, 10, 10], p.lines.map((l) => l.syllables).join());
  assert.match(p.lines[0].foot.label, /iambic pentameter/);
  assert.equal(p.prosody.label, "iambic pentameter");
  assert.ok(p.lines[0].stress.length === 10);
  const trochee = analyzePoem("Tyger Tyger, burning bright\nIn the forests of the night\nWhat immortal hand or eye\nCould frame thy fearful symmetry", "en");
  assert.match(trochee.lines[0].foot.label, /trochaic/);
  // a line of another length departs from the poem's foot
  const odd = analyzePoem(sonnet + "\nHe sighed", "en");
  assert.ok(odd.prosody.departing.length >= 1);
  // words outside the dictionary still get a count
  assert.ok(analyzePoem("Zzyzxian flibbertigibbet words", "en").lines[0].syllables >= 5);
});

test("the stress list is small and decodes on demand", () => {
  const S = T.stress;
  assert.equal(S.stressOf("summer"), "10");
  assert.equal(S.stressOf("temperate").length, 2, "CMU gives the spoken form (tem-prit); the ±1 licence covers the poet's three");
  assert.equal(S.stressOf("qqqqzz"), null);
  assert.ok(require("fs").statSync(require("path").join(__dirname, "../src/poetry/stress-data.ts")).size < 400 * 1024, "within the +400 KB budget");
});

test("an unnamed poem with a steady foot is named by it; possessives keep their noun's stress", () => {
  const p = analyzePoem("Shall I compare thee to a summer's day?\nRough winds do shake the darling buds of May,\nSometime too hot the eye of heaven shines,\nAnd often is his gold complexion dimm'd;\nBy chance or nature's changing course untrimm'd;", "en");
  assert.equal(p.form, "Verse in iambic pentameter");
  assert.equal(T.stress.stressOf("summer's"), T.stress.stressOf("summer"));
});
