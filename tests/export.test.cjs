// Manuscript export: the shared model, page layout, and every writer (PDF, Word, EPUB, plain text).
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, fixture, loadPlugin } = require("./support/helpers.cjs");

after(M.teardown);

const { buildManuscript, compileProject } = T.manuscript;
const AUTHOR = "Autora de Prueba";
const base = {
  layout: "manuscript", font: "times", spacing: 2, page: "letter", author: AUTHOR, contact: "correo@example.com",
  pseudonym: "La Navegante", chapterBreaks: false, keepJustify: false, sceneBreak: "#", coverPage: false, lang: "es",
};
const story = () => buildManuscript(fixture("cuento-es.md"), { fallbackTitle: "x", authorNames: [AUTHOR] });
const latin1 = (bytes) => Buffer.from(bytes).toString("latin1");
/** Names of the files in a (stored) zip, in order. */
const zipNames = (bytes) => {
  const b = Buffer.from(bytes); const names = [];
  for (let i = 0; i + 30 < b.length; i++) {
    if (b.readUInt32LE(i) !== 0x04034b50) continue;
    const n = b.readUInt16LE(i + 26), extra = b.readUInt16LE(i + 28), size = b.readUInt32LE(i + 18);
    names.push({ name: b.toString("utf8", i + 30, i + 30 + n), method: b.readUInt16LE(i + 8) });
    i += 29 + n + extra + size;
  }
  return names;
};

test("the manuscript model", () => {
  const ms = story();
  assert.equal(ms.title, "El cuaderno del faro");
  const kinds = ms.blocks.map((b) => b.kind);
  assert.equal(kinds.filter((k) => k === "heading").length, 5, "one heading per month (the first is a section, not a subtitle)");
  assert.equal(ms.subtitle, null);
  assert.equal(kinds.filter((k) => k === "break").length, 1, "the # scene break");
  assert.ok(ms.words > 500 && ms.words < 700, String(ms.words));
  const text = JSON.stringify(ms);
  assert.doesNotMatch(text, /%%|type: story/, "markers and front matter are dropped");
  assert.ok(ms.blocks.some((b) => b.kind === "heading" && b.align === "center"), "%%center%% headings are centred");
});

test("a heading under the title is a subtitle, or a byline when it is the author's name", () => {
  const sub = buildManuscript("# Título\n\n## Una historia de verano\n\nTexto.", { fallbackTitle: "x", authorNames: [AUTHOR] });
  assert.equal(sub.subtitle[0].text, "Una historia de verano");
  const by = buildManuscript(`# Título\n## ${AUTHOR}\n\nTexto.`, { fallbackTitle: "x", authorNames: [AUTHOR] });
  assert.equal(by.subtitle, null);
  assert.ok(!JSON.stringify(by.blocks).includes(AUTHOR));
});

test("PDF: valid structure, page numbers in the header, a byline", () => {
  const ms = story();
  const pages = T.layout.layoutManuscript(ms, base);
  const pdf = latin1(T.buildPdf(pages, base, ms.title));
  assert.ok(pdf.startsWith("%PDF-1."));
  assert.ok(pdf.trimEnd().endsWith("%%EOF"));
  assert.match(pdf, new RegExp(`/Count ${pages.pages.length} `));
  const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  assert.equal(pdf.slice(xref, xref + 4), "xref", "startxref points at the table");
  assert.ok(pages.pages.length >= 3, `${pages.pages.length} pages double-spaced`);
  assert.equal(T.layout.pageMarks(base, ms.title, 1, pages), null, "no header on the first page");
  assert.equal(T.layout.pageMarks(base, ms.title, 2, pages).text, "Prueba / El cuaderno del faro / 2", "surname / title / page");
  assert.equal(T.layout.pageMarks({ ...base, layout: "contest" }, ms.title, 2, pages).text, "2", "contest: number only");
});

test("Word: a stored zip with the document parts", () => {
  const docx = T.buildDocx(story(), base);
  const names = zipNames(docx).map((e) => e.name);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]) assert.ok(names.includes(part), part);
  assert.match(latin1(docx), /El cuaderno del faro/);
});

test("EPUB: mimetype first and uncompressed, one file per chapter", () => {
  const ms = compileProject("Cuentos", [
    { text: fixture("cuento-es.md"), title: "El cuaderno del faro", poem: false },
    { text: fixture("poema.md"), title: "Romance del pueblo dormido", poem: true },
  ], [AUTHOR]);
  const entries = zipNames(T.buildEpub(ms, base));
  assert.deepEqual(entries[0], { name: "mimetype", method: 0 });
  assert.ok(entries.some((e) => e.name === "OEBPS/nav.xhtml"));
  assert.equal(entries.filter((e) => /OEBPS\/ch\d+\.xhtml/.test(e.name)).length, 2);
});

test("projects: chapters in order, total words, verse kept", () => {
  const ms = compileProject("Cuentos", [
    { text: fixture("cuento-es.md"), title: "El cuaderno del faro", poem: false },
    { text: fixture("poema.md"), title: "Romance del pueblo dormido", poem: true },
  ], [AUTHOR]);
  const chapters = ms.blocks.filter((b) => b.kind === "heading" && b.chapter);
  assert.equal(chapters.length, 2);
  assert.equal(ms.blocks.filter((b) => b.kind === "verse").length, 10);
  assert.equal(ms.blocks.find((b) => b.kind === "verse" && b.indent === 8).runs[0].text, "bajo la luz de la escarcha.");
  const poemWords = buildManuscript(fixture("poema.md"), { fallbackTitle: "x", authorNames: [], poem: true }).words;
  assert.equal(ms.words, story().words + poemWords + 8, "both notes plus their chapter titles");
});

test("contest entries never contain the author's name", () => {
  const ms = story();
  const o = { ...base, layout: "contest", coverPage: true };
  const outputs = {
    pdf: latin1(T.buildPdf(T.layout.layoutManuscript(ms, o), o, ms.title)),
    docx: latin1(T.buildDocx(ms, o)),
    epub: latin1(T.buildEpub(ms, o)),
    txt: T.buildText(ms, o),
  };
  for (const [fmt, out] of Object.entries(outputs)) {
    assert.ok(!out.includes(AUTHOR) && !out.includes("correo@example.com"), `${fmt}: no name or contact`);
    if (fmt !== "pdf") assert.ok(out.includes("La Navegante"), `${fmt}: pseudonym`);
  }
});

test("plain text: no markers, scene breaks kept", () => {
  const txt = T.buildText(story(), { ...base, sceneBreak: "* * *" });
  assert.doesNotMatch(txt, /%%|\*\*|---/);
  assert.match(txt, /\n\* \* \*\n/);
  assert.match(txt, /^El cuaderno del faro/);
});

/* ---------- 1.13.2: table of contents, EPUB cover, poetry collections ---------- */

const poems = (n) => Array.from({ length: n }, (_, k) => ({
  text: `---\ntype: poem\n---\n# Poem ${k + 1}\n\n${Array.from({ length: 6 }, (_, j) => `line ${j + 1} of poem ${k + 1}`).join("\n")}\n`,
  title: `Poem ${k + 1}`, poem: true,
}));

test("a poetry collection puts each poem on its own page, with a table of contents with exact page numbers", () => {
  const ms = compileProject("Collected Poems", poems(5), [AUTHOR]);
  const { tocEntries } = T.manuscript;
  assert.deepEqual(tocEntries(ms).map((e) => e.title), ["Poem 1", "Poem 2", "Poem 3", "Poem 4", "Poem 5"]);
  const o = { ...base, lang: "en", toc: true, lineNumbers: true };
  const lay = T.layout.layoutManuscript(ms, o);
  // title page, contents page, then one poem per page
  assert.deepEqual(lay.toc, [3, 4, 5, 6, 7]);
  assert.equal(lay.pages.length, 7);
  const text = (p) => lay.pages[p].lines.map((l) => l.segments.map((s) => s.text).join("")).join("\n");
  assert.match(text(1), /Contents/);
  assert.match(text(1), /Poem 3\s*\.+\s*5/);
  assert.match(text(4), /Poem 3/);
  assert.doesNotMatch(text(4), /poem 2/);
  // without the option nothing changes
  assert.deepEqual(T.layout.layoutManuscript(ms, { ...o, toc: false }).toc, []);
  assert.equal(T.layout.layoutManuscript(ms, { ...o, toc: false }).pages.length, 5);
  // line numbers restart with each poem (only 6 lines: one number per poem)
  const nums = lay.pages.flatMap((p) => p.lines).filter((l) => l.segments.length > 1 && l.segments[0].text === "5");
  assert.equal(nums.length, 5);
  // Spanish label
  assert.match(T.layout.layoutManuscript(ms, { ...o, lang: "es" }).pages[1].lines.map((l) => l.segments[0].text).join(" "), /Índice/);
});

test("a long table of contents continues on a second page", () => {
  const ms = compileProject("Many", poems(60), [AUTHOR]);
  const lay = T.layout.layoutManuscript(ms, { ...base, lang: "en", toc: true });
  assert.equal(lay.toc.length, 60);
  assert.ok(lay.toc[0] >= 4, "title page, two contents pages, then the first poem");
  assert.ok(lay.toc.every((n, k) => k === 0 || n === lay.toc[k - 1] + 1));
  assert.equal(lay.pages.length, lay.toc[59]);
});

test("Word: a real table-of-contents field with its result filled in and outline levels on the headings", () => {
  const ms = compileProject("Collected Poems", poems(3), [AUTHOR]);
  const xml = latin1(T.buildDocx(ms, { ...base, lang: "en", toc: true }));
  assert.match(xml, /TOC \\o "1-1" \\h \\z \\u/);
  assert.equal((xml.match(/w:fldCharType="begin"/g) ?? []).length - (xml.match(/PAGE/g) ?? []).length >= 1, true);
  assert.match(xml, /w:leader="dot"/);
  assert.equal((xml.match(/<w:outlineLvl w:val="0"\/>/g) ?? []).length, 3);
  assert.doesNotMatch(xml, /updateFields/);
  const none = latin1(T.buildDocx(ms, { ...base, lang: "en" }));
  assert.doesNotMatch(none, /TOC \\o/);
  assert.doesNotMatch(none, /outlineLvl/);
});

test("EPUB: a cover image as the EPUB 3 cover item, in the manifest and first in reading order", () => {
  const ms = compileProject("Collected Poems", poems(2), [AUTHOR]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
  const epub = T.buildEpub(ms, { ...base, lang: "en", cover: { data: jpg, type: "image/jpeg" } });
  const names = zipNames(epub).map((z) => z.name);
  assert.ok(names.includes("OEBPS/images/cover.jpg"));
  assert.ok(names.includes("OEBPS/cover.xhtml"));
  const s = latin1(epub);
  assert.match(s, /properties="cover-image"/);
  assert.match(s, /<meta name="cover" content="cover-image"\/>/);
  assert.match(s, /<spine toc="ncx">\s*<itemref idref="p0"\/>/);
  assert.match(s, /id="p0" href="cover\.xhtml"/);
  const plain = latin1(T.buildEpub(ms, { ...base, lang: "en" }));
  assert.doesNotMatch(plain, /cover-image/);
});

test("cover images: type from the first bytes, links, and the size warning", () => {
  const C = T.cover;
  assert.equal(C.coverType(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0])), "image/jpeg");
  assert.equal(C.coverType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
  assert.equal(C.coverType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0])), null, "a GIF is not accepted");
  assert.equal(C.coverLink("![[covers/book.jpg|300]]"), "covers/book.jpg");
  assert.equal(C.coverLink("[[book.png]]"), "book.png");
  assert.equal(C.coverLink("covers/x.jpg"), "covers/x.jpg");
  assert.equal(C.coverLink(undefined), "");
  assert.equal(C.coverWarning(2 * 1024 * 1024), "");
  assert.match(C.coverWarning(4 * 1024 * 1024), /4\.0 MB/);
});

test("the export window offers a table of contents and a cover for e-books, and exports both", async () => {
  const { app, plugin } = await loadPlugin();
  const ms = compileProject("Collected Poems", poems(3), [AUTHOR]);
  // a tiny JPEG in the vault
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9, 9]);
  app.files["covers/book.jpg"] = "x";
  app.vault.readBinary = async (f) => (f.path === "covers/book.jpg" ? jpg.buffer.slice(0) : new ArrayBuffer(0));
  const modal = new T.ExportManuscriptModal(app, plugin, { ms, folder: "Poems", baseName: "Collected", lang: "en", cover: "![[covers/book.jpg]]" });
  modal.open();
  assert.ok(modal.coverRow, "the cover row exists");
  assert.equal(modal.coverPath, "covers/book.jpg", "taken from the note's cover property");
  plugin.prefs.exportToc = true;
  assert.equal(modal.options().toc, true);
  const cover = await modal.loadCover();
  assert.equal(cover.type, "image/jpeg");
  modal.coverPath = "covers/missing.jpg";
  assert.equal(await modal.loadCover(), null);
  assert.match(modal.coverMsg, /not found/);
  modal.close();
});
