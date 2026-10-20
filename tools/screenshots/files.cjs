require("../../tests/support/setup.cjs");
const T = require("../../tests/.build/toolbox.cjs");
const fs = require("fs");
const story = fs.readFileSync("vault/story-en.md", "utf8");
const poem = fs.readFileSync("vault/poema.md", "utf8");
const base = { layout: "manuscript", font: "times", spacing: 2, page: "letter", author: "Sample Author", contact: "author@example.com\nMexico City", pseudonym: "The Navigator", chapterBreaks: false, keepJustify: false, sceneBreak: "#", coverPage: false, lang: "en" };
const ms = T.manuscript.buildManuscript(story, { fallbackTitle: "x", authorNames: ["Sample Author"] });
const pdf = (o, m, name) => fs.writeFileSync(`files/${name}.pdf`, T.buildPdf(T.layout.layoutManuscript(m, o), o, m.title));
pdf(base, ms, "standard");
pdf({ ...base, layout: "contest", font: "arial", spacing: 1.5, sceneBreak: "* * *" }, ms, "contest");
const pm = T.manuscript.buildManuscript(poem, { fallbackTitle: "x", authorNames: ["Sample Author"], poem: true });
pdf({ ...base, spacing: 1.5, lang: "es" }, pm, "poem");
const revised = story
  .replace("The steps creaked under her boots and the wind slipped through the cracks in the stone, whistling like a wounded animal.", "The steps groaned under her boots and the wind came in through the cracks, whistling like a wounded animal.")
  .replace("He stood very still for a while, slowly drying the same glass again and again.", "He dried the same glass for a long time.")
  .replace("That night she couldn't sleep. She copied the underlined words onto a sheet of paper, in order, and she read them quietly until the sky began to grow pale.\n\n", "");
const tm = T.trackedManuscript(story, revised, { fallbackTitle: "x", authorNames: ["Sample Author"] });
fs.writeFileSync("files/tracked.docx", T.buildDocx(tm, { ...base, track: { author: "Sample Author", date: "2026-10-14T10:00:00Z" } }));
