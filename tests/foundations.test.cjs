// The shared layers every feature builds on: per-note JSON files, what the device can do, interface strings,
// and the platform switch the tests use to run a feature as it behaves on a desktop, a tablet and a phone.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { M, T, loadPlugin } = require("./support/helpers.cjs");

after(M.teardown);

/** A store of {version, path, items} records on a fresh mock vault. */
function makeStore(version = 1, folder = "") {
  const app = M.makeApp();
  const store = new T.sidecar.SidecarStore({
    adapter: app.vault.adapter, folder: () => folder, defaultFolder: ".authors-toolbox/test", version,
    empty: (path) => ({ version, path, items: [] }),
    normalize: (raw, path) => (Array.isArray(raw.items) ? { version, path, items: raw.items } : null),
    isEmpty: (r) => !r.items.length,
  });
  return { app, store, files: app.files };
}

test("sidecar files", async (t) => {
  await t.test("a record is written next to a readable name and read back", async () => {
    const { store, files } = makeStore();
    const rec = await store.load("Stories/La puerta.md");
    rec.items.push("a");
    await store.save(rec);
    const name = Object.keys(files).find((k) => k.endsWith(".json"));
    assert.match(name, /^\.authors-toolbox\/test\/la-puerta-[0-9a-f]{8}\.json$/);
    assert.equal(Object.keys(files).filter((k) => k.endsWith(".tmp")).length, 0, "no leftover temporary copy");
    store.clear();
    assert.deepEqual((await store.load("Stories/La puerta.md")).items, ["a"]);
  });

  await t.test("two notes with the same name get different files", () => {
    assert.notEqual(T.sidecar.sidecarFileName("A/Story.md"), T.sidecar.sidecarFileName("B/Story.md"));
    assert.equal(T.sidecar.sidecarFileName("A/Story.md"), T.sidecar.sidecarFileName("A/Story.md"));
  });

  await t.test("an empty record removes its file", async () => {
    const { store, files } = makeStore();
    const rec = await store.load("n.md");
    rec.items.push("x"); await store.save(rec);
    assert.equal(Object.keys(files).filter((k) => k.endsWith(".json")).length, 1);
    rec.items.length = 0; await store.save(rec);
    assert.equal(Object.keys(files).filter((k) => k.endsWith(".json")).length, 0);
  });

  await t.test("a file from a newer version is never overwritten", async () => {
    const { store, files } = makeStore(1);
    const file = store.fileOf("n.md");
    files[".authors-toolbox"] = ""; files[".authors-toolbox/test/.keep"] = "";
    files[file] = JSON.stringify({ version: 2, path: "n.md", items: ["future"], extra: true });
    const before = files[file];
    const rec = await store.load("n.md");
    assert.deepEqual(rec.items, [], "loads as empty");
    assert.ok(store.isLocked("n.md"));
    rec.items.push("mine");
    await store.save(rec);
    assert.equal(files[file], before, "the newer file is untouched");
  });

  await t.test("an unreadable file is kept as .corrupt and does not stop the plugin", async () => {
    const { store, files } = makeStore();
    const file = store.fileOf("n.md");
    files[file] = "{ not json";
    const rec = await store.load("n.md");
    assert.deepEqual(rec.items, []);
    assert.equal(files[file + ".corrupt"], "{ not json");
  });

  await t.test("a half-written file is recovered from the copy kept by the last save", async () => {
    const { store, files } = makeStore();
    const file = store.fileOf("n.md");
    files[file] = '{"version":1,"path":"n.md","items":["a","b'; // cut off while writing
    files[file + ".tmp"] = JSON.stringify({ version: 1, path: "n.md", items: ["a", "b"] });
    const rec = await store.load("n.md");
    assert.deepEqual(rec.items, ["a", "b"]);
  });

  await t.test("all() lists the records and skips what it cannot read", async () => {
    const { store, files } = makeStore();
    for (const n of ["one.md", "two.md"]) { const r = await store.load(n); r.items.push(n); await store.save(r); }
    files[".authors-toolbox/test/broken.json"] = "nope";
    files[".authors-toolbox/test/readme.txt"] = "hello";
    store.clear();
    const all = await store.all();
    assert.deepEqual(all.map((r) => r.path).sort(), ["one.md", "two.md"]);
  });

  await t.test("a renamed note keeps its record", async () => {
    const { store, files } = makeStore();
    const r = await store.load("old.md"); r.items.push("keep"); await store.save(r);
    await store.rename("old.md", "new.md");
    assert.deepEqual((await store.load("new.md")).items, ["keep"]);
    assert.equal(Object.keys(files).filter((k) => k.includes("old-")).length, 0, "old file gone");
  });

  await t.test("drafts still use it", async () => {
    const app = M.makeApp();
    const drafts = new T.revStore.DraftStore(app.vault.adapter, () => "");
    await drafts.add("n.md", "text", 1, { name: "First" });
    const fresh = new T.revStore.DraftStore(app.vault.adapter, () => "");
    assert.equal((await fresh.list("n.md")).length, 1);
    assert.ok(Object.keys(app.files).some((k) => k.startsWith(".authors-toolbox/drafts/")));
  });
});

test("what the device can do", () => {
  const full = { File: function File() {}, FileReader: function FileReader() {}, DOMParser: function DOMParser() {}, navigator: { clipboard: { writeText() {} } }, document: { createElement() {}, execCommand() {} } };
  assert.ok(T.caps.canPickFile(full) && T.caps.canCopy(full) && T.caps.canParseXml(full));
  assert.ok(!T.caps.canPickFile({}) && !T.caps.canCopy({}) && !T.caps.canParseXml({}));
  assert.ok(T.caps.canCopy({ document: { execCommand() {} } }), "older clipboard command counts");
  assert.ok(!T.caps.canPickFile({ File: full.File, FileReader: full.FileReader }), "needs a document to build the picker");
  const lines = T.caps.capabilityLines({});
  assert.match(lines[0], /^Device: /);
  assert.deepEqual(lines.slice(1), ["File picker: no", "Clipboard: no", "XML reader: no"]);
});

test("interface strings", () => {
  const { t, setLocale, registerLocale } = T.i18n;
  setLocale("en");
  assert.equal(t("tab.stats"), "Stats");
  assert.equal(t("cmd.align-mode", { label: "Centered" }), "Centered selected text");
  registerLocale("xx", { "tab.stats": "Estadísticas" });
  assert.equal(setLocale("xx-YY"), "xx", "a regional code falls back to its language");
  assert.equal(t("tab.stats"), "Estadísticas");
  assert.equal(t("tab.outline"), "Outline", "a missing key falls back to English");
  assert.equal(setLocale("zz"), "en", "an unknown language is English");
  setLocale("en");
});

test("every command has an English string, and command names are the same as before", async () => {
  const { plugin } = await loadPlugin();
  const names = plugin.cmds.map((c) => c.name);
  assert.ok(names.length > 35, `only ${names.length} commands`);
  for (const n of names) assert.doesNotMatch(n, /^cmd\.|\{/, `untranslated key or unfilled variable in "${n}"`);
  for (const must of ["Open writing panel", "Export manuscript as a document or PDF…", "Save a draft of this note…", "Screenplay: format line as Scene heading", "Center selected text"]) {
    assert.ok(names.includes(must), must);
  }
});

test("the platform switch", async () => {
  for (const kind of ["desktop", "tablet", "phone"]) {
    M.setPlatform(kind);
    assert.equal(M.Platform.isPhone, kind === "phone");
    assert.equal(M.Platform.isMobile, kind !== "desktop");
    assert.match(T.caps.deviceName(), kind === "desktop" ? /desktop$/ : new RegExp(kind + "$"));
    const { plugin } = await loadPlugin();
    assert.ok(plugin.revision, `the plugin loads as a ${kind}`);
  }
  M.setPlatform("desktop");
});
