// Bundles entry.js (the scenes) with the plugin's real sources for the browser. Run from this folder: `node build.mjs`.
import esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
await esbuild.build({
  absWorkingDir: here,
  entryPoints: ["entry.js"], bundle: true, format: "iife", outfile: "out/studio.js", target: "es2020",
  // Obsidian is replaced by shim.js; CodeMirror comes from the plugin's own copy so there is only one.
  alias: {
    obsidian: path.join(here, "shim.js"),
    "@codemirror/state": path.join(root, "node_modules/@codemirror/state"),
    "@codemirror/view": path.join(root, "node_modules/@codemirror/view"),
  },
  loader: { ".md": "text" }, logLevel: "warning", sourcemap: "inline",
});
