import { Notice, MarkdownView, Menu, requestUrl, Editor } from "obsidian";
import { EditorView } from "@codemirror/view";
import { issueAt, issueRange, removeIssue, setIssues } from "../editor/issues";
import { classifyScript, isScriptText } from "../screenplay/fountain";
import { buildOutline, ltChunks, mapMatches, proseMap } from "../text/analysis";
import type { LtIssue, LtResponse } from "../text/analysis";
import type AuthorsToolbox from "../main";

export function scopeRange(plugin: AuthorsToolbox, scope: string, ed: Editor, text: string): { from: number; to: number; label: string } {
  if (scope === "selection" && ed.somethingSelected()) {
    const s = ed.listSelections()[0];
    if (s) {
      let a = ed.posToOffset(s.anchor), b = ed.posToOffset(s.head);
      if (a > b) [a, b] = [b, a];
      return { from: a, to: b, label: "the selection" };
    }
  }
  if (scope === "note") return { from: 0, to: text.length, label: "the whole note" };
  // current section: the innermost heading section or scene containing the cursor
  const o = buildOutline(text);
  const line = ed.getCursor().line;
  let best = { start: o.root.start, end: o.lines.length };
  for (const n of o.all) {
    if (n.id && line >= n.start && line < n.end && (n.end - n.start) <= (best.end - best.start)) best = n;
    for (const sc of n.scenes) if (line >= sc.start && line < sc.end && (sc.end - sc.start) <= (best.end - best.start)) best = sc;
  }
  const a = ed.posToOffset({ line: best.start, ch: 0 });
  const lastLine = Math.max(best.start, best.end - 1);
  const b = ed.posToOffset({ line: lastLine, ch: ed.getLine(lastLine).length });
  return { from: a, to: b, label: "this section" };
}

export async function waitForRateLimit(plugin: AuthorsToolbox, bytes: number): Promise<void> {
  const s = plugin.prefs;
  const official = /api\.languagetool\.org/.test(s.ltServer || "");
  if (!official || (s.ltKey && s.ltUser)) return;
  for (;;) {
    const now = Date.now();
    plugin.sent = plugin.sent.filter((x) => now - x.t < 60000);
    const used = plugin.sent.reduce((t, x) => t + x.bytes, 0);
    if (plugin.sent.length < 18 && used + bytes <= 72000) break;
    const firstEntry = plugin.sent[0];
    const wait = Math.max(1000, 60000 - (now - (firstEntry ? firstEntry.t : now)) + 500);
    plugin.checkStatus = `Waiting ${Math.ceil(wait / 1000)} s for LanguageTool's free-tier limit…`;
    plugin.renderPanels();
    await new Promise((r) => window.setTimeout(r, Math.min(wait, 5000)));
  }
  plugin.sent.push({ t: Date.now(), bytes });
}

export async function runCheck(plugin: AuthorsToolbox, scope: string): Promise<void> {
  const view = plugin.target || plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view || !view.editor || !view.file) { new Notice("Open a note in editing view first."); return; }
  plugin.target = view;
  if (!plugin.prefs.ltConsent) {
    plugin.prefs.panelTab = "check"; await plugin.activatePanel();
    new Notice("Allow the spelling & grammar service in the writing panel first.");
    return;
  }
  if (plugin.checking) return;
  const s = plugin.prefs, ed = view.editor, cm = plugin.cmOf(view);
  const text = ed.getValue();
  const L = plugin.noteLang(view.file);
  const lang = L.code;
  const rng = plugin.scopeRange(scope, ed, text);
  const { pieces } = proseMap(text);
  const premium = !!(s.ltKey && s.ltUser);
  const chunks = ltChunks(pieces, rng.from, rng.to, premium ? 60000 : 18000);
  if (!chunks.length) { new Notice("Nothing to check there."); return; }
  plugin.checking = true;
  plugin.check = { path: view.file.path, issues: new Map(), scopeLabel: rng.label, lang };
  plugin.renderPanels();
  const server = (s.ltServer || "https://api.languagetool.org").replace(/\/+$/, "").replace(/\/v2(\/check)?$/, "");
  const dict = new Set(String(s.ltDictionary || "").split(/[\n,]/).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const disabled = String(s.ltDisabledRules || "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const found: LtIssue[] = [];
  let failed: string | null = null;
  const spTypes = isScriptText(text) ? classifyScript(text).types : null;
  try {
    for (let k = 0; k < chunks.length; k++) {
      const ch = chunks[k];
      if (!ch) continue;
      await plugin.waitForRateLimit(ch.bytes);
      plugin.checkStatus = chunks.length > 1 ? `Checking part ${k + 1} of ${chunks.length}…` : "Checking…";
      plugin.renderPanels();
      const params = new URLSearchParams();
      params.set("data", JSON.stringify({ annotation: ch.annotation }));
      params.set("language", lang === "auto" ? "auto" : lang);
      if (lang === "auto") params.set("preferredVariants", "en-US");
      if (s.ltPicky) params.set("level", "picky");
      if (disabled.length) params.set("disabledRules", disabled.join(","));
      if (premium) { params.set("username", s.ltUser); params.set("apiKey", s.ltKey); }
      const res = await requestUrl({ url: server + "/v2/check", method: "POST", contentType: "application/x-www-form-urlencoded", body: params.toString(), throw: false });
      if (res.status !== 200) {
        failed = res.status === 429 ? "LanguageTool's free limit was reached. Wait a minute and try again." :
          res.status === 413 ? "That text is too long for one request." : `LanguageTool answered with an error (${res.status}). ${String(res.text || "").slice(0, 120)}`;
        break;
      }
      if (ed.getValue() !== text) { failed = "The text changed while it was being checked — run the check again."; break; }
      const ltJson = res.json as LtResponse | null | undefined;
      for (const m of mapMatches(ltJson, ch, text)) {
        if (m.kind === "spelling" && dict.has(m.text.toLowerCase())) continue;
        if (spTypes) {
          const ln = text.slice(0, m.from).split("\n").length - 1;
          const tt = spTypes[ln]?.t;
          if (tt === "scene" || tt === "character" || tt === "transition" || tt === "pagebreak" || tt === "section") continue;
        }
        found.push(m);
      }
    }
  } catch (e: unknown) {
    console.error(e);
    const msg = e instanceof Error ? e.message : String(e);
    failed = "Couldn't reach LanguageTool. Check your internet connection. (" + msg + ")";
  }
  plugin.checking = false;
  for (const m of found) { m.id = "i" + ++plugin.issueSeq; plugin.check.issues.set(m.id, m); }
  if (cm) cm.dispatch({ effects: setIssues.of(found.map((m) => ({ from: m.from, to: m.to, kind: m.kind, id: m.id }))) });
  plugin.checkStatus = failed || (found.length ? `${found.length} suggestion${found.length === 1 ? "" : "s"} in ${rng.label}.` : "");
  if (failed) new Notice(failed);
  plugin.prefs.panelTab = "check";
  if (!plugin.panels().length) await plugin.activatePanel();
  plugin.renderPanels();
}

export function clearCheck(plugin: AuthorsToolbox): void {
  const cm = plugin.cmOf(plugin.target);
  if (cm) cm.dispatch({ effects: setIssues.of([]) });
  plugin.check = null; plugin.checkStatus = "";
  plugin.renderPanels();
}

export function dropIssue(plugin: AuthorsToolbox, id: string): void {
  const cm = plugin.cmOf(plugin.target);
  if (cm) cm.dispatch({ effects: removeIssue.of(id) });
  if (plugin.check) plugin.check.issues.delete(id);
  plugin.renderPanels();
}

export function applyFix(plugin: AuthorsToolbox, id: string, value: string): void {
  const cm = plugin.cmOf(plugin.target);
  const it = plugin.check && plugin.check.issues.get(id);
  if (!cm || !it) return;
  const r = issueRange(cm, id);
  if (!r || cm.state.sliceDoc(r.from, r.to) !== it.text) { new Notice("That text has changed — run the check again."); plugin.dropIssue(id); return; }
  cm.dispatch({ changes: { from: r.from, to: r.to, insert: value }, effects: removeIssue.of(id) });
  if (plugin.check) plugin.check.issues.delete(id);
  plugin.refreshSoon();
  plugin.renderPanels();
}

export function ignoreIssue(plugin: AuthorsToolbox, id: string): void {
  plugin.dropIssue(id);
  }

export async function addToDictionary(plugin: AuthorsToolbox, id: string): Promise<void> {
  const it = plugin.check && plugin.check.issues.get(id);
  if (!it) return;
  const w = it.text.trim();
  const list = String(plugin.prefs.ltDictionary || "").split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (!list.some((x) => x.toLowerCase() === w.toLowerCase())) list.push(w);
  plugin.prefs.ltDictionary = list.join("\n");
  await plugin.saveSettings();
  // drop every other occurrence of the same word too
  if (plugin.check) {
    for (const [k, v] of [...plugin.check.issues]) if (v.kind === "spelling" && v.text.toLowerCase() === w.toLowerCase()) plugin.dropIssue(k);
  }
  new Notice(`“${w}” added to your dictionary.`);
}

export function onEditorClick(plugin: AuthorsToolbox, e: MouseEvent, view: EditorView): boolean {
  if (!plugin.check || !plugin.check.issues.size) return false;
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
  if (pos == null) return false;
  const hit = issueAt(view, pos);
  if (!hit) return false;
  const it = plugin.check.issues.get(hit.id);
  if (!it) return false;
  if (plugin.target && plugin.cmOf(plugin.target) !== view) {
    const leaf = plugin.app.workspace.getLeavesOfType("markdown").find((l) => plugin.cmOf(l.view as MarkdownView) === view);
    if (leaf && leaf.view instanceof MarkdownView) plugin.target = leaf.view;
  }
  const m = new Menu();
  m.addItem((i) => i.setTitle(it.message.length > 90 ? it.message.slice(0, 88) + "…" : it.message).setIcon("info").setDisabled(true));
  for (const rep of it.replacements.slice(0, 5)) m.addItem((i) => i.setTitle(rep === "" ? "(delete)" : rep).setIcon("check").onClick(() => plugin.applyFix(it.id, rep)));
  m.addSeparator();
  m.addItem((i) => i.setTitle("Ignore").setIcon("x").onClick(() => plugin.ignoreIssue(it.id)));
  if (it.kind === "spelling") m.addItem((i) => i.setTitle(`Add “${it.text}” to dictionary`).setIcon("book-plus").onClick(() => { void plugin.addToDictionary(it.id); }));
  if (it.rule) m.addItem((i) => i.setTitle("Turn off this rule").setIcon("ban").onClick(async () => {
    const rules = String(plugin.prefs.ltDisabledRules || "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
    if (!rules.includes(it.rule)) rules.push(it.rule);
    plugin.prefs.ltDisabledRules = rules.join(", "); await plugin.saveSettings();
    if (plugin.check) {
      for (const [k, v] of [...plugin.check.issues]) if (v.rule === it.rule) plugin.dropIssue(k);
    }
    new Notice(`Rule turned off: ${it.ruleName || it.rule}`);
  }));
  window.setTimeout(() => m.showAtPosition({ x: e.clientX, y: e.clientY + 8 }), 0);
  return false;
}
