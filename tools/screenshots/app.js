// A minimal Obsidian-like app (vault, metadata, workspace, editor) for rendering screenshots.
import { EditorState, StateField, RangeSetBuilder } from "@codemirror/state";
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap, drawSelection } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting, HighlightStyle, syntaxTree } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { MarkdownView, TFile, TFolder, editorLivePreviewField, editorInfoField } from "obsidian";

/* ---------- tiny YAML for front matter ---------- */
export function parseFM(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!m) return {};
  const o = {}; let key = null;
  for (const l of m[1].split("\n")) {
    const li = /^\s+-\s+(.*)$/.exec(l);
    if (li && key) { (Array.isArray(o[key]) ? o[key] : (o[key] = [])).push(unq(li[1])); continue; }
    const k = /^([\w_\-À-ɏ]+):\s*(.*)$/.exec(l);
    if (!k) continue;
    key = k[1]; const v = k[2].trim();
    if (!v) { o[key] = []; continue; }
    if (/^\[.*\]$/.test(v)) o[key] = v.slice(1, -1).split(",").map((x) => unq(x.trim())).filter(Boolean);
    else if (/^-?\d+(\.\d+)?$/.test(v)) o[key] = Number(v);
    else o[key] = unq(v);
  }
  return o;
}
const unq = (s) => s.replace(/^["']|["']$/g, "");
function dumpFM(fm) {
  return Object.entries(fm).map(([k, v]) => Array.isArray(v) ? `${k}:\n${v.map((x) => `  - ${x}`).join("\n")}` : `${k}: ${v}`).join("\n");
}

/* ---------- live-preview look for the editor ---------- */
const hl = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.9em", fontWeight: "700" },
  { tag: t.heading2, fontSize: "1.45em", fontWeight: "650" },
  { tag: t.heading3, fontSize: "1.2em", fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.quote, color: "var(--text-muted)" },
]);
class PropsWidget extends WidgetType {
  constructor(fm) { super(); this.fm = fm; }
  eq(o) { return JSON.stringify(o.fm) === JSON.stringify(this.fm); }
  toDOM() {
    const d = document.createElement("div"); d.className = "metadata-container";
    d.createDiv({ cls: "metadata-title", text: "Properties" });
    for (const [k, v] of Object.entries(this.fm)) {
      const r = d.createDiv("metadata-property");
      r.createDiv({ cls: "metadata-key", text: k });
      const val = r.createDiv("metadata-value");
      for (const x of Array.isArray(v) ? v : [v]) val.createSpan({ cls: Array.isArray(v) ? "metadata-pill" : "", text: String(x) });
    }
    return d;
  }
}
const propsField = StateField.define({
  create: (s) => props(s), update: (v, tr) => (tr.docChanged ? props(tr.state) : v), provide: (f) => EditorView.decorations.from(f),
});
function props(state) {
  const text = state.doc.toString();
  const m = /^---\n[\s\S]*?\n---\n?/.exec(text);
  if (!m || window.__showFM) return Decoration.none;
  return Decoration.set([Decoration.replace({ widget: new PropsWidget(parseFM(text)), block: true }).range(0, m[0].length - 1)]);
}
const hideMarks = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v); }
  update(u) { if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = this.build(u.view); }
  build(view) {
    const b = []; const head = view.state.doc.lineAt(view.state.selection.main.head).number;
    syntaxTree(view.state).iterate({ enter: (n) => {
      const line = view.state.doc.lineAt(n.from).number;
      if (line === head) return;
      if (n.name === "HeaderMark") b.push(Decoration.replace({}).range(n.from, Math.min(n.to + 1, view.state.doc.lineAt(n.from).to)));
      if (n.name === "EmphasisMark") b.push(Decoration.replace({}).range(n.from, n.to));
      if (/^ATXHeading(\d)/.test(n.name)) { const l = view.state.doc.lineAt(n.from); b.push(Decoration.line({ class: "HyperMD-header HyperMD-header-" + n.name.slice(-1) }).range(l.from)); }
    } });
    b.sort((x, y) => x.from - y.from || (x.value.startSide ?? 0) - (y.value.startSide ?? 0));
    try { return Decoration.set(b, true); } catch { return Decoration.none; }
  }
}, { decorations: (v) => v.decorations });

/* ---------- the app ---------- */
export function makeApp() {
  const files = {};
  const app = { files, extensions: [], postProcessors: [], commands: [] };
  const handlers = {};
  const fire = (ev, ...a) => (handlers[ev] || []).forEach((f) => f(...a));

  let memo = null;
  const tree = () => {
    const sig = Object.keys(files).sort().join("|");
    if (memo && memo.sig === sig) return memo.t;
    memo = { sig, t: build() };
    return memo.t;
  };
  const build = () => {
    const root = new TFolder("", null); const by = { "": root };
    const ensure = (p) => { if (by[p]) return by[p]; const parent = ensure(p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ""); const f = new TFolder(p, parent); parent.children.push(f); by[p] = f; return f; };
    for (const p of Object.keys(files).sort()) {
      if (p.endsWith("/.keep")) { ensure(p.slice(0, -6)); continue; }
      if (p.startsWith(".")) continue;
      const parent = ensure(p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
      const f = new TFile(p, parent); f.stat.mtime = (window.__mtimes || {})[p] ?? Date.now();
      parent.children.push(f); by[p] = f;
    }
    return { root, by };
  };
  app.vault = {
    adapter: {
      exists: async (p) => p in files || Object.keys(files).some((k) => k.startsWith(p + "/")),
      read: async (p) => files[p], write: async (p, t) => { files[p] = t; }, mkdir: async (p) => { files[p + "/.keep"] = ""; }, remove: async (p) => { delete files[p]; },
      rename: async (a, b) => { files[b] = files[a]; delete files[a]; },
      list: async (dir) => ({ files: Object.keys(files).filter((k) => k.startsWith(dir + "/") && !k.slice(dir.length + 1).includes("/") && !k.endsWith("/.keep")), folders: [] }),
    },
    on() {}, configDir: ".obsidian",
    getRoot: () => tree().root,
    getAbstractFileByPath: (p) => tree().by[normalize(p)] ?? null,
    getFiles: () => Object.values(tree().by).filter((f) => f instanceof TFile),
    getMarkdownFiles: () => app.vault.getFiles().filter((f) => f.extension === "md"),
    read: async (f) => files[f.path], cachedRead: async (f) => files[f.path],
    modify: async (f, t) => { files[f.path] = t; }, process: async (f, fn) => { files[f.path] = fn(files[f.path]); return files[f.path]; },
    create: async (p, t) => { files[p] = t; return tree().by[p]; }, createFolder: async (p) => { files[p + "/.keep"] = ""; },
    createBinary: async (p, b) => { files[p] = new Uint8Array(b); return tree().by[p]; }, modifyBinary: async (f, b) => { files[f.path] = new Uint8Array(b); },
  };
  const normalize = (p) => p.replace(/^\/|\/$/g, "");
  app.metadataCache = {
    on() {},
    get resolvedLinks() {
      const out = {}; const md = app.vault.getFiles().filter((f) => f.extension === "md");
      for (const f of md) {
        const t = files[f.path]; if (typeof t !== "string") continue;
        for (const m of t.matchAll(/\[\[([^\]|#]+)/g)) { const d = md.find((x) => x.basename === m[1]); if (d) (out[f.path] = out[f.path] || {})[d.path] = 1; }
      }
      return out;
    },
    getFileCache: (f) => { const text = app.workspace.editorText(f.path) ?? files[f.path]; return typeof text === "string" ? { frontmatter: parseFM(text) } : null; },
    getFirstLinkpathDest: (l) => app.vault.getFiles().find((f) => f.basename === l || f.path === l) ?? null,
    fileToLinktext: (f) => f.basename,
  };
  app.fileManager = {
    processFrontMatter: async (file, fn) => {
      const text = app.workspace.editorText(file.path) ?? files[file.path];
      const fm = parseFM(text); fn(fm);
      const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
      const nt = "---\n" + dumpFM(fm) + "\n---\n" + body;
      files[file.path] = nt;
      const v = app.workspace.views.find((x) => x.file?.path === file.path);
      if (v) v.cm.dispatch({ changes: { from: 0, to: v.cm.state.doc.length, insert: nt } });
    },
    getAvailablePathForAttachment: async (n) => "Attachments/" + n,
  };

  const leaves = [];
  app.workspace = {
    updateOptions() {},
    factories: {}, leaves, views: [], active: null,
    on: (ev, f) => { (handlers[ev] = handlers[ev] || []).push(f); return {}; },
    onLayoutReady: (cb) => { app.ready = cb; },
    getLeavesOfType: (t) => leaves.filter((l) => l.type === t),
    getRightLeaf: () => makeLeaf(".sidebar-content"),
    getLeaf: () => makeLeaf(".main-content"),
    revealLeaf: async () => {}, setActiveLeaf() {},
    getActiveViewOfType: () => app.workspace.active,
    getActiveFile: () => app.workspace.active?.file ?? null,
    editorText: (p) => { const v = app.workspace.views.find((x) => x.file?.path === p); return v ? v.cm.state.doc.toString() : null; },
    rightSplit: { collapse() {}, expand() {} },
    trigger: fire,
  };
  function makeLeaf(host) {
    const leaf = {
      app, type: null, view: null,
      async setViewState(s) {
        this.type = s.type;
        this.view = app.workspace.factories[s.type](this);
        document.querySelector(host).appendChild(this.view.containerEl);
        await this.view.onOpen?.();
        if (s.state) await this.view.setState?.(s.state, {});
      },
      async openFile(f) { app.openNote(f.path); },
      detach() { this.view?.containerEl.remove(); },
    };
    leaves.push(leaf);
    return leaf;
  }

  class Md extends MarkdownView {
    constructor(path, host) {
      super();
      this.app = app; this.file = app.vault.getAbstractFileByPath(path);
      this.leaf = { view: this };
      this.containerEl = host; this.contentEl = host;
      const exts = [markdown(), syntaxHighlighting(hl), hideMarks, propsField, editorLivePreviewField, editorInfoField.init(() => ({ file: this.file })), EditorView.lineWrapping, drawSelection(), ...app.extensions.flat(Infinity)];
      this.cm = new EditorView({ state: EditorState.create({ doc: files[path], extensions: exts }), parent: host.createDiv("markdown-source-view mod-cm6 is-live-preview is-readable-line-width") });
      const cm = this.cm;
      const pos = (p) => cm.state.doc.line(Math.min(p.line + 1, cm.state.doc.lines)).from + p.ch;
      const back = (o) => { const l = cm.state.doc.lineAt(o); return { line: l.number - 1, ch: o - l.from }; };
      this.editor = {
        cm, getValue: () => cm.state.doc.toString(), setValue: (v) => cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: v } }),
        getLine: (n) => cm.state.doc.line(n + 1).text, lastLine: () => cm.state.doc.lines - 1, lineCount: () => cm.state.doc.lines,
        getCursor: () => back(cm.state.selection.main.head),
        listSelections: () => [{ anchor: back(cm.state.selection.main.anchor), head: back(cm.state.selection.main.head) }],
        getSelection: () => cm.state.sliceDoc(cm.state.selection.main.from, cm.state.selection.main.to),
        somethingSelected: () => !cm.state.selection.main.empty, posToOffset: pos, offsetToPos: back,
        replaceRange: (t, a, b) => cm.dispatch({ changes: { from: pos(a), to: pos(b || a), insert: t } }),
        replaceSelection: (t) => cm.dispatch(cm.state.replaceSelection(t)),
        setSelection: (a, b) => cm.dispatch({ selection: { anchor: pos(a), head: pos(b || a) } }),
        setCursor: (p) => cm.dispatch({ selection: { anchor: pos(p) } }), scrollIntoView() {}, focus() {}, refresh() {},
        transaction: (tx) => { for (const c of tx.changes || []) cm.dispatch({ changes: { from: pos(c.from), to: pos(c.to || c.from), insert: c.text } }); },
      };
      cm.dom.addEventListener("keyup", () => fire("editor-change", this.editor, this));
    }
    getMode() { return "source"; }
    getViewType() { return "markdown"; }
    setEphemeralState() {}
  }
  app.openNote = (path, opts = {}) => {
    const host = document.querySelector(".main-content");
    host.empty();
    const tab = document.querySelector(".tab-title"); if (tab) tab.textContent = path.split("/").pop().replace(/\.md$/, "");
    const v = new Md(path, host.createDiv("markdown-view"));
    app.workspace.views = [v];
    app.workspace.active = v;
    const sel = opts.cursor === "end" ? v.cm.state.doc.length : opts.cursor ?? v.cm.state.doc.length;
    v.cm.dispatch({ selection: { anchor: sel } });
    leaves.push({ type: "markdown", view: v });
    return v;
  };
  return app;
}
