// The plugin must run on phones: no Node or Electron code may end up in the release bundle.
// This builds main.js the way `npm run build` does and looks at what it asks for at run time.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const ALLOWED = [/^obsidian$/, /^@codemirror\//, /^@lezer\//];

async function bundle() {
  const esbuild = require("esbuild");
  const { builtinModules } = require("node:module");
  const res = await esbuild.build({
    absWorkingDir: ROOT, entryPoints: ["src/main.ts"], bundle: true, write: false, metafile: true, format: "cjs", target: "es2020",
    external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules], logLevel: "silent", outfile: "main.js",
  });
  return res;
}

test("the release bundle only asks for Obsidian and the editor", async () => {
  const res = await bundle();
  const asked = new Set();
  for (const out of Object.values(res.metafile.outputs)) for (const i of out.imports) if (i.external) asked.add(i.path);
  const bad = [...asked].filter((p) => !ALLOWED.some((re) => re.test(p)));
  assert.deepEqual(bad, [], `Node or Electron modules in the bundle (they do not exist on mobile): ${bad.join(", ")}`);
});

test("the bundle has no Node-only globals", async () => {
  const res = await bundle();
  const code = res.outputFiles[0].text;
  for (const [what, re] of [["process.", /\bprocess\.(env|platform|cwd|versions|nextTick)\b/], ["Buffer", /\bBuffer\.(from|alloc|concat)\b/], ["__dirname", /\b__dirname\b/], ["require(\"fs\")", /require\(["'](node:)?(fs|path|os|child_process)["']\)/]]) {
    assert.doesNotMatch(code, re, `${what} found in the bundle`);
  }
});
