import { zip } from "./zip";
import { layoutManuscript } from "./layout";
import { breakText, justifies, labels, roundedWords, titleLines, tocEntries } from "./manuscript";
import type { Block, ExportOptions, Manuscript, Run } from "./manuscript";

/* ======================================================================
   WORD (.docx) WRITER — Office Open XML built by hand, zipped without dependencies.
   ====================================================================== */

const FONT_NAME = { times: "Times New Roman", courier: "Courier New", arial: "Arial" } as const;
const PAGE = { letter: { w: 12240, h: 15840 }, a4: { w: 11906, h: 16838 } } as const;
const MARGIN = 1440, INDENT = 720;

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Tracked-changes author and date for the document being built, and the next revision id. */
let track: { author: string; date: string } | null = null;
let revId = 0;
const revAttrs = (): string => `w:id="${++revId}" w:author="${xml(track?.author ?? "")}" w:date="${xml(track?.date ?? "")}"`;

function run(r: Run): string {
  const pr = (r.b ? "<w:b/>" : "") + (r.i ? "<w:i/>" : "");
  const rpr = pr ? `<w:rPr>${pr}</w:rPr>` : "";
  if (track && r.del) return `<w:del ${revAttrs()}><w:r>${rpr}<w:delText xml:space="preserve">${xml(r.text)}</w:delText></w:r></w:del>`;
  const plain = `<w:r>${rpr}<w:t xml:space="preserve">${xml(r.text)}</w:t></w:r>`;
  return track && r.ins ? `<w:ins ${revAttrs()}>${plain}</w:ins>` : plain;
}

interface ParaProps { align?: "left" | "center" | "right" | "both"; firstLine?: number; hanging?: number; left?: number; single?: boolean; before?: number; pageBreak?: boolean; keepNext?: boolean; tabRight?: number; tabLeft?: number; outline?: number; change?: "ins" | "del" }

function para(content: string, p: ParaProps = {}): string {
  const ppr = [
    p.keepNext ? "<w:keepNext/>" : "",
    p.pageBreak ? "<w:pageBreakBefore/>" : "",
    p.tabRight ? `<w:tabs><w:tab w:val="right" w:pos="${p.tabRight}"/></w:tabs>` : "",
    p.tabLeft !== undefined ? `<w:tabs><w:tab w:val="left" w:pos="${p.tabLeft}"/></w:tabs>` : "",
    p.single || p.before ? `<w:spacing${p.before ? ` w:before="${p.before}"` : ""}${p.single ? ' w:line="240" w:lineRule="auto"' : ""}/>` : "",
    p.hanging ? `<w:ind w:left="${p.left ?? 0}" w:hanging="${p.hanging}"/>`
      : p.firstLine !== undefined || p.left ? `<w:ind${p.left ? ` w:left="${p.left}"` : ""} w:firstLine="${p.firstLine ?? 0}"/>` : "",
    p.align && p.align !== "left" ? `<w:jc w:val="${p.align}"/>` : "",
    p.outline !== undefined ? `<w:outlineLvl w:val="${p.outline}"/>` : "",
    // a paragraph added or cut as a whole: its paragraph mark is a tracked change too
    track && p.change ? `<w:rPr><w:${p.change} ${revAttrs()}/></w:rPr>` : "",
  ].join("");
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${content}</w:p>`;
}

const text = (s: string) => run({ text: s });
const PAGE_FIELD = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';

/** The text itself (shared by both layouts). */
function bodyXml(ms: Manuscript, o: ExportOptions): string {
  const out: string[] = [];
  const levels = ms.blocks.flatMap((b) => (b.kind === "heading" && !b.chapter ? [b.level] : []));
  const topLevel = levels.length ? Math.min(...levels) : 9;
  const poem = ms.blocks.some((b) => b.kind === "verse");
  // headings listed in the table of contents carry an outline level, which is what Word builds the contents from
  const inToc = new Set<Block>(o.toc ? tocEntries(ms).map((e) => e.block) : []);
  let first = true;
  for (const b of ms.blocks) {
    switch (b.kind) {
      case "break": out.push(para(run({ text: breakText(o), ins: b.change === "ins", del: b.change === "del" }), { align: "center", firstLine: 0, before: poem ? 180 : undefined, change: b.change })); break;
      case "stanza": out.push(para("", { firstLine: 0, single: true, change: b.change })); break;
      case "heading": {
        const align = b.align === "justify" ? "center" : b.align;
        out.push(para(b.runs.map((r) => run({ ...r, b: true })).join(""), {
          align, firstLine: 0, keepNext: true,
          before: b.chapter && !first ? 480 : undefined,
          pageBreak: !first && (b.chapter || (o.chapterBreaks && b.level === topLevel)),
          outline: inToc.has(b) ? 0 : undefined,
          change: b.change,
        }));
        if (b.chapter) out.push(para("", { firstLine: 0, single: true }));
        break;
      }
      case "verse": {
        // a written space of indentation ≈ half an em (120 twips at 12 pt); wrapped lines hang under the line
        const left = b.indent * 120 + 480;
        const align = b.align === "center" || b.align === "right" ? b.align : "left";
        if (o.lineNumbers && b.n && b.n % 5 === 0 && align === "left") {
          // the number hangs in the margin; a tab brings the text back to where an unnumbered line starts
          const start = b.indent * 120;
          out.push(para(`<w:r><w:t>${b.n}</w:t></w:r><w:r><w:tab/></w:r>` + b.runs.map(run).join(""), { align, left, hanging: 480 + 600, tabLeft: start, single: true, change: b.change }));
        } else out.push(para(b.runs.map(run).join(""), { align, left, hanging: 480, single: true, change: b.change }));
        break;
      }
      case "para": {
        const justify = b.align === "justify" && justifies(o);
        const align = b.align === "center" || b.align === "right" ? b.align : justify ? "both" : "left";
        out.push(para(b.runs.map(run).join(""), b.quote ? { left: INDENT, firstLine: 0, align, change: b.change } : { align, firstLine: align === "center" || align === "right" ? 0 : INDENT, change: b.change }));
        break;
      }
    }
    first = false;
  }
  out.push(para(text(labels(o.lang).end), { align: "center", firstLine: 0 }));
  return out.join("");
}

function titleBlock(ms: Manuscript, o: ExportOptions, before: number): string {
  const L = labels(o.lang);
  const { subtitle, byline } = titleLines(ms, o);
  const out = [para(text(ms.title), { align: "center", firstLine: 0, before, keepNext: true })];
  if (subtitle) out.push(para(subtitle.map(run).join(""), { align: "center", firstLine: 0, keepNext: true }));
  if (o.layout === "contest" && o.pseudonym.trim()) out.push(para(text(`${L.pseudonym}: ${o.pseudonym.trim()}`), { align: "center", firstLine: 0, keepNext: true }));
  if (byline) out.push(para(text(byline), { align: "center", firstLine: 0, keepNext: true }));
  return out.join("");
}

/**
 * A real Word table of contents: a TOC field (built from the outline levels of the headings) whose
 * current result is already filled in, so the page shows up as soon as the file opens. The page
 * numbers come from our own layout and are approximate; Word replaces them when the field is updated
 * (right-click → Update field). Nothing asks to update on opening.
 */
function tocXml(titles: string[], pages: number[], width: number, heading: string): string {
  const out = [para(text(heading), { align: "center", firstLine: 0, single: true }), para("", { firstLine: 0, single: true })];
  titles.forEach((t, k) => {
    const first = k === 0, last = k === titles.length - 1;
    out.push(`<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${width}"/></w:tabs><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr>`
      + (first ? '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-1" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' : "")
      + text(t) + "<w:r><w:tab/></w:r>" + text(String(pages[k] ?? ""))
      + (last ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>' : "") + "</w:p>");
  });
  return out.join("");
}

const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

export function buildDocx(ms: Manuscript, o: ExportOptions): Uint8Array {
  track = o.track ?? null; revId = 0;
  try { return docxParts(ms, o); } finally { track = null; }
}

function docxParts(ms: Manuscript, o: ExportOptions): Uint8Array {
  const L = labels(o.lang);
  const page = PAGE[o.page];
  const textWidth = page.w - 2 * MARGIN;
  const lineTwips = Math.round(240 * o.spacing);
  const lang = o.lang === "es" ? "es-MX" : "en-US";
  const contest = o.layout === "contest";
  const surname = o.author.trim().split(/\s+/).pop() || "";

  const count = `${L.about} ${roundedWords(ms.words).toLocaleString(o.lang === "es" ? "es-MX" : "en-US")} ${L.words}`;
  let front = "";
  if (!contest) {
    front = para(text(o.author.trim()) + "<w:r><w:tab/></w:r>" + text(count), { single: true, firstLine: 0, tabRight: textWidth });
    for (const line of o.contact.split("\n").map((x) => x.trim()).filter(Boolean)) front += para(text(line), { single: true, firstLine: 0 });
  }
  const entries = o.toc ? tocEntries(ms) : [];
  if (o.coverPage || entries.length) {
    // title block in the middle of its own page; the text starts on page 2
    front += titleBlock(ms, o, Math.round(page.h / 2 - 2 * MARGIN - 2 * lineTwips)) + (contest ? para(text(count), { align: "center", firstLine: 0 }) : "") + PAGE_BREAK;
    if (entries.length) front += tocXml(entries.map((e) => e.title), layoutManuscript(ms, o).toc, textWidth, L.contents) + PAGE_BREAK;
  } else {
    // title one blank line below the name block (not halfway down the page)
    front += titleBlock(ms, o, contest ? 0 : lineTwips) + para("", { firstLine: 0 });
  }

  const headerRef = contest
    ? '<w:footerReference w:type="default" r:id="rIdFooter"/>'
    : '<w:headerReference w:type="default" r:id="rIdHeader"/><w:titlePg/>';
  const sect = `<w:sectPr>${headerRef}<w:pgSz w:w="${page.w}" w:h="${page.h}"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
  // <w:titlePg/> must come after pgMar in sectPr order
  const sectFixed = sect.replace("<w:titlePg/>", "").replace("</w:sectPr>", contest ? "</w:sectPr>" : "<w:titlePg/></w:sectPr>");

  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${front}${bodyXml(ms, o)}${sectFixed}</w:body></w:document>`;

  const headerText = [surname, ms.title].filter(Boolean).join(" / ") + " / ";
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}>${para(text(headerText) + PAGE_FIELD, { align: "right", firstLine: 0, single: true })}</w:hdr>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}>${para(PAGE_FIELD, { align: "center", firstLine: 0, single: true })}</w:ftr>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT_NAME[o.font]}" w:hAnsi="${FONT_NAME[o.font]}" w:cs="${FONT_NAME[o.font]}" w:eastAsia="${FONT_NAME[o.font]}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="${lang}"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="${lineTwips}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl/></w:pPr></w:style>
</w:styles>`;

  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${track ? "<w:trackRevisions/>" : ""}<w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/></w:settings>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
${contest
    ? '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
    : '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'}
</Relationships>`;

  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
${contest
    ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
    : '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'}
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  // contest entries must not carry the writer's name in the file properties either
  const creator = contest ? o.pseudonym.trim() : o.author.trim();
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(ms.title)}</dc:title><dc:creator>${xml(creator)}</dc:creator><cp:lastModifiedBy>${xml(creator)}</cp:lastModifiedBy><dc:language>${lang}</dc:language></cp:coreProperties>`;

  const enc = new TextEncoder();
  const files: [string, string][] = [
    ["[Content_Types].xml", types],
    ["_rels/.rels", rootRels],
    ["docProps/core.xml", core],
    ["word/document.xml", document],
    ["word/styles.xml", styles],
    ["word/settings.xml", settings],
    ["word/_rels/document.xml.rels", rels],
    contest ? ["word/footer1.xml", footer] : ["word/header1.xml", header],
  ];
  return zip(files.map(([name, s]) => ({ name, data: enc.encode(s) })));
}
