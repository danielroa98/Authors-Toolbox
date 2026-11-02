// Scenes for the wiki screenshots: each one sets up the real plugin in the stand-in app.
import AuthorsToolbox from "../../src/main";
import { makeApp } from "./app.js";
import { Menu } from "obsidian";
import { bodyWords } from "../../src/revision/controller";
import story from "./vault/story-en.md";
import cuento from "./vault/cuento-es.md";
import guion from "./vault/guion.md";
import poema from "./vault/poema.md";
import soneto from "./vault/soneto.md";
import scansion from "./vault/scansion.md";

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return key(d); };

const P = {
  story: "Writing/Stories/The Lighthouse Notebook.md",
  cuento: "Writing/Stories/La casa de las mareas.md",
  script: "Writing/Scripts/The Signal.md",
  poem: "Writing/Poems/Romance del pueblo dormido.md",
  sonnet: "Writing/Poems/Soneto.md",
  scansion: "Writing/Poems/Sonnet 18.md",
};

function seedVault(app) {
  const f = app.files;
  f[P.story] = story; f[P.cuento] = cuento; f[P.script] = guion; f[P.poem] = poema; f[P.sonnet] = soneto; f[P.scansion] = scansion;
  const extra = [
    ["Writing/Stories/The Hollow Field.md", "story", "horror", "", 2400],
    ["Writing/Stories/Static.md", "story", "science fiction", "", 3900],
        ["Writing/Stories/El último tranvía.md", "story", "realismo mágico", "", 1300],
        ["Writing/Stories/Untitled draft.md", "story", "", "", 600],
    ["Writing/Articles/On revision.md", "article", "essay", "", 1100],
  ];
  for (const [p, type, genre, anth, n] of extra) {
    f[p] = `---\ntype: ${type}\n${genre ? `genre: [${genre}]\n` : ""}${anth ? `anthology: "[[${anth}]]"\n` : ""}---\n# ${p.split("/").pop().replace(".md", "")}\n\n` + "word ".repeat(n);
  }
  f[P.story] = f[P.story].replace("genre: [mystery]", "genre: [mystery]\nanthology: \"[[Coastal Tales]]\"\norder: 1");
  f["Writing/Stories/Night Shift.md"] = `---\ntype: story\ngenre: [horror]\nanthology: "[[Coastal Tales]]"\norder: 2\n---\n# Night Shift\n\nThe night nurse at the harbour clinic had a rule: never look at the window after midnight. The sea did strange things to reflections.\n\nOn her third week, a man came in soaked to the bone, though it had not rained in days. He gave a name nobody in the village had used in fifty years.\n\n"I'm only here to dry off," he said, and smiled with too many teeth.\n\nShe looked at the window. In the glass, the waiting room was empty.\n\n* * *\n\nIn the morning there was a puddle on the chair, and a smell of salt that no amount of bleach could lift.\n` + "\nThe clinic closed the following winter. ".repeat(1);
  f["Writing/Stories/Salt.md"] = `---\ntype: story\ngenre: [mystery]\nanthology: "[[Coastal Tales]]"\norder: 3\n---\n# Salt\n\nEvery spring the salt flats gave something back. One year it was a bicycle; another, a wedding ring with two names engraved on it, neither of them local.\n\nThis year it was a door. Just a door, painted blue, standing upright in the white crust as if a house had been built around it and then forgotten.\n\nTomás walked around it twice before he dared to knock.\n\nSomeone knocked back.\n`;
  f["Writing/Coastal Tales.md"] = "---\ntype: anthology\nword_goal: 20000\n---\n# Coastal Tales\n";
  // where each work stands, plus an ideas note and a sequel
  const status = { [P.story]: "editing", [P.script]: "editing", [P.poem]: "finished", [P.scansion]: "draft", "Writing/Stories/The Hollow Field.md": "finished", "Writing/Stories/Static.md": "draft",
    "Writing/Stories/El último tranvía.md": "published", "Writing/Stories/Untitled draft.md": "idea", "Writing/Stories/Night Shift.md": "finished", "Writing/Stories/Salt.md": "draft", [P.cuento]: "published" };
  for (const [path, st] of Object.entries(status)) f[path] = f[path].replace(/^---\n/, `---\nstatus: ${st}\n`);
  f["Writing/Stories/The Hollow Field II.md"] = `---\ntype: story\ngenre: [horror]\nstatus: draft\nsequel_of: "[[The Hollow Field]]"\n---\n# The Hollow Field II\n\n` + "word ".repeat(900);
  f["Ideas/Night Shift ideas.md"] = `---\ntype: ideas\nidea-for: "[[Night Shift]]"\n---\n# Ideas for Night Shift\n\n## Sequel ideas\n\n- The nurse's replacement finds the puddle again.\n- Ten years later the clinic is a hotel.\n\n## Loose threads\n\n- Who was the man, and what name had nobody used in fifty years?\n`;
  f["Attachments/lighthouse.jpg"] = new Uint8Array(4); f["Attachments/harbour.png"] = new Uint8Array(4); f["Attachments/Story art/cover.jpg"] = new Uint8Array(4);
}

function prefs() {
  const daily = {};
  const works = ["Writing/Stories/The Lighthouse Notebook.md", "Writing/Stories/The Hollow Field.md", "Writing/Stories/Static.md", "Writing/Poems/Romance del pueblo dormido.md", "Writing/Stories/Salt.md", "Writing/Articles/On revision.md"];
  let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let n = 120; n >= 1; n--) {
    if (rnd() < 0.18 && n !== 1 && n > 12) continue;
    const day = {}; const k = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < k; i++) { const w = works[Math.floor(rnd() * works.length)]; const s = 1000 + Math.floor(rnd() * 500); day[w] = { s, l: s + 150 + Math.floor(rnd() * 650) }; if (n % 3 === 0) day[w].r = 90 + Math.floor(rnd() * 300); }
    daily[ago(n)] = day;
  }
  daily[ago(0)] = { [P.story]: { s: 380, l: 620 } };
  const sprints = Array.from({ length: 9 }, (_, i) => ({ start: new Date(Date.now() - (i * 3 + 1) * 86400000).toISOString(), minutes: 25, elapsed: i % 4 === 2 ? 18 : 25, target: 500, words: 380 + ((i * 37) % 300) }));
  return {
    panelAutoOpened: true, authorName: "Sample Author", exportContact: "author@example.com\nMexico City", exportPseudonym: "The Navigator",
    ltConsent: true, dailyGoal: 500, writingFolders: "Writing", storyFolders: "Writing/Stories", scriptsFolder: "Writing/Scripts",
    daily, sprints, crutchEn: "", panelTab: "overview", weeklyGoal: 3500, monthlyGoal: 14000, genreGoals: "horror: 4000\nmystery: 3000",
  };
}

async function boot(opts = {}) {
  window.__pluginData = Object.assign(prefs(), opts.prefs || {});
  const app = makeApp();
  window.app = app;
  seedVault(app);
  const plugin = new AuthorsToolbox(app, { id: "authors-toolbox", dir: ".obsidian/plugins/authors-toolbox", version: "1.9.0" });
  await plugin.onload();
  window.plugin = plugin;
  return { app, plugin };
}
async function open(app, plugin, path, cursor) {
  const v = app.openNote(path, { cursor });
  if (app.ready) { const r = app.ready; app.ready = null; r(); }
  plugin.setTarget(v, true);
  await plugin.activatePanel();
  await tick(60);
  return v;
}
async function tab(plugin, name, script = false) {
  plugin.prefs[script ? "panelTabScript" : "panelTab"] = name;
  plugin.renderPanels(); await tick(40); plugin.renderPanels(); await tick(20);
}
const layout = (cls) => { document.body.className = cls || ""; };
function scrollEditorTo(text) {
  const v = window.app.workspace.active; const i = v.cm.state.doc.toString().indexOf(text);
  if (i >= 0) { const c = v.cm.coordsAtPos(i); const sc = document.querySelector(".main-content"); if (c && sc) sc.scrollTop += c.top - 140; }
}

const scenes = {
  async hero() { const { app, plugin } = await boot(); await open(app, plugin, P.story); await tab(plugin, "overview"); },
  async stats() { const { app, plugin } = await boot(); const v = await open(app, plugin, P.story); const o = v.cm.state.doc.toString().indexOf("Ernest, who owned"); v.cm.dispatch({ selection: { anchor: o, head: o + 160 } }); plugin.updateSelection(); await tab(plugin, "overview"); scrollEditorTo("## %%center%%II."); },
  async outline() { const { app, plugin } = await boot(); await open(app, plugin, P.story); await tab(plugin, "outline"); },
  async style() {
    const { app, plugin } = await boot(); await open(app, plugin, P.story); await tab(plugin, "style");
    const chips = [...document.querySelectorAll(".sidebar-content .at-chip")]; const c = chips.find((x) => /again/.test(x.textContent)) || chips[0]; c?.click(); await tick(60);
    scrollEditorTo("## %%center%%II.");
  },
  async check() {
    const { app, plugin } = await boot();
    app.files[P.story] = app.files[P.story].replace("carefully", "carefuly").replace("recognised", "recognised");
    window.__ltRules = [["carefuly", ["carefully"], "misspelling", "Possible spelling mistake found."], ["recognised", ["recognized"], "misspelling", "Possible spelling mistake (American English)."], ["again and again", ["repeatedly"], "style", "This phrase is repeated in the text. Consider rewording."], ["very still", ["motionless"], "style", "Consider a stronger word than “very”."]];
    await open(app, plugin, P.story);
    await plugin.runCheck("note"); await tab(plugin, "check"); scrollEditorTo("## %%center%%II.");
  },
  async checkmenu() {
    await scenes.check();
    const v = window.app.workspace.active; const o = v.cm.state.doc.toString().indexOf("carefuly") + 3;
    const c = v.cm.coordsAtPos(o);
    window.plugin.onEditorClick({ clientX: c.left, clientY: c.top + 4 }, v.cm);
  },
  async menu() {
    const { app, plugin } = await boot(); const v = await open(app, plugin, P.story);
    scrollEditorTo("## %%center%%V."); const o = v.cm.state.doc.toString().indexOf("Far away"); v.cm.dispatch({ selection: { anchor: o } });
    const m = new Menu(); app.workspace.trigger("editor-menu", m, v.editor, v); const c = v.cm.coordsAtPos(o); m.showAtPosition({ x: c.left + 520, y: c.top - 230 });
  },
  async image() { const { app, plugin } = await boot(); const v = await open(app, plugin, P.story); app.commands.find((c) => c.id === "insert-image").editorCallback(v.editor, v); await tick(60); },
  async raya() { const { app, plugin } = await boot(); await open(app, plugin, P.cuento); await tab(plugin, "style"); },
  async script() { const { app, plugin } = await boot(); await open(app, plugin, P.script); await tab(plugin, "sp-stats", true); },
  async scenes() { const { app, plugin } = await boot(); await open(app, plugin, P.script); await tab(plugin, "sp-scenes", true); },
  async cast() { const { app, plugin } = await boot(); await open(app, plugin, P.script); await tab(plugin, "sp-cast", true); },
  async notes() { const { app, plugin } = await boot(); await open(app, plugin, P.script); await tab(plugin, "sp-notes", true); },
  async poem() { const { app, plugin } = await boot(); await open(app, plugin, P.poem); await tab(plugin, "poem"); },
  async scansion() { const { app, plugin } = await boot(); await open(app, plugin, P.scansion); await tab(plugin, "poem"); },
  async sonnet() { const { app, plugin } = await boot(); await open(app, plugin, P.sonnet); await tab(plugin, "poem"); },
  async export() { const { app, plugin } = await boot(); await open(app, plugin, P.story); await plugin.exportManuscript(); await tick(120); },
  async contest() { const { app, plugin } = await boot({ prefs: { exportLayout: "contest", exportCoverPage: false, exportFont: "arial", exportSpacing: "1.5", exportSceneBreak: "* * *" } }); await open(app, plugin, P.story); await plugin.exportManuscript(); await tick(120); },
  async project() { const { app, plugin } = await boot({ prefs: { exportCoverPage: true, exportChapterBreaks: true } }); await open(app, plugin, P.story); await plugin.exportProject(app.vault.getAbstractFileByPath("Writing/Coastal Tales.md")); await tick(150); },
  async habits() { const { app, plugin } = await boot(); await open(app, plugin, P.story); document.querySelector(".main-content").empty(); await plugin.openHabits(); await tick(300); setTab("Writing habits"); },
  async sprint() { const { app, plugin } = await boot(); await open(app, plugin, P.story); plugin.openSprint(); await tick(40); },
  async sprinting() { const { app, plugin } = await boot(); await open(app, plugin, P.story); plugin.startSprint(25, 500); plugin.sprint.start = Date.now() - 9 * 60000 - 21000; plugin.sprint.startWords -= 240; await tab(plugin, "overview"); plugin.sprintTick(); },
  async habitsworks() { const { app, plugin } = await boot({ prefs: { habitsTab: "works" } }); await open(app, plugin, P.story); document.querySelector(".main-content").empty(); await plugin.openHabits(); await tick(400); setTab("Writing habits"); },
  async habitsideas() { const { app, plugin } = await boot({ prefs: { habitsTab: "ideas" } }); await open(app, plugin, P.story); document.querySelector(".main-content").empty(); await plugin.openHabits(); await tick(400); setTab("Writing habits"); },
  async status() { const { app, plugin } = await boot(); await open(app, plugin, P.story); plugin.openStatus(app.vault.getAbstractFileByPath(P.story)); await tick(40); },
  async idea() { const { app, plugin } = await boot(); await open(app, plugin, "Writing/Stories/Night Shift.md"); await plugin.openIdea(app.vault.getAbstractFileByPath("Writing/Stories/Night Shift.md")); await tick(60); },
  async genre() { const { app, plugin } = await boot(); await open(app, plugin, P.story); plugin.openGenre(app.vault.getAbstractFileByPath(P.story)); await tick(40); },
  async revise() { const { app, plugin } = await revisionSetup(); await tab(plugin, "revise"); await plugin.revision.toggleMarks(P.story); await tick(60); scrollEditorTo("## %%center%%I."); },
  async revision() { const { app, plugin } = await revisionSetup(); document.querySelector(".main-content").empty(); await plugin.revision.open(app.vault.getAbstractFileByPath(P.story)); await tick(200); setTab("Revision: The Lighthouse Notebook"); },
  async draftmodal() { const { app, plugin } = await revisionSetup(); await plugin.revision.saveDraft(app.vault.getAbstractFileByPath(P.story)); await tick(40); const m = window.__lastModal; m.contentEl.querySelector("input").value = "Before the workshop"; m.contentEl.querySelector("textarea").value = "The version I sent to Thursday's writing workshop."; },
  async submissions() { const { app, plugin } = await contestSetup(); document.querySelector(".main-content").empty(); await plugin.submissions.openView(); await tick(300); setTab("Submissions"); },
  async submitmodal() { const { app, plugin } = await contestSetup(); plugin.submissions.addDialog(app.vault.getAbstractFileByPath("Writing/Stories/Static.md"), { venue: "Harbour Prize", venuePath: "Contests/Harbour Prize.md", status: "sent" }); await tick(60); },
  async contestexport() { const { app, plugin } = await contestSetup(); await open(app, plugin, P.story); await plugin.exportManuscript(app.vault.getAbstractFileByPath(P.story), "Contests/Harbour Prize.md"); await tick(160); },
  async csvmodal() {
    const { app, plugin } = await contestSetup(); plugin.submissions.importDialog(); await tick(40);
    const m = window.__lastModal; const ta = m.contentEl.querySelector("textarea");
    ta.value = "name,deadline,word_max,languages,anonymous,fee\nHarbour Prize,2026-12-01,5000,en,yes,10\nLa Gaceta del Mar,2027-02-15,3000,es,no,0\n"; ta.dispatchEvent(new Event("input"));
  },
  async settings() {
    const { app, plugin } = await boot();
    const host = document.querySelector(".main-content"); host.empty(); setTab("Settings");
    const wrap = host.createDiv("settings-page"); wrap.createEl("h2", { text: "Authors Toolbox" });
    wrap.appendChild(app.settingTab.containerEl); app.settingTab.display();
  },
};

async function revisionSetup() {
  const { app, plugin } = await boot({ prefs: { autoDrafts: false } });
  const v = await open(app, plugin, P.story);
  const rev = plugin.revision;
  const first = story.replace("Nobody wanted to talk about the keeper. ", "").replace("The light, small and trembling, was reflected in the glass and went out to sea.", "The light went out to sea.");
  await rev.store.add(P.story, first, bodyWords(first), { name: "First draft", note: "Finished on the train.", now: Date.now() - 12 * 86400000 });
  await rev.store.add(P.story, story, bodyWords(story), { name: "Start of " + new Date(Date.now() - 2 * 86400000).toLocaleDateString(undefined, { day: "numeric", month: "short" }), auto: true, now: Date.now() - 2 * 86400000 });
  await rev.store.add(P.story, story, bodyWords(story), { name: "Before the workshop", note: "The version I sent to Thursday's writing workshop.", now: Date.now() - 86400000 });
  const df = await rev.store.load(P.story);
  await rev.store.setGoal(P.story, { kind: "cut", value: 10, from: df.drafts[2].id });
  const revised = story
    .replace("The steps creaked under her boots and the wind slipped through the cracks in the stone, whistling like a wounded animal.", "The steps groaned under her boots and the wind came in through the cracks, whistling like a wounded animal.")
    .replace("That night she couldn't sleep. She copied the underlined words onto a sheet of paper, in order, and she read them quietly until the sky began to grow pale.\n\n", "")
    .replace("He stood very still for a while, slowly drying the same glass again and again.", "He dried the same glass for a long time.")
    .replace("\"Some things are better left in the sea,\" an old woman told her while she weighed a kilo of clams.\n\n", "")
    .replace("## %%center%%IV. April\n\n", "## %%center%%IV. April\n\n\"Some things are better left in the sea,\" an old woman told her while she weighed a kilo of clams.\n\n")
    .replace("Far away, a ship with no name changed course.", "Far away, a ship with no name changed course.\n\nNobody in the village spoke of Charles again.")
    .replace("## %%center%%V. May", "## %%center%%V. The light");
  v.cm.dispatch({ changes: { from: 0, to: v.cm.state.doc.length, insert: revised }, selection: { anchor: revised.length } });
  plugin.computeState(v); await tick(80); plugin.renderPanels(); await tick(40);
  return { app, plugin };
}

function setTab(t) { const e = document.querySelector(".tab-title"); if (e) e.textContent = t; }

window.runScene = async (name) => {
  try { await scenes[name](); await tick(150); window.__done = "ok"; }
  catch (e) { console.error(e); window.__done = "error: " + (e && e.stack || e); }
};

/** Contest notes and a few submissions, with dates counted from today so the page always looks current. */
async function contestSetup() {
  const { app, plugin } = await boot({ prefs: { noticeDays: 0 } });
  const day = (n) => key(new Date(Date.now() + n * 86400000));
  const note = (name, fm) => { app.files[`Contests/${name}.md`] = `---\ntype: contest\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n## Rules\n\nOriginal, unpublished, previously unseen work.\n`; };
  note("Harbour Prize", { deadline: day(12), word_max: 5000, languages: "en", anonymous: "true", fee: 10, prize: "1000", simultaneous: "true", font: "Times New Roman", spacing: "double", page_size: "letter" });
  note("The Salt Review", { deadline: day(31), word_max: 3500, languages: "en", anonymous: "false", fee: 0, simultaneous: "false" });
  note("La Gaceta del Mar", { deadline: day(48), opens: day(-5), word_max: 3000, languages: "es", anonymous: "true", fee: 0 });
  note("Autumn Anthology", { deadline: day(-9), opens: day(-70), recurs: "yearly", word_max: 6000, languages: "en", fee: 5 });
  const st = plugin.submissions.store;
  const sub = (path, o) => st.add(path, o);
  const story = P.story, hollow = "Writing/Stories/The Hollow Field.md", stat = "Writing/Stories/Static.md", salt = "Writing/Stories/Salt.md";
  await sub(story, { venue: "The Salt Review", venuePath: "Contests/The Salt Review.md", status: "sent", sent: day(-34), fee: 0 });
  await sub(story, { venue: "Harbour Prize", venuePath: "Contests/Harbour Prize.md", status: "planned", sent: day(10), fee: 10 });
  await sub(hollow, { venue: "Night Shift Magazine", status: "accepted", sent: day(-80), decided: day(-41), fee: 0 });
  await sub(hollow, { venue: "The Salt Review", venuePath: "Contests/The Salt Review.md", status: "sent", sent: day(-26) });
  await sub(stat, { venue: "Harbour Prize", venuePath: "Contests/Harbour Prize.md", status: "declined", sent: day(-200), decided: day(-120), fee: 10 });
  await sub(stat, { venue: "Cold Frame", status: "no reply", sent: day(-150), fee: 0 });
  await sub(salt, { venue: "The Salt Review", venuePath: "Contests/The Salt Review.md", status: "declined", sent: day(-90), decided: day(-60) });
  app.files["Writing/Stories/Salt.md"] = app.files["Writing/Stories/Salt.md"].replace("type: story", "type: story\nstatus: final");
  app.files["Writing/Stories/El último tranvía.md"] = app.files["Writing/Stories/El último tranvía.md"].replace("type: story", "type: story\nstatus: final");
  return { app, plugin };
}
