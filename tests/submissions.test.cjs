// Submissions and contests: dates, contest notes, the preflight rules, the pipeline, CSV import,
// the calendar file, and the flow from a story to an exported, logged submission.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, loadPlugin, openNote, tick } = require("./support/helpers.cjs");

after(M.teardown);
const S = T.subs;

const contest = (o = {}) => ({ path: "Contests/Prize.md", name: "Prize", languages: [], ...o });
const input = (o = {}) => ({ words: 4812, lang: "en", text: "", identities: [], layout: "contest", font: "times", spacing: 2, page: "letter", today: "2026-10-20", ...o });
const row = (rows, id) => rows.filter((r) => r.id === id);

test("dates", () => {
  assert.equal(S.parseDay("2026-11-30"), "2026-11-30");
  assert.equal(S.parseDay("2026-02-30"), null, "no such day");
  assert.equal(S.parseDay("soon"), null);
  assert.equal(S.daysBetween("2026-10-20", "2026-11-01"), 12);
  assert.equal(S.daysBetween("2026-03-01", "2026-02-28"), -1);
  assert.equal(S.addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(S.addYears("2024-02-29", 1), "2025-02-28", "29 February in a year without one");
  assert.equal(S.addYears("2024-02-29", 4), "2028-02-29");
  assert.equal(S.shortDay("2026-11-30", "2026-10-20"), "30 Nov");
  assert.equal(S.shortDay("2027-01-05", "2026-10-20"), "5 Jan 2027");
});

test("yearly contests roll forward, month ends included", () => {
  const c = contest({ deadline: "2025-01-31", opens: "2024-11-30", recurs: "yearly" });
  const r = S.rollContest(c, "2026-03-01");
  assert.equal(r.deadline, "2027-01-31");
  assert.equal(r.opens, "2026-11-30", "opens moves by the same number of years");
  assert.equal(S.rollContest(contest({ deadline: "2024-02-29", recurs: "yearly" }), "2026-01-01").deadline, "2026-02-28");
  assert.equal(S.rollContest(contest({ deadline: "2026-12-01", recurs: "yearly" }), "2026-10-20").deadline, "2026-12-01", "not passed yet");
  assert.equal(S.rollContest(contest({ deadline: "2025-01-31" }), "2026-03-01").deadline, "2025-01-31", "one-off contests stay");
  assert.equal(S.rollContest(contest({ deadline: "2026-10-20", recurs: "yearly" }), "2026-10-20").deadline, "2026-10-20", "today is still open");
});

test("status changes", () => {
  const s = { id: "a", venue: "V", status: "planned" };
  const sent = S.withStatus(s, "sent", "2026-10-20");
  assert.equal(sent.sent, "2026-10-20");
  const ok = S.withStatus(sent, "accepted", "2026-11-01");
  assert.equal(ok.decided, "2026-11-01");
  assert.equal(S.withStatus(ok, "accepted", "2026-12-01").decided, "2026-11-01", "an existing day is kept");
  assert.equal(S.withStatus(ok, "sent", "2026-12-01").decided, undefined, "back to sent clears the answer");
  assert.equal(S.withStatus(sent, "no reply", "2026-12-01").decided, undefined);
  assert.ok(S.isOut(sent) && S.isDecided(ok) && !S.isDecided(sent));
});

test("a contest note is read with what it has, and a wrong value is ignored", () => {
  const c = S.parseContest("C/A.md", "A", { word_max: "5,000", word_min: 1000, languages: "Spanish, English", anonymous: "yes", fee: "12,50", deadline: "2026-12-01", opens: "soon", font: "Times New Roman", spacing: "double", page_size: "A4", simultaneous: "no", recurs: "yearly" });
  assert.deepEqual([c.wordMax, c.wordMin, c.languages, c.anonymous, c.fee, c.deadline, c.opens, c.font, c.spacing, c.page, c.simultaneous, c.recurs],
    [5000, 1000, ["es", "en"], true, 12.5, "2026-12-01", undefined, "times", 2, "a4", false, "yearly"]);
  const bare = S.parseContest("C/B.md", "B", {});
  assert.deepEqual([bare.name, bare.languages, bare.deadline, bare.wordMax], ["B", [], undefined, undefined], "a note without properties still works");
  assert.equal(S.parseContest("C/C.md", "C", { title: "Premio Grande" }).name, "Premio Grande");
  assert.equal(S.parseNum("1.500"), 1500); assert.equal(S.parseNum("12.50"), 12.5); assert.equal(S.parseNum("free"), undefined);
});

test("preflight: length", () => {
  const c = contest({ wordMin: 1000, wordMax: 5000 });
  assert.match(row(S.preflight(c, input({ words: 4812 })), "words")[0].text, /4,812 of 5,000/);
  const over = row(S.preflight(c, input({ words: 5230 })), "words")[0];
  assert.equal(over.level, "fail"); assert.match(over.text, /230 over the limit of 5,000/);
  const under = row(S.preflight(c, input({ words: 800 })), "words")[0];
  assert.equal(under.level, "fail"); assert.match(under.text, /200 under the minimum/);
  assert.equal(row(S.preflight(contest(), input()), "words").length, 0, "no limits, no row");
});

test("preflight: anonymity finds a name hidden in a middle paragraph", () => {
  const c = contest({ anonymous: true });
  const text = "El faro\n\nPrimera parte.\n\nDijo Autora de Prueba, sin querer, en voz baja.\n\nFin.";
  const bad = row(S.preflight(c, input({ text, identities: ["Autora de Prueba", "correo@example.com"] })), "anonymity");
  assert.equal(bad[0].level, "fail"); assert.match(bad[0].text, /“Autora de Prueba” appears once/);
  assert.equal(row(S.preflight(c, input({ text: "AUTORA DE PRUEBA", identities: ["Autora de Prueba"] })), "anonymity")[0].level, "fail", "case ignored");
  assert.equal(row(S.preflight(c, input({ text: "Lo escribió Ángela.", identities: ["Angela Ruiz", "Ángela"] })), "anonymity")[0].level, "fail", "accents ignored");
  assert.equal(row(S.preflight(c, input({ text: "una banana madura", identities: ["Ana"] })), "anonymity")[0].level, "pass", "whole words only");
  const clean = row(S.preflight(c, input({ text: "Nada que ver.", identities: ["Autora de Prueba"] })), "anonymity");
  assert.equal(clean[0].level, "pass");
  const props = row(S.preflight(c, input({ text: "Nada.", props: "author: Autora de Prueba", identities: ["Autora de Prueba"] })), "anonymity")[0];
  assert.equal(props.level, "warn"); assert.match(props.text, /properties/);
  assert.equal(row(S.preflight(c, input({ text: "x", identities: [] })), "anonymity")[0].level, "warn", "no name set: say so");
  const wrongLayout = row(S.preflight(c, input({ layout: "manuscript", identities: ["Autora de Prueba"] })), "anonymity").find((r) => r.fix);
  assert.deepEqual(wrongLayout.fix, { layout: "contest" });
  assert.equal(row(S.preflight(contest({ anonymous: false }), input({ text: "Autora de Prueba", identities: ["Autora de Prueba"] })), "anonymity").length, 0, "not anonymous: not checked");
});

test("preflight: language, layout, dates", () => {
  assert.equal(row(S.preflight(contest({ languages: ["es"] }), input({ lang: "en" })), "language")[0].level, "fail");
  assert.equal(row(S.preflight(contest({ languages: ["es", "en"] }), input({ lang: "en" })), "language")[0].level, "pass");
  const lay = row(S.preflight(contest({ font: "courier", spacing: 1.5, page: "a4" }), input()), "layout")[0];
  assert.equal(lay.level, "warn"); assert.deepEqual(lay.fix, { font: "courier", spacing: 1.5, page: "a4" });
  assert.equal(row(S.preflight(contest({ font: "times" }), input()), "layout")[0].level, "pass");
  const d = (deadline) => row(S.preflight(contest({ deadline }), input()), "deadline")[0];
  assert.equal(d("2026-10-01").level, "fail"); assert.match(d("2026-10-01").text, /passed 19 days ago/);
  assert.equal(d("2026-10-24").level, "warn"); assert.match(d("2026-10-24").text, /in 4 days/);
  assert.equal(d("2026-10-20").level, "warn"); assert.match(d("2026-10-20").text, /today/);
  assert.equal(d("2026-12-01").level, "pass");
  assert.equal(row(S.preflight(contest({ opens: "2026-11-01" }), input()), "opens")[0].level, "warn");
  assert.equal(S.worst([{ level: "pass" }, { level: "warn" }]), "warn");
  assert.equal(S.worst([{ level: "pass" }, { level: "fail" }, { level: "warn" }]), "fail");
});

test("upcoming and next deadline", () => {
  const cs = [contest({ name: "A", deadline: "2026-10-25" }), contest({ name: "B", deadline: "2026-12-30" }), contest({ name: "C", deadline: "2026-10-01" }), contest({ name: "D", opens: "2026-10-30", deadline: "2027-02-01" })];
  const up = S.upcoming(cs, "2026-10-20", 14);
  assert.deepEqual(up.map((u) => u.contest.name + ":" + u.kind), ["A:deadline", "D:opens"]);
  assert.deepEqual(S.nextDeadline(cs, "2026-10-20").contest.name, "A");
  assert.equal(S.nextDeadline([contest({ deadline: "2020-01-01" })], "2026-10-20"), null);
  assert.deepEqual([S.inDays(0), S.inDays(1), S.inDays(9)], ["today", "tomorrow", "in 9 days"]);
});

test("pipeline, usual wait, warnings and totals", () => {
  const e = (title, sub) => ({ path: title + ".md", title, sub: { id: title + sub.venue, ...sub } });
  const entries = [
    e("Faro", { venue: "Prize", venuePath: "P.md", status: "accepted", sent: "2026-01-01", decided: "2026-02-01", fee: 10 }),
    e("Faro", { venue: "Prize", venuePath: "P.md", status: "declined", sent: "2026-03-01", decided: "2026-03-11" }),
    e("Faro", { venue: "Prize", venuePath: "P.md", status: "sent", sent: "2026-10-10", fee: 5 }),
    e("Faro", { venue: "Review", venuePath: "R.md", status: "sent", sent: "2026-10-01" }),
    e("Puerta", { venue: "Review", venuePath: "R.md", status: "planned", sent: "2026-11-01" }),
    e("Puerta", { venue: "Zine", status: "withdrawn", sent: "2025-05-05", decided: "2025-06-01" }),
  ];
  const usual = S.usualWait(entries);
  assert.equal(usual.get("P.md"), 10, "median of 31 and 10 days (the lower middle)");
  const p = S.pipeline(entries, "2026-10-20");
  assert.equal(p.planned.length, 1);
  assert.deepEqual(p.waiting.map((w) => [w.sub.venue, w.days, w.usual]), [["Review", 19, undefined], ["Prize", 10, 10]]);
  assert.equal(p.decided.length, 3);
  const w = S.storyWarnings(entries, (v) => (v === "R.md" ? false : undefined));
  assert.ok(w.some((x) => /Accepted by Prize, but still out at Prize, Review/.test(x.text) || /Accepted by Prize, but still out at/.test(x.text)));
  assert.ok(w.some((x) => /Review does not allow simultaneous submissions/.test(x.text)));
  const t = S.totals(entries);
  assert.deepEqual(t.all, { sent: 5, accepted: 1, declined: 1, fees: 15 }, "planned entries count for nothing");
  assert.deepEqual(t.byYear.get("2025"), { sent: 1, accepted: 0, declined: 0, fees: 0 });
  assert.equal(t.byYear.get("2026").sent, 4);
});

test("CSV import", () => {
  const csv = '﻿Nombre;Fecha límite;Palabras máximas;Idiomas;Anónimo;Tarifa;Web;Notas\r\n"Premio ""Faro"""; 2026-12-01;5.000;es, en;sí;10,50;https://example.org;x\r\n;2026-01-01;1;;;;;\r\nOtro;31/12/2026;;;;;;\r\n';
  const r = S.contestsFromCsv(csv);
  assert.equal(r.contests.length, 2); assert.equal(r.skipped, 1); assert.deepEqual(r.unknown, ["Notas"]);
  assert.deepEqual(r.contests[0], { name: 'Premio "Faro"', deadline: "2026-12-01", word_max: 5000, languages: ["es", "en"], anonymous: true, fee: 10.5, url: "https://example.org" });
  assert.deepEqual(r.contests[1], { name: "Otro" }, "a date in another format is left out, not guessed");
  const quoted = S.parseCsv('a,b\n"x, y","line\nbreak"\n');
  assert.deepEqual(quoted, [["a", "b"], ["x, y", "line\nbreak"]]);
  assert.deepEqual(S.contestsFromCsv("name\n").contests, []);
  assert.equal(S.contestsFromCsv("name,deadline\nA,2026-12-01").contests[0].deadline, "2026-12-01");
});

test("contest notes", () => {
  const text = S.contestNote({ name: "Premio", deadline: "2026-12-01", word_max: 5000, languages: ["es", "en"], anonymous: true, url: "https://x.org/a?b=c#d", theme: "Mar: la costa" });
  assert.match(text, /^---\ntype: contest\ndeadline: 2026-12-01\n/);
  assert.match(text, /word_max: 5000\nlanguages: \[es, en\]\nanonymous: true\nurl: "https:\/\/x\.org\/a\?b=c#d"\ntheme: "Mar: la costa"\n---/);
  assert.match(S.contestNote({ name: "X" }, true), /\nfee:\n/, "a blank note lists every property");
  assert.doesNotMatch(S.contestNote({ name: "X" }), /\nfee:/);
  assert.equal(S.contestFileName('A/B: "C"?'), "A B C");
});

test("calendar file", () => {
  const ics = S.buildIcs([contest({ name: "Premio, \"Faro\"; grande", deadline: "2026-12-31", opens: "2026-11-01", url: "https://example.org" }), contest({ name: "Old", deadline: "2020-01-01" })], "2026-10-20T10:00:00.000Z", "2026-10-20");
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2, "deadline and opening; the past one is left out");
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(ics, /SUMMARY:Deadline: Premio\\, "Faro"\\; grande/);
  for (const line of ics.split("\r\n")) assert.ok(line.length <= 75, line);
  assert.equal(new Set(ics.match(/UID:[^\r]+/g)).size, 2, "unique ids");
});

/* ---------- inside the plugin ---------- */

// a deadline a month from now, so the tests do not depend on the day they run
const inAMonth = (() => { const d = new Date(Date.now() + 30 * 86400000); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
const CONTEST = `---\ntype: contest\ndeadline: ${inAMonth}\nword_max: 5000\nanonymous: true\nlanguages: es\n---\n## Rules\n`;
const STORY = "---\ntype: story\nauthor: Autora de Prueba\nstatus: final\n---\n# El faro\n\nUn cuento corto sobre el mar.\n\nLa luz giraba sin descanso sobre las rocas.\n";

async function setup() {
  const { app, plugin } = await loadPlugin();
  app.files["Contests/Prize.md"] = CONTEST;
  app.files["Contests/Bare.md"] = "---\ntype: contest\n---\n";
  plugin.submissions.invalidate(); // Obsidian does this itself when a note changes
  app.files["Notes/Not a contest.md"] = "---\ntype: story\n---\n";
  app.files["Stories/El faro.md"] = STORY;
  return { app, plugin };
}

test("contest notes are found anywhere, and others are not", async () => {
  const { plugin } = await setup();
  const names = plugin.contests().map((c) => c.name);
  assert.deepEqual(names, ["Prize", "Bare"], "soonest deadline first, none last");
  assert.equal(plugin.submissions.contestAt("Contests/Prize.md").wordMax, 5000);
});

test("new contest notes and a CSV import write notes and skip existing ones", async () => {
  const { app, plugin } = await setup();
  const f = await plugin.submissions.createContest({ name: "Nuevo premio", deadline: "2027-01-15", word_max: 3000 });
  assert.equal(f.path, "Contests/Nuevo premio.md");
  assert.match(app.files[f.path], /^---\ntype: contest\ndeadline: 2027-01-15\n/); assert.match(app.files[f.path], /\nword_max: 3000\n/);
  assert.equal(plugin.contests().length, 3);
  const r = await plugin.submissions.importContests(T.subs.contestsFromCsv("name,deadline\nPrize,2027-01-01\nNew one,2027-02-02").contests);
  assert.deepEqual(r, { created: 1, skipped: 1 });
  assert.equal(app.files["Contests/Prize.md"], CONTEST, "an existing note is never overwritten");
});

test("submissions are kept per story, survive a rename and a renamed contest", async () => {
  const { app, plugin } = await setup();
  const st = plugin.submissions.store;
  const a = await st.add("Stories/El faro.md", { venue: "Prize", venuePath: "Contests/Prize.md", status: "sent", sent: "2026-10-01" });
  await st.add("Stories/El faro.md", { venue: "Zine", status: "planned", sent: "2026-11-01" });
  assert.ok(Object.keys(app.files).some((k) => k.startsWith(".authors-toolbox/submissions/el-faro-")));
  assert.equal((await st.latest("Stories/El faro.md")).venue, "Zine");
  await plugin.submissions.setStatus("Stories/El faro.md", a, "accepted");
  const got = (await st.list("Stories/El faro.md")).find((x) => x.id === a.id);
  assert.equal(got.status, "accepted"); assert.equal(got.decided, plugin.submissions.today());
  // the story is renamed
  app.files["Stories/El faro azul.md"] = STORY; delete app.files["Stories/El faro.md"];
  await plugin.submissions.rename("Stories/El faro.md", "Stories/El faro azul.md");
  assert.equal((await st.list("Stories/El faro azul.md")).length, 2);
  assert.equal((await st.list("Stories/El faro.md")).length, 0);
  // the contest note is renamed
  app.files["Contests/Grand Prize.md"] = CONTEST; delete app.files["Contests/Prize.md"]; plugin.submissions.invalidate();
  await plugin.submissions.rename("Contests/Prize.md", "Contests/Grand Prize.md");
  const after = (await st.list("Stories/El faro azul.md")).find((x) => x.id === a.id);
  assert.deepEqual([after.venuePath, after.venue], ["Contests/Grand Prize.md", "Grand Prize"]);
  const all = await st.all();
  assert.equal(all.length, 2); assert.equal(all[0].title, "El faro azul");
});

test("a damaged or edited record does not break the page's data", async () => {
  const { app, plugin } = await setup();
  const st = plugin.submissions.store;
  await st.add("Stories/El faro.md", { venue: "Prize", status: "sent" });
  const file = Object.keys(app.files).find((k) => k.startsWith(".authors-toolbox/submissions/") && k.endsWith(".json"));
  app.files[file] = JSON.stringify({ version: 1, path: "Stories/El faro.md", items: [{ id: "x", venue: "Ok", status: "weird" }, { nonsense: true }, null] });
  plugin.submissions.forget();
  const items = await st.list("Stories/El faro.md");
  assert.equal(items.length, 1); assert.equal(items[0].status, "planned", "an unknown status becomes planned");
});

test("the status bar and the opening notice", async () => {
  const { app, plugin } = await setup();
  plugin.prefs.noticeDays = 3650;
  const sb = plugin.submissions;
  sb.updateStatus();
  assert.match(sb.nextEl.textContent, /^Next: Prize, in \d+ days$|^$/);
  // a deadline in a week
  const d = new Date(Date.now() + 5 * 86400000); const p = (n) => String(n).padStart(2, "0");
  app.files["Contests/Soon.md"] = `---\ntype: contest\ndeadline: ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}\n---\n`;
  sb.invalidate(); sb.updateStatus();
  assert.equal(sb.nextEl.textContent, "Next: Soon, in 5 days");
  M.log.length = 0;
  plugin.prefs.noticeDay = "";
  sb.startupNotice();
  const note = M.log.filter((l) => l.startsWith("NOTICE: Contest deadlines coming up")).pop();
  assert.match(note, /• Soon: deadline in 5 days/);
  assert.equal(plugin.prefs.noticeDay, sb.today());
  M.log.length = 0;
  sb.startupNotice();
  assert.equal(M.log.filter((l) => l.includes("deadlines coming up")).length, 0, "once a day");
  plugin.prefs.noticeDay = ""; plugin.prefs.noticeDays = 0; sb.startupNotice();
  assert.equal(M.log.filter((l) => l.includes("deadlines coming up")).length, 0, "0 turns it off");
  plugin.prefs.showNextDeadline = false; sb.updateStatus();
  assert.equal(sb.nextEl.textContent, "");
});

test("export for a contest checks, applies the layout, exports, keeps a draft and offers to log", async () => {
  const { app, plugin } = await setup();
  plugin.prefs.authorName = "Autora de Prueba";
  plugin.prefs.exportPseudonym = "La Navegante";
  plugin.prefs.exportFormats = "docx,pdf";
  plugin.prefs.exportLayout = "manuscript";
  const file = M.file("Stories/El faro.md");
  await openNote(app, plugin, file.path, STORY);
  await plugin.exportManuscript(file, "Contests/Prize.md");
  const modal = M.Modal.last;
  assert.ok(modal instanceof T.ExportManuscriptModal, "the export window opened");
  const text = modal.checksEl.textContent;
  assert.match(text, /words/); assert.match(text, /contest layout/i); assert.match(text, /Written in Spanish|accepts Spanish/);
  // the name is in the story's properties: not printed, but worth a warning
  assert.match(text, /properties/);

  await modal.exportForContest();
  await tick(50);
  assert.equal(plugin.prefs.exportLayout, "contest", "an anonymous contest switches to the anonymous layout");
  const out = Object.keys(app.files).filter((k) => k.startsWith("Stories/Exports/") && !k.endsWith(".keep"));
  assert.deepEqual(out.sort(), ["Stories/Exports/El faro - Prize.docx", "Stories/Exports/El faro - Prize.pdf"]);
  const drafts = await plugin.revision.store.list("Stories/El faro.md");
  assert.equal(drafts.length, 1); assert.match(drafts[0].name, /^Sent to Prize, /); assert.equal(drafts[0].text, STORY);
  // the log window opens with everything filled in
  const log = M.Modal.last;
  assert.notEqual(log, modal);
  assert.match(log.titleEl.textContent, /Add a submission/);
  const btn = [...log.contentEl.querySelectorAll("button")].find((b) => b.textContent === "Add");
  btn.click(); await tick(50);
  const [sub] = await plugin.submissions.store.list("Stories/El faro.md");
  assert.deepEqual([sub.venue, sub.venuePath, sub.status, sub.draftId, sub.sent], ["Prize", "Contests/Prize.md", "sent", drafts[0].id, plugin.submissions.today()]);
  assert.equal(sub.files.length, 2);
  // the Revise tab knows what was sent
  assert.equal(plugin.submissions.latestFor("Stories/El faro.md").venue, "Prize");
});

test("export for a contest asks before exporting when a check fails", async () => {
  const { app, plugin } = await setup();
  app.files["Contests/Tiny.md"] = "---\ntype: contest\nword_max: 5\n---\n"; plugin.submissions.invalidate();
  plugin.prefs.exportFormats = "txt";
  const file = M.file("Stories/El faro.md");
  await openNote(app, plugin, file.path, STORY);
  await plugin.exportManuscript(file, "Contests/Tiny.md");
  const modal = M.Modal.last;
  assert.match(modal.checksEl.textContent, /over the limit of 5/);
  await modal.exportForContest();
  const ask = M.Modal.last;
  assert.notEqual(ask, modal);
  assert.match(ask.titleEl.textContent, /Some checks fail/);
  assert.ok(!Object.keys(app.files).some((k) => k.startsWith("Stories/Exports/")), "nothing written yet");
  [...ask.contentEl.querySelectorAll("button")].find((b) => b.textContent === "Export anyway").click();
  await tick(80);
  assert.ok(Object.keys(app.files).some((k) => k === "Stories/Exports/El faro - Tiny.txt"));
});

test("calendar and spreadsheet files are written into the contests folder", async () => {
  const { app, plugin } = await setup();
  assert.equal(await plugin.submissions.exportIcs(), "Contests/Contest deadlines.ics");
  assert.match(app.files["Contests/Contest deadlines.ics"], /SUMMARY:Deadline: Prize/);
  await plugin.submissions.store.add("Stories/El faro.md", { venue: "Prize", status: "sent", sent: "2026-10-01", fee: 10 });
  assert.equal(await plugin.submissions.exportCsv(), "Contests/Submissions.csv");
  assert.match(app.files["Contests/Submissions.csv"], /^story,venue,status,sent,decided,fee,notes\nEl faro,Prize,sent,2026-10-01,,10,\n$/);
});

test("the Submissions page draws on a phone-sized pane", async () => {
  const { app, plugin } = await setup();
  M.setPlatform("phone");
  await plugin.submissions.store.add("Stories/El faro.md", { venue: "Prize", venuePath: "Contests/Prize.md", status: "sent", sent: "2026-10-01" });
  const leaf = app.workspace.getRightLeaf(); await leaf.setViewState({ type: "authors-toolbox-submissions" });
  const view = leaf.view;
  await tick(50);
  const text = view.contentEl.textContent;
  for (const w of ["Submissions", "Upcoming", "Pipeline", "El faro → Prize", "Out now"]) assert.match(text, new RegExp(w));
  M.setPlatform("desktop");
});

test("the contest list is scanned once, until a contest note changes", async () => {
  const { app, plugin } = await setup();
  const sb = plugin.submissions;
  const fire = (ev, ...args) => (app.events[ev] || []).forEach((f) => f(...args));
  let scans = 0;
  const scan = app.vault.getMarkdownFiles;
  app.vault.getMarkdownFiles = () => { scans++; return scan(); };
  sb.contests(); sb.contests(); sb.updateStatus();
  assert.equal(scans, 1, "one scan serves every lookup");

  app.files["Stories/x.md"] = "---\ntype: story\n---\n";
  fire("changed", M.file("Stories/x.md"), "", { frontmatter: { type: "story" } });
  sb.contests();
  assert.equal(scans, 1, "an ordinary note changing does not rescan");

  app.files["Contests/New.md"] = "---\ntype: contest\ndeadline: 2099-01-01\n---\n";
  fire("changed", M.file("Contests/New.md"), "", { frontmatter: { type: "contest", deadline: "2099-01-01" } });
  assert.ok(sb.contests().some((c) => c.name === "New"), "a new contest note is found");
  assert.equal(scans, 2);

  app.files["Contests/New.md"] = "---\ntype: note\n---\n";
  fire("changed", M.file("Contests/New.md"), "", { frontmatter: { type: "note" } });
  assert.ok(!sb.contests().some((c) => c.name === "New"), "a note that stops being a contest leaves the list");

  delete app.files["Contests/Prize.md"];
  fire("deleted", M.file("Contests/Prize.md"));
  assert.ok(!sb.contests().some((c) => c.name === "Prize"), "a deleted contest leaves the list");
  assert.equal(sb.nextEl.textContent === "" || !/Prize/.test(sb.nextEl.textContent), true, "and the status bar follows");
});
