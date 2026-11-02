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
  assert.match(txt, /You write most in Terror: \d+%/);
  assert.match(txt, /Romance/); assert.match(txt, /No genre/); assert.match(txt, /1 work has no genre yet/);
  assert.match(txt, /Story/); assert.match(txt, /Poem/);
  assert.match(txt, /La Ciudad Perdida/);
  assert.match(txt, /10 days/);
  assert.equal(view.contentEl.querySelectorAll(".at-h-bar").length, 30);
  assert.match(txt, /1 sprint/);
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
