// Loads the release bundle in a context that looks like a phone's: a plain JavaScript engine with no
// `require` of its own, no `process`, no `Buffer`. If the plugin touches anything Node-only at load time it fails here.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const M = require("./support/obsidian-mock.cjs");

after(M.teardown);

async function load() {
  const esbuild = require("esbuild");
  const res = await esbuild.build({
    absWorkingDir: path.join(__dirname, ".."), entryPoints: ["src/main.ts"], bundle: true, write: false, format: "cjs", target: "es2020",
    external: ["obsidian", "@codemirror/*", "@lezer/*"], logLevel: "silent", outfile: "main.js",
  });
  const served = [];
  const req = (name) => {
    served.push(name);
    if (name === "obsidian") return M.obsidian;
    if (/^@(codemirror|lezer)\//.test(name)) return require(name); // Obsidian provides these
    throw new Error(`the plugin asked for "${name}", which a phone does not have`);
  };
  const module = { exports: {} };
  const sandbox = { module, exports: module.exports, require: req, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Intl, URL, TextEncoder, TextDecoder,
    window: globalThis.window, document: globalThis.document, navigator: globalThis.navigator }; // the browser pieces; Node's own stay out
  vm.createContext(sandbox);
  assert.equal(vm.runInContext("typeof process + typeof Buffer + typeof __dirname", sandbox), "undefinedundefinedundefined");
  vm.runInContext(res.outputFiles[0].text, sandbox, { filename: "main.js" });
  return { exports: module.exports, served };
}

for (const kind of ["phone", "tablet", "desktop"]) {
  test(`the bundle loads and starts as a ${kind} without Node`, async () => {
    M.setPlatform(kind);
    const { exports, served } = await load();
    const Plugin = exports.default;
    assert.equal(typeof Plugin, "function", "the bundle exports the plugin class");
    assert.ok(served.every((n) => n === "obsidian" || /^@(codemirror|lezer)\//.test(n)));
    const app = M.makeApp();
    const plugin = new Plugin(app);
    await plugin.onload();
    assert.ok(plugin.cmds.length > 35, "commands are registered");
    M.setPlatform("desktop");
  });
}
