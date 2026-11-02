// Ideas for sequels and continuations: the ideas note, prompts from the text, the Ideas tab.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, loadPlugin } = require("./support/helpers.cjs");

after(M.teardown);
const I = T.ideas;

test("the ideas note: path, new note, adding under the right heading, counting", () => {
  assert.equal(I.ideasPath("Ideas", "La casa: 1/2?"), "Ideas/La casa 1 2 ideas.md");
  assert.equal(I.ideasPath("", "Story"), "Story ideas.md");
  assert.equal(I.ideasPath("/Notes/Ideas/", "Story"), "Notes/Ideas/Story ideas.md");
  const note = I.newIdeasNote("The Hollow");
  assert.match(note, /^---\ntype: ideas\nidea-for: "\[\[The Hollow\]\]"\n---\n# Ideas for The Hollow\n$/);
  let t = I.addIdea(note, "sequel", "The daughter returns\nten years later.");
  assert.match(t, /## Sequel ideas\n\n- The daughter returns ten years later\.\n$/);
  t = I.addIdea(t, "sequel", "Told from the village.");
  t = I.addIdea(t, "what-if", "What if the well had been dry?");
  t = I.addIdea(t, "sequel", "A third one.");
  assert.match(t, /## Sequel ideas\n\n- The daughter[^\n]*\n- Told from the village\.\n- A third one\.\n\n## What if…\n\n- What if the well had been dry\?\n$/);
  assert.equal(I.addIdea(t, "sequel", "   "), t, "empty ideas are ignored");
  assert.equal(I.ideaCount(t), 4);
  assert.equal(I.ideaCount("---\ntype: ideas\n---\n- not counted in front matter\n"), 1, "body bullets count");
  assert.equal(I.ideaCount("---\ntype: ideas\n---\n```\n- code\n```\n1. one\n"), 1);
  assert.equal(I.ideaTarget({ "idea-for": "[[The Hollow|alias]]" }), "The Hollow");
  assert.equal(I.ideaTarget({ "idea-for": ["[[A#h]]"] }), "A");
  assert.equal(I.ideaTarget({}), "");
  assert.equal(I.sequelOf({ sequel_of: "[[The Hollow]]" }), "The Hollow");
  assert.equal(I.sequelOf({ secuela_de: "Hueco" }), "Hueco");
});

test("prompts come from the text: the ending, open questions, loose names, names that vanish", () => {
  const story = "---\ntype: story\n---\n# The Hollow\n\n" +
    "Marta walked to the well with Ines. Everyone in the village knew Ines. Marta said nothing to Ines and Ines said nothing back.\n\n" +
    "Then Ines left for Verona, and Marta stayed. Later she met Hugo at the market, once.\n\n" +
    "Marta looked at the empty road. Who would come back for her? Nobody answered.\n\n" +
    "The lamp went out and the house was quiet.";
  const ps = I.promptsFor(story, "stories", "en");
  const by = (k) => ps.filter((p) => p.kind === k).map((p) => p.text);
  assert.match(by("sequel")[0], /It ends: “The lamp went out and the house was quiet\.” What happens the morning after\?/);
  assert.ok(by("loose-thread").some((x) => /Left open: “Who would come back for her\?” Who answers it\?/.test(x)), "question near the end");
  assert.ok(by("loose-thread").some((x) => /Hugo appears only once/.test(x)), "mentioned once");
  assert.ok(by("loose-thread").some((x) => /Verona appears only once/.test(x)));
  assert.ok(!ps.some((p) => /appears only .*Then|Everyone/.test(p.text)), "sentence starts are not names");
  assert.ok(by("character").some((x) => /Ines disappears before the end/.test(x)), "Ines is gone by the last third");
  assert.ok(!by("character").some((x) => /Marta disappears/.test(x)), "Marta is still there");
  // craft questions for every kind
  for (const k of I.IDEA_KINDS) assert.ok(by(k).length >= 1, k);
  // Spanish
  const es = I.promptsFor("Ana caminaba. ¿Qué pasará mañana? Nadie lo sabía. Luego llegó Luis.\n\nTodo terminó en silencio.", "stories");
  assert.match(es.find((p) => p.kind === "sequel").text, /Termina así: “Todo terminó en silencio\.”/);
  // poems and screenplays
  const poem = I.promptsFor("---\ntype: poem\n---\nUna línea\nOtra línea\n", "poems", "es");
  assert.ok(poem.some((p) => /Responde a este poema/.test(p.text)));
  const script = "Title: X\n\nINT. KITCHEN - NIGHT\n\nAna stirs a pot.\n\nANA\nIt is ready.\n\nLUIS\nGood.\n\nANA\nEat.\n\nANA\nPlease.\n\nEXT. ROAD - DAY\n\nA car leaves.\n\nOSCAR\nGoodbye.\n";
  const sp = I.promptsFor(script, "screenplays", "en");
  assert.ok(sp.some((p) => p.kind === "sequel" && /last scene is EXT\. ROAD/i.test(p.text)), JSON.stringify(sp.slice(0, 3)));
  assert.ok(sp.some((p) => p.kind === "spin-off" && /OSCAR speaks only 1 time/.test(p.text)));
  assert.deepEqual(I.promptsFor("", "stories", "en").map((p) => p.kind).slice(0, 2), ["sequel", "sequel"], "an empty note still gets craft questions");
});

test("add an idea: the note is created once, found again, and the modal saves", async () => {
  const { app, plugin } = await loadPlugin();
  const files = {};
  app.vault.getMarkdownFiles = () => Object.values(files);
  app.vault.getAbstractFileByPath = (p) => files[p] || null;
  app.vault.createFolder = async () => {};
  app.vault.create = async (p, t) => { const f = Object.assign(M.file(p), { stat: { mtime: 1 } }); f.text = t; files[p] = f; return f; };
  app.vault.process = async (f, fn) => { f.text = fn(f.text); };
  app.vault.cachedRead = async (f) => f.text ?? "";
  const fmByPath = {};
  app.metadataCache.getFileCache = (f) => ({ frontmatter: fmByPath[f.path] || {} });
  const work = Object.assign(M.file("S/The Hollow.md"), { stat: { mtime: 1 } });
  work.text = "---\ntype: story\n---\nMarta waited.\n";
  files[work.path] = work;
  assert.equal(plugin.findIdeas(work), null);
  const note = await plugin.addIdea(work, "sequel", "Marta, ten years later.");
  assert.equal(note.path, "Ideas/The Hollow ideas.md");
  assert.match(note.text, /idea-for: "\[\[The Hollow\]\]"/);
  assert.match(note.text, /- Marta, ten years later\./);
  const again = await plugin.addIdea(work, "prequel", "Before the well.");
  assert.equal(again, note, "same note");
  assert.match(note.text, /## Prequel ideas\n\n- Before the well\./);
  assert.equal(plugin.findIdeas(work), note);
  // a note moved elsewhere is still found through idea-for
  const moved = Object.assign(M.file("Elsewhere/anything.md"), { stat: { mtime: 1 } });
  files[moved.path] = moved; fmByPath[moved.path] = { type: "ideas", "idea-for": "[[Other Work]]" };
  const other = Object.assign(M.file("S/Other Work.md"), { stat: { mtime: 1 } }); files[other.path] = other;
  assert.equal(plugin.findIdeas(other), moved);
  // the modal
  let saved;
  const modal = new T.IdeaModal(app, "The Hollow", I.promptsFor(work.text, "stories", "en"), true, (k, t) => { saved = [k, t]; }, () => { saved = "open"; });
  modal.open();
  assert.equal(modal.kind, "sequel");
  const prompt = modal.contentEl.querySelector(".at-idea-prompt");
  prompt.click();
  assert.match(modal.area.value, /It ends/);
  [...modal.contentEl.querySelectorAll(".at-chip")][3].click();
  assert.equal(modal.kind, "what-if"); assert.match(modal.area.value, /It ends/, "the text is kept when the kind changes");
  modal.area.value = "What if Marta had left?";
  modal.contentEl.querySelector("button.mod-cta").click();
  assert.deepEqual(saved, ["what-if", "What if Marta had left?"]);
  const m2 = new T.IdeaModal(app, "X", [], false, () => { saved = "x"; }, () => {}); m2.open();
  m2.contentEl.querySelector("button.mod-cta").click();
  assert.notEqual(saved, "x", "an empty idea is not saved");
  assert.equal([...m2.contentEl.querySelectorAll("button")].some((b) => /Open the ideas note/.test(b.textContent)), false);
});

test("the Ideas tab: ready for a next step, your ideas, and series", async () => {
  const { app, plugin } = await loadPlugin();
  plugin.prefs.writingFolders = "S"; plugin.prefs.habitsTab = "ideas";
  const fm = {
    "S/Hollow.md": { type: "story", status: "published" },
    "S/Hollow II.md": { type: "story", status: "draft", sequel_of: "[[Hollow]]" },
    "S/Done.md": { type: "story", status: "finished" },
    "S/Wip.md": { type: "story", status: "draft" },
    "Ideas/Hollow ideas.md": { type: "ideas", "idea-for": "[[Hollow]]" },
  };
  const files = Object.keys(fm).map((p) => Object.assign(M.file(p), { stat: { mtime: 1 } }));
  plugin.writingFiles = () => files.filter((f) => f.path.startsWith("S/"));
  app.vault.getMarkdownFiles = () => files;
  app.metadataCache.getFileCache = (f) => ({ frontmatter: fm[f.path] || {} });
  app.vault.cachedRead = async (f) => (f.path.startsWith("Ideas/") ? "---\ntype: ideas\n---\n## Sequel ideas\n\n- one\n- two\n" : "---\ntype: story\n---\n" + "palabra ".repeat(50));
  app.vault.getAbstractFileByPath = (p) => files.find((f) => f.path === p) || null;
  plugin.submissions = { store: { all: async () => [] } };
  const view = new T.HabitsView({ app }, plugin);
  await view.onOpen();
  const root = view.contentEl;
  const txt = root.textContent;
  assert.match(txt, /Ready for a next step/);
  const ready = [...root.querySelectorAll(".at-work")].filter((r) => r.querySelector("button")?.textContent === "Add an idea").map((r) => r.querySelector(".at-work-name").textContent);
  assert.deepEqual(ready, ["Done"], "published Hollow already has ideas; drafts are not ready");
  assert.match(txt, /2 ideas/);
  assert.match(txt, /Series/); assert.match(txt, /Hollow II/); assert.match(txt, /2 works · 100 words in the series/);
  assert.doesNotMatch(txt, /Ideas notes? \(/);
  // the ideas note is not counted as a work
  plugin.prefs.habitsTab = "works"; view.render();
  assert.doesNotMatch(root.textContent, /Hollow ideas/);
  assert.match(root.textContent, /Stories · 4/);
});
