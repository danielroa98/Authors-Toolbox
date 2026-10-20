// Browser stand-in for the Obsidian API, used only to render screenshots of the plugin's real UI.
import { StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import * as icons from "./icons.js";

/* ---------- DOM helpers Obsidian adds ---------- */
const H = HTMLElement.prototype;
function applyOpts(el, o) {
  if (!o) return el;
  if (typeof o === "string") { el.className = o; return el; }
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
  if (o.text != null) el.textContent = o.text;
  if (o.attr) for (const [k, v] of Object.entries(o.attr)) el.setAttribute(k, v);
  if (o.type) el.type = o.type;
  if (o.value != null) el.value = o.value;
  if (o.placeholder) el.placeholder = o.placeholder;
  if (o.href) el.href = o.href;
  return el;
}
for (const P of [H, SVGElement.prototype, DocumentFragment.prototype]) {
  P.createEl = function (tag, o, cb) { const e = applyOpts(document.createElement(tag), o); this.appendChild(e); if (cb) cb(e); return e; };
  P.createDiv = function (o, cb) { return this.createEl("div", o, cb); };
  P.createSpan = function (o, cb) { return this.createEl("span", o, cb); };
  P.empty = function () { while (this.firstChild) this.removeChild(this.firstChild); };
}
H.addClass = function (...c) { this.classList.add(...c.flatMap((x) => x.split(" ").filter(Boolean))); };
H.addClasses = function (c) { this.classList.add(...c); };
H.removeClass = function (...c) { this.classList.remove(...c); };
H.toggleClass = function (c, v) { this.classList.toggle(c, v); };
H.hasClass = function (c) { return this.classList.contains(c); };
H.setText = function (t) { this.textContent = t; };
H.setAttr = function (k, v) { this.setAttribute(k, v); };
H.setCssProps = function (o) { for (const [k, v] of Object.entries(o)) this.style.setProperty(k, v); };
H.setCssStyles = function (o) { Object.assign(this.style, o); };
H.appendText = function (t) { this.appendChild(document.createTextNode(t)); };
H.show = function () { this.style.display = ""; };
H.hide = function () { this.style.display = "none"; };
window.createEl = (tag, o, cb) => { const e = applyOpts(document.createElement(tag), o); if (cb) cb(e); return e; };
window.createDiv = (o, cb) => window.createEl("div", o, cb);
window.createSpan = (o, cb) => window.createEl("span", o, cb);
window.createFragment = (cb) => { const f = document.createDocumentFragment(); if (cb) cb(f); return f; };

export function setIcon(el, name) {
  el.empty?.();
  const svg = icons.get(name);
  if (svg) el.insertAdjacentHTML("beforeend", svg);
  el.setAttribute("data-icon", name);
}

/* ---------- plain helpers ---------- */
export const normalizePath = (p) => p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
export function debounce(f, ms = 0) { let t = null; const d = (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), Math.min(ms, 30)); }; d.cancel = () => clearTimeout(t); d.run = () => {}; return d; }
// The platform follows the body classes Obsidian itself sets (is-mobile, is-phone, is-tablet), so one scene can be shown on any device.
const bodyHas = (c) => typeof document !== "undefined" && document.body.classList.contains(c);
export const Platform = {
  get isMobile() { return bodyHas("is-mobile"); }, get isPhone() { return bodyHas("is-phone"); }, get isTablet() { return bodyHas("is-tablet"); },
  get isDesktop() { return !bodyHas("is-mobile"); }, get isIosApp() { return bodyHas("is-mobile"); },
  isAndroidApp: false, isMacOS: false, isWin: false, isLinux: true,
};
export const moment = Object.assign(() => ({}), { locale: () => "en" });
export const editorLivePreviewField = StateField.define({ create: () => true, update: (v) => v });
export const editorInfoField = StateField.define({ create: () => null, update: (v) => v });
export class Component {}
export class Notice { constructor(m) { console.log("NOTICE " + m); const n = document.querySelector(".notice-container") || document.body.createDiv("notice-container"); const e = n.createDiv({ cls: "notice", text: String(m) }); setTimeout(() => e.remove(), 1500); } setMessage() { return this; } hide() {} }

export class TAbstractFile { constructor(path, parent) { this.path = path; this.name = path.split("/").pop(); this.parent = parent || null; } }
export class TFolder extends TAbstractFile { constructor(p, parent) { super(p, parent); this.children = []; } isRoot() { return this.path === ""; } }
export class TFile extends TAbstractFile {
  constructor(p, parent) { super(p || "", parent); this.extension = this.name.split(".").pop(); this.basename = this.name.replace(/\.[^.]+$/, ""); this.stat = { mtime: Date.now(), ctime: Date.now(), size: 0 }; }
}

/* ---------- plugin, views, modals ---------- */
export class Plugin {
  constructor(app, manifest) { this.app = app; this.manifest = manifest || { id: "authors-toolbox", dir: ".obsidian/plugins/authors-toolbox" }; this._data = window.__pluginData || {}; }
  async loadData() { return this._data; } async saveData(d) { this._data = d; }
  registerView(t, f) { this.app.workspace.factories[t] = f; }
  addStatusBarItem() { const e = document.querySelector(".status-bar").createDiv("status-bar-item"); return e; }
  registerInterval(i) { return i; }
  addRibbonIcon(icon, title) { const r = document.querySelector(".ribbon"); if (r) { const b = r.createDiv({ cls: "ribbon-icon clickable-icon", attr: { "aria-label": title } }); setIcon(b, icon); } }
  addCommand(c) { (this.app.commands = this.app.commands || []).push(c); return c; }
  registerEvent() {} register() {}
  registerEditorExtension(x) { this.app.extensions.push(x); }
  registerMarkdownPostProcessor(f) { this.app.postProcessors.push(f); }
  registerEditorSuggest(s) { this.app.suggest = s; }
  addSettingTab(t) { this.app.settingTab = t; }
}
export class ItemView {
  constructor(leaf) { this.leaf = leaf; this.app = leaf.app; this.containerEl = createDiv("workspace-leaf-content"); this.contentEl = this.containerEl.createDiv("view-content"); }
  getState() { return {}; } async setState() {}
}
export class Modal {
  constructor(app) {
    this.app = app;
    this.containerEl = createDiv("modal-container");
    this.containerEl.createDiv("modal-bg");
    this.modalEl = this.containerEl.createDiv("modal");
    const close = this.modalEl.createDiv("modal-close-button"); setIcon(close, "x");
    this.titleEl = this.modalEl.createDiv("modal-title");
    this.contentEl = this.modalEl.createDiv("modal-content");
  }
  open() { document.body.appendChild(this.containerEl); window.__lastModal = this; this.onOpen?.(); }
  close() { this.containerEl.remove(); this.onClose?.(); }
  setTitle(t) { this.titleEl.setText(t); return this; }
}
export class Menu {
  constructor() { this.items = []; Menu.last = this; }
  addItem(cb) { const i = new MenuItem(); cb(i); this.items.push(i); return this; }
  addSeparator() { this.items.push(null); return this; }
  showAtMouseEvent(e) { this.showAtPosition({ x: e.clientX ?? 200, y: (e.clientY ?? 200) + 22 }); }
  showAtPosition(p) {
    const m = document.body.createDiv("menu"); m.style.left = p.x + "px"; m.style.top = p.y + "px";
    for (const i of this.items) {
      if (!i) { m.createDiv("menu-separator"); continue; }
      const r = m.createDiv("menu-item"); const ic = r.createDiv("menu-item-icon"); if (i.icon) setIcon(ic, i.icon); r.createDiv({ cls: "menu-item-title", text: i.t });
    }
  }
}
class MenuItem { constructor() { this.t = ""; } setTitle(t) { this.t = t; return this; } setIcon(i) { this.icon = i; return this; } setSection() { return this; } setDisabled() { return this; } setChecked() { return this; } onClick(f) { this.f = f; return this; } }

/* ---------- settings ---------- */
class Ctl { constructor(el) { this.el = el; } setValue(v) { if (this.inputEl) this.inputEl.value = v; return this; } onChange() { return this; } setPlaceholder(p) { if (this.inputEl) this.inputEl.placeholder = p; return this; } setDisabled() { return this; } then() { return this; } }
export class Setting {
  constructor(containerEl) {
    this.settingEl = containerEl.createDiv("setting-item");
    this.infoEl = this.settingEl.createDiv("setting-item-info");
    this.nameEl = this.infoEl.createDiv("setting-item-name");
    this.descEl = this.infoEl.createDiv("setting-item-description");
    this.controlEl = this.settingEl.createDiv("setting-item-control");
  }
  setName(n) { this.nameEl.setText(n); return this; }
  setDesc(d) { if (typeof d === "string") this.descEl.setText(d); else this.descEl.appendChild(d); return this; }
  setHeading() { this.settingEl.addClass("setting-item-heading"); return this; }
  setClass(c) { this.settingEl.addClass(c); return this; }
  addText(cb) { const c = new Ctl(); c.inputEl = this.controlEl.createEl("input", { type: "text" }); cb(c); return this; }
  addTextArea(cb) { const c = new Ctl(); c.inputEl = this.controlEl.createEl("textarea"); c.inputEl.rows = 3; cb(c); return this; }
  addToggle(cb) {
    const c = new Ctl(); const t = this.controlEl.createDiv("checkbox-container");
    c.setValue = (v) => { t.toggleClass("is-enabled", !!v); return c; }; cb(c); return this;
  }
  addDropdown(cb) {
    const c = new Ctl(); const s = this.controlEl.createEl("select", { cls: "dropdown" }); c.inputEl = s; c.selectEl = s;
    c.addOption = (v, l) => { s.createEl("option", { value: v, text: l }); return c; };
    c.addOptions = (o) => { for (const [v, l] of Object.entries(o)) c.addOption(v, l); return c; };
    c.setValue = (v) => { s.value = v; return c; }; cb(c); return this;
  }
  addButton(cb) { const c = new Ctl(); const b = this.controlEl.createEl("button"); c.buttonEl = b; c.setButtonText = (t) => { b.setText(t); return c; }; c.setCta = () => { b.addClass("mod-cta"); return c; }; c.setWarning = () => { b.addClass("mod-warning"); return c; }; c.onClick = () => c; c.setIcon = () => c; c.setTooltip = () => c; cb(c); return this; }
  addExtraButton(cb) { const c = new Ctl(); const b = this.controlEl.createDiv("clickable-icon extra-setting-button"); c.setIcon = (i) => { setIcon(b, i); return c; }; c.setTooltip = () => c; c.onClick = () => c; cb(c); return this; }
  addSlider(cb) { const c = new Ctl(); c.inputEl = this.controlEl.createEl("input", { type: "range" }); c.setLimits = () => c; c.setDynamicTooltip = () => c; cb(c); return this; }
  addSearch(cb) { return this.addText(cb); }
}
export class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = createDiv("vertical-tab-content"); } }
export class EditorSuggest { constructor(app) { this.app = app; } }
export class MarkdownView {}

/* ---------- fake LanguageTool ---------- */
export async function requestUrl(req) {
  const params = new URLSearchParams(req.body);
  const data = JSON.parse(params.get("data"));
  const src = data.annotation.map((a) => (a.text !== undefined ? a.text : a.markup)).join("");
  const rules = window.__ltRules || [];
  const matches = [];
  for (const [w, rep, type, msg] of rules) {
    let i = -1;
    while ((i = src.indexOf(w, i + 1)) >= 0) {
      const a = Math.max(0, i - 25);
      matches.push({ message: msg, shortMessage: type === "misspelling" ? "Spelling" : type === "style" ? "Style" : "Grammar", offset: i, length: w.length, replacements: rep.map((value) => ({ value })),
        context: (() => { const clean = (x) => x.replace(/%%\w+%%/g, "").replace(/(^|\n)#+ /g, "$1").replace(/\n+/g, " "); const pre = clean(src.slice(a, i)); return { text: pre + w + clean(src.slice(i + w.length, i + w.length + 25)), offset: pre.length, length: w.length }; })(),
        rule: { id: "R_" + w.toUpperCase().replace(/\W/g, "_"), description: msg, issueType: type, category: { id: type === "misspelling" ? "TYPOS" : type === "style" ? "STYLE" : "GRAMMAR", name: type } } });
    }
  }
  return { status: 200, json: { matches, language: { code: params.get("language") } }, text: "" };
}

export { EditorView };
