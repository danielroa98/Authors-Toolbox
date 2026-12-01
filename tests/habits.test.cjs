// Writing habits: the daily log, streaks, sprints and the dashboard with genres, forms and projects.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, loadPlugin } = require("./support/helpers.cjs");

after(M.teardown);
const L = T.habitsLog;
const D = T.revDiff;
const key = (d) => L.dayKey(d);
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return key(d); };

test("log helpers", () => {
  assert.equal(L.addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(L.addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(L.weekStart("2026-10-14"), "2026-10-12", "weeks start on Monday");
  const log = { "2026-10-13": { "a.md": { s: 100, l: 50 } }, "2026-10-14": { "a.md": { s: 10, l: 60 }, "b.md": { s: 0, l: 5 } } };
  assert.equal(L.writtenOn(log, "2026-10-13"), 0, "deleting text never counts as negative words");
  assert.equal(L.writtenOn(log, "2026-10-14"), 55);
  assert.equal(L.renamePath(log, "a.md", "c.md"), true);
  assert.ok(log["2026-10-14"]["c.md"] && !log["2026-10-14"]["a.md"]);
  const g = L.wordsByGroup(log, "2026-10-01", "2026-10-14", (p) => (p === "c.md" ? ["terror", "misterio"] : []));
  assert.equal(g.get("terror"), 50);
  assert.equal(g.get("misterio"), 50);
});

test("genres", () => {
  const G = T.genres;
  assert.deepEqual(G.genresOf({ genre: ["terror", "Ciencia ficción"] }), ["Terror", "Ciencia ficción"]);
  assert.deepEqual(G.genresOf({ genre: "romance, drama" }), ["Romance", "Drama"]);
  assert.deepEqual(G.genresOf({}), []);
  assert.equal(G.formOf({ type: "poema" }), "Poem");
  assert.deepEqual(G.projectsOf({ anthology: ["[[La Ciudad Perdida]]"] }), ["La Ciudad Perdida"]);
});

test("daily goal, streaks, sprints and the dashboard", async () => {
  const { app, plugin } = await loadPlugin();
  plugin.prefs.dailyGoal = 300;
  // 40 days of 400 words a day, a gap 10 days ago, nothing yet today, and one entry past the history window
  const daily = {};
  for (let n = 40; n >= 1; n--) if (n !== 10) daily[ago(n)] = { "S/Terror story.md": { s: 1000, l: 1250 }, "S/Love poem.md": { s: 100, l: 250 } };
  daily["2020-01-01"] = { "old.md": { s: 0, l: 999 } };
  plugin.prefs.daily = daily;

  plugin.trackDaily("S/Terror story.md", 1300);
  assert.equal(plugin.prefs.daily["2020-01-01"], undefined, "history older than ~13 months is pruned");
  assert.ok(Object.keys(plugin.prefs.daily).length >= 40);
  let hs = plugin.habitSummary();
  assert.equal(hs.streak, 9); assert.equal(hs.todayDone, false);
  plugin.trackDaily("S/Terror story.md", 1650);
  hs = plugin.habitSummary();
  assert.equal(hs.today, 350); assert.equal(hs.streak, 10, "reaching today's goal extends the streak");

  plugin.startSprint(15, 100);
  assert.equal(plugin.sprint.startWords, 350);
  plugin.trackDaily("S/Love poem.md", 400);
  plugin.trackDaily("S/Love poem.md", 520);
  plugin.sprintTick();
  assert.match(plugin.status.textContent, /Sprint \d+:\d\d · 120\/100 words/);
  plugin.finishSprint(true);
  assert.equal(plugin.prefs.sprints.length, 1); assert.equal(plugin.prefs.sprints[0].words, 120); assert.equal(plugin.sprint, null);

  const fm = { "S/Terror story.md": { type: "story", genre: ["terror"], anthology: ["[[La Ciudad Perdida]]"] }, "S/Love poem.md": { type: "poem", genre: "Romance" }, "S/Untagged.md": { type: "story" } };
  const files = Object.keys(fm).map((p) => Object.assign(M.file(p), { stat: { mtime: 1 } }));
  plugin.writingFiles = () => files;
  app.metadataCache.getFileCache = (f) => ({ frontmatter: fm[f.path] || {} });
  app.vault.cachedRead = async (f) => "---\ntype: x\n---\n" + "palabra ".repeat(f.path.includes("Terror") ? 1650 : f.path.includes("Love") ? 520 : 80);
  app.vault.getAbstractFileByPath = (p) => files.find((f) => f.path === p) || null;
  const view = new T.HabitsView({ app }, plugin);
  await view.onOpen();
  const txt = view.contentEl.textContent;
  assert.match(txt, /At a glance/);
  assert.match(txt, /You write most in Terror: \d+%/);
  assert.match(txt, /Most written genre/);
  assert.match(txt, /10 days/);
  assert.equal(view.contentEl.querySelectorAll(".at-h-bar").length, 30);
  assert.match(txt, /1 sprint/);
  // genres, forms and projects are on the Works tab
  plugin.prefs.habitsTab = "works"; view.render();
  const works = view.contentEl.textContent;
  assert.match(works, /Romance/); assert.match(works, /No genre/); assert.match(works, /1 work has no genre yet/);
  assert.match(works, /Story/); assert.match(works, /Poem/);
  assert.match(works, /La Ciudad Perdida/);
  assert.doesNotMatch(works, /At a glance/);
});

test("the works page re-counts only the notes that changed", async () => {
  const { app, plugin } = await loadPlugin();
  const files = ["S/A.md", "S/B.md"].map((p) => Object.assign(M.file(p), { stat: { mtime: 1, size: 10 } }));
  plugin.writingFiles = () => files;
  app.metadataCache.getFileCache = () => ({ frontmatter: { type: "story" } });
  const body = { "S/A.md": 50, "S/B.md": 80 };
  let reads = 0;
  app.vault.cachedRead = async (f) => { reads++; return "palabra ".repeat(body[f.path]); };
  const view = new T.HabitsView({ app }, plugin);
  await view.onOpen();
  assert.equal(reads, 2, "each note read once");
  await view.loadWorks();
  assert.equal(reads, 2, "nothing changed, so nothing is read again");
  files[1].stat = { mtime: 2, size: 12 }; body["S/B.md"] = 90;
  await view.loadWorks();
  assert.equal(reads, 3, "only the note that changed");
  assert.equal(view.works.find((w) => w.file.path === "S/B.md").words, 90);
  assert.equal(view.works.find((w) => w.file.path === "S/A.md").words, 50);
});

/* ---------- 1.13.2: revised words, goals, heatmap ---------- */

test("revised words, goals, streaks with revision days, and the heatmap steps", () => {
  const log = {
    "2026-10-12": { "a.md": { s: 0, l: 500 } },
    "2026-10-13": { "a.md": { s: 500, l: 500, r: 320 } },
    "2026-10-14": { "a.md": { s: 500, l: 560, r: 100 }, "b.md": { s: 0, l: 0, r: 40 } },
  };
  assert.equal(L.revisedOn(log, "2026-10-14"), 140);
  const t = L.totals(log, "2026-10-14");
  assert.equal(t.revisedToday, 140); assert.equal(t.revisedWeek, 460); assert.equal(t.week, 560);
  const d = L.series(log, "2026-10-14", 3, false);
  assert.deepEqual(d.map((x) => x.revised), [0, 320, 140]);
  assert.deepEqual(L.series(log, "2026-10-14", 3, true).map((x) => [x.words, x.revised]), [[560, 460]]);
  // a day of revising only keeps the streak when the option is on, and only when it reaches the goal
  assert.equal(L.streaks(log, "2026-10-14", 300).current, 0, "13 Oct wrote nothing; 14 Oct wrote 60");
  assert.equal(L.streaks(log, "2026-10-14", 300, true).current, 2, "13 Oct revised 320 words, 12 Oct wrote 500");
  assert.equal(L.streaks(log, "2026-10-14", 400, true).current, 0, "320 revised words do not reach a goal of 400");
  assert.equal(L.streaks(log, "2026-10-14", 100).current, 0);
  const keep = { ...log, "2026-10-14": { "a.md": { s: 560, l: 700 } } };
  assert.equal(L.streaks(keep, "2026-10-14", 100).current, 1);
  assert.equal(L.streaks(keep, "2026-10-14", 100, true).current, 3, "12th wrote 500, 13th revised 320, 14th wrote 140");
  assert.equal(L.streaks(keep, "2026-10-14", 100, false).current, 1);

  const goals = L.parseGenreGoals("Horror: 5000\nciencia ficción = 3.000\nnonsense\nromance: 0");
  assert.equal(goals.size, 2);
  assert.equal(goals.get(L.foldName("Ciencia Ficción")).words, 3000);
  assert.deepEqual(L.progress(750, 1000), { done: 750, goal: 1000, pct: 75 });
  assert.equal(L.progress(5, 0).pct, 0);

  const steps = L.heatSteps(300, 900);
  assert.deepEqual(steps, [1, 150, 300, 450]);
  assert.deepEqual([0, 1, 149, 150, 299, 300, 449, 450, 2000].map((w) => L.heatLevel(w, steps)), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  const open = L.heatSteps(0, 1000);
  assert.equal(L.heatLevel(1, open), 1); assert.equal(L.heatLevel(1000, open), 4);
  const cal = L.calendarWeeks(log, "2026-10-14", 3);
  assert.equal(cal.length, 3); assert.ok(cal.every((c) => c.length === 7));
  assert.equal(cal[2][0].key, "2026-10-12");
  assert.equal(cal[2][3].words, -1, "days after today are empty");
  assert.equal(cal[2][2].words, 60);
});

test("revised words come from the day's first draft, and show up on the dashboard", async () => {
  const { app, plugin } = await loadPlugin();
  plugin.prefs.writingFolders = "S";
  const path = "S/Revised.md";
  const before = "---\ntype: story\n---\n" + ["Uno dos tres cuatro cinco seis siete ocho.", "Nueve diez once doce trece catorce quince dieciséis.", "Diecisiete dieciocho diecinueve veinte veintiuno veintidós."].join("\n\n") + "\n";
  // the day's first draft: an automatic "Start of" draft made now
  await plugin.revision.store.add(path, before, 24, { name: "Start of today", auto: true });
  const after = before.replace("Nueve diez once doce trece catorce quince dieciséis.", "Nueve diez once.")
    + "\nUna frase nueva escrita hoy con bastantes palabras para contar aquí mismo.\n";
  plugin.trackDaily(path, 40);
  plugin.prefs.daily[L.dayKey(new Date())][path] = { s: 24, l: 31 };
  const r = await plugin.revision.computeRevised(path, after);
  assert.ok(r > 0, "something was cut and something added");
  assert.equal(plugin.prefs.daily[L.dayKey(new Date())][path].r, r);
  const st = D.compareTexts(before, after).stats;
  assert.equal(r, Math.min(st.added, st.removed));
  // untouched text revises nothing
  assert.equal(await plugin.revision.computeRevised(path, before), 0);
  assert.equal(plugin.prefs.daily[L.dayKey(new Date())][path].r, undefined);
  // too big to compare: skipped
  assert.equal(await plugin.revision.computeRevised(path, "palabra ".repeat(160000)), 0);

  // dashboard: tile, second series, goals, heatmap
  plugin.prefs.daily[L.dayKey(new Date())][path] = { s: 24, l: 31, r };
  plugin.prefs.daily[ago(1)] = { [path]: { s: 0, l: 900, r: 20 } };
  plugin.prefs.dailyGoal = 300; plugin.prefs.weeklyGoal = 2000; plugin.prefs.monthlyGoal = 5000;
  plugin.prefs.genreGoals = "Terror: 1000";
  plugin.writingFiles = () => [];
  const view = new T.HabitsView({ app }, plugin);
  await view.onOpen();
  const txt = view.contentEl.textContent;
  assert.match(txt, /Revised today/);
  assert.match(txt, /Written/); assert.match(txt, /Revised/);
  assert.match(txt, /This week/); assert.match(txt, /of 2,000|\/ 2,000/);
  assert.match(txt, /\/ 5,000/);
  assert.equal(view.contentEl.querySelectorAll(".at-h-bar.is-rev").length, 30);
  assert.ok(view.contentEl.querySelectorAll(".at-heat-cell").length >= 53 * 7);
  assert.ok(view.contentEl.querySelectorAll(".at-heat-cell.lv4").length >= 1);
  assert.match(view.contentEl.querySelector(".at-heat-legend").textContent, /1\+.*150\+.*300\+.*450\+/s);
  assert.match(txt, /Calendar/);
});

/* ---------- 1.13.3: status, summary, tabs ---------- */

test("status words, aliases, kinds and suggestions", () => {
  const S = T.workStatus;
  assert.equal(S.statusOf({ status: "Draft" }), "draft");
  assert.equal(S.statusOf({ estado: "Borrador" }), "draft");
  assert.equal(S.statusOf({ status: "Revisión" }), "editing");
  assert.equal(S.statusOf({ status: ["terminado"] }), "finished");
  assert.equal(S.statusOf({ status: "publicado" }), "published");
  assert.equal(S.statusOf({ status: "Idea" }), "idea");
  assert.equal(S.statusOf({ status: "active" }), null, "other uses of the property are left alone");
  assert.equal(S.statusOf({}), null); assert.equal(S.statusOf(null), null);
  assert.deepEqual(["Poem", "Story", "Novel", "Chapter", "Screenplay", "Essay", "Other"].map(S.kindOf), ["poems", "stories", "stories", "stories", "screenplays", "other", "other"]);
  const c = S.countStatuses([{ status: "draft" }, { status: "draft" }, { status: null }, { status: "published" }]);
  assert.deepEqual(c, { idea: 0, draft: 2, editing: 0, finished: 0, published: 1, none: 1 });
  assert.equal(S.statusSentence(c), "Your works: 2 drafts and 1 published. 1 work has no status yet.");
  assert.equal(S.statusSentence(S.countStatuses([{ status: null }, { status: null }])), "2 works have no status yet.");
  assert.equal(S.statusSentence(S.countStatuses([])), "");
  assert.equal(S.suggestStatus([{ status: "planned" }]), null);
  assert.equal(S.suggestStatus([{ status: "sent" }, { status: "declined" }]), "finished");
  assert.equal(S.suggestStatus([{ status: "declined" }, { status: "accepted" }]), "published");
  assert.equal(S.suggestStatus([]), null);
});

test("the dashboard in plain sentences, and the genre leaders", () => {
  const H = T.habitsSummary;
  const log = { "2026-11-04": { "a.md": { s: 0, l: 120 } }, "2026-11-03": { "a.md": { s: 0, l: 400 } }, "2026-11-02": { "a.md": { s: 0, l: 400 } } };   // Wednesday
  const goals = { dailyGoal: 300, weeklyGoal: 1000, monthlyGoal: 0, revisionStreak: false };
  let s = H.summarize(log, "2026-11-04", goals);
  assert.equal(s[0], "Today: 120 words. 180 words to go to reach your daily goal of 300.");
  assert.equal(s[1], "This week: 920 words on 3 days. That is 92% of your weekly goal of 1,000.");
  assert.equal(s[2], "Streak: 2 days in a row. Write 180 more words today to make it 3.");
  s = H.summarize(log, "2026-11-04", { ...goals, dailyGoal: 0, weeklyGoal: 0 });
  assert.equal(s[0], "Today: 120 words."); assert.equal(s[1], "This week: 920 words on 3 days."); assert.equal(s[2], "Streak: 3 days in a row.");
  s = H.summarize({}, "2026-11-04", goals);
  assert.deepEqual(s, ["You haven't written yet today. Your daily goal is 300 words.", "No words yet this week.", "Write 300 words today to start a streak."]);
  assert.equal(H.weekDays(log, "2026-11-04"), 3);
  const L2 = H.leaders(new Map([["Horror", 300], ["Mystery", 700], ["No genre", 5000]]), new Map([["Horror", 900], ["Mystery", 100]]), "No genre");
  assert.deepEqual(L2.recent, { name: "Mystery", pct: 70 }); assert.deepEqual(L2.all, { name: "Horror", pct: 90 });
  assert.deepEqual(H.leaders(new Map(), new Map()), { recent: null, all: null });
});

test("tabs, folding sections that are remembered, and the works board with status", async () => {
  const { app, plugin } = await loadPlugin();
  plugin.prefs.writingFolders = "S";
  const fm = {
    "S/Poem one.md": { type: "poem", status: "draft", genre: "Romance" },
    "S/Story one.md": { type: "story", status: "finished", genre: "Terror" },
    "S/Story two.md": { type: "story", genre: "Terror" },
    "S/Script one.md": { type: "screenplay", estado: "Editando" },
    "S/Sent story.md": { type: "story" },
  };
  const files = Object.keys(fm).map((p) => Object.assign(M.file(p), { stat: { mtime: 1 } }));
  plugin.writingFiles = () => files;
  app.metadataCache.getFileCache = (f) => ({ frontmatter: fm[f.path] || {} });
  const poem = "---\ntype: poem\n---\nLine one\nLine two\n\nLine three\n";
  app.vault.cachedRead = async (f) => (f.path.includes("Poem") ? poem : f.path.includes("Script") ? "INT. HOUSE - DAY\n\nSomeone enters.\n" : "---\ntype: story\n---\n" + "palabra ".repeat(100));
  app.vault.getAbstractFileByPath = (p) => files.find((f) => f.path === p) || null;
  plugin.submissions = { store: { all: async () => [{ path: "S/Sent story.md", title: "Sent story", sub: { status: "accepted", venue: "Contest X" } }, { path: "S/Story one.md", title: "Story one", sub: { status: "sent", venue: "Y" } }] } };
  const view = new T.HabitsView({ app }, plugin);
  await view.onOpen();
  const root = view.contentEl;
  // tabs: Overview is first and shows the sentences
  const tabs = [...root.querySelectorAll(".at-htab")].map((b) => b.textContent);
  assert.deepEqual(tabs, ["Overview", "Works", "Ideas"]);
  assert.match(root.textContent, /Your works: 1 draft, 1 editing and 1 finished\. 2 works have no status yet\./);
  assert.ok(root.querySelector("details.at-fold"), "sections fold");
  // folding state is remembered per section
  const chart = [...root.querySelectorAll("details.at-fold")].find((d) => d.textContent.startsWith("Words per day"));
  assert.ok(chart.open, "open by default");
  chart.open = false; chart.dispatchEvent(new window.Event("toggle"));
  assert.equal(plugin.prefs.habitsOpen.chart, false);
  view.render();
  assert.equal([...root.querySelectorAll("details.at-fold")].find((d) => d.textContent.startsWith("Words per day")).open, false, "stays closed");
  // the chart is also a table
  assert.ok(root.querySelector(".at-h-asTable table"));
  // Works tab: the board
  [...root.querySelectorAll(".at-htab")][1].click();
  assert.equal(plugin.prefs.habitsTab, "works");
  const w = root.textContent;
  assert.match(w, /Status of your works/);
  assert.match(w, /Poems · 1/); assert.match(w, /Stories · 3/); assert.match(w, /Screenplays · 1/);
  assert.match(w, /No status yet \(2\)/); assert.match(w, /Draft \(1\)/); assert.match(w, /Editing \(1\)/); assert.match(w, /Finished \(1\)/);
  assert.match(w, /3 lines/, "poems show their lines");
  assert.match(w, /~1 page · 1 scene/, "screenplays show pages and scenes");
  assert.match(w, /100 words/);
  const sent = [...root.querySelectorAll(".at-work")].find((r) => r.textContent.includes("Sent story"));
  assert.match(sent.textContent, /Mark as published/, "an accepted submission suggests published");
  assert.doesNotMatch([...root.querySelectorAll(".at-work")].find((r) => r.textContent.includes("Story one")).textContent, /Mark as/, "works with a status get no suggestion");
  // writing the status
  const written = {};
  app.fileManager = { processFrontMatter: async (f, fn) => { const o = written[f.path] = { ...(fm[f.path] || {}) }; fn(o); } };
  [...sent.querySelectorAll("button")][0].click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(written["S/Sent story.md"].status, "published");
  const sc = files.find((f) => f.path === "S/Script one.md");
  await plugin.setStatus(sc, "finished");
  assert.deepEqual([written["S/Script one.md"].status, written["S/Script one.md"].estado], ["finished", undefined], "the Spanish key is replaced");
  await plugin.setStatus(sc, null);
  assert.equal(written["S/Script one.md"].status, undefined);
  // the modal
  let picked;
  const modal = new T.StatusModal(app, "X", "draft", "finished", (s) => { picked = s; });
  modal.open();
  const opts = [...modal.contentEl.querySelectorAll(".at-status-opt")];
  assert.equal(opts.length, 5); assert.ok(opts[1].className.includes("is-active")); assert.match(opts[3].textContent, /suggested/);
  opts[2].click(); assert.equal(picked, "editing");
  const clear = new T.StatusModal(app, "X", "draft", null, (s) => { picked = s; }); clear.open();
  clear.contentEl.querySelector("button.at-ghost").click(); assert.equal(picked, null);
});
