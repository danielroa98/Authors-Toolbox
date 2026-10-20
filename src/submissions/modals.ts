import { App, Modal, Notice } from "obsidian";
import { canPickFile } from "../capabilities";
import { contestsFromCsv } from "./model";
import type { Contest, ContestProps, Status, Submission } from "./model";
import { STATUSES, STATUS_LABEL, parseDay, parseNum, shortDay } from "./model";

/* ---------- add or edit a submission ---------- */

export interface SubmissionForm { story: string; sub: Omit<Submission, "id"> & { id?: string }; contests: Contest[]; today: string; onDone: (sub: Omit<Submission, "id"> & { id?: string }) => void; onDelete?: () => void }

const OTHER = "\u0000other";

export class SubmissionModal extends Modal {
  constructor(app: App, private readonly f: SubmissionForm) { super(app); }

  onOpen(): void {
    const { f } = this;
    this.modalEl.addClass("at-modal");
    this.titleEl.setText(f.sub.id ? "Edit submission" : "Add a submission");
    const c = this.contentEl;
    c.createDiv({ cls: "setting-item-description", text: `Where “${f.story}” was sent, or will be.` });

    c.createEl("label", { cls: "at-field-label", text: "Venue" });
    const venue = c.createEl("select", { cls: "dropdown at-full" });
    for (const k of f.contests) venue.createEl("option", { value: k.path, text: k.deadline ? `${k.name} · ${shortDay(k.deadline, f.today)}` : k.name });
    venue.createEl("option", { value: OTHER, text: "Another venue…" });
    const other = c.createEl("input", { type: "text", cls: "at-full", attr: { placeholder: "Name of the contest or magazine" } });
    const known = f.contests.some((k) => k.path === f.sub.venuePath);
    venue.value = known ? (f.sub.venuePath as string) : f.contests.length && !f.sub.venue ? f.contests[0].path : OTHER;
    other.value = known ? "" : f.sub.venue;
    const sync = (): void => { other.toggleClass("at-hidden", venue.value !== OTHER); };
    venue.onchange = sync; sync();

    c.createEl("label", { cls: "at-field-label", text: "Status" });
    const status = c.createEl("select", { cls: "dropdown at-full" });
    for (const s of STATUSES) status.createEl("option", { value: s, text: STATUS_LABEL[s] });
    status.value = f.sub.status;

    c.createEl("label", { cls: "at-field-label", text: "Day sent (or planned)" });
    const sent = c.createEl("input", { type: "date", cls: "at-full" });
    sent.value = f.sub.sent ?? "";
    c.createEl("label", { cls: "at-field-label", text: "Day of the answer" });
    const decided = c.createEl("input", { type: "date", cls: "at-full" });
    decided.value = f.sub.decided ?? "";
    c.createEl("label", { cls: "at-field-label", text: "Fee paid" });
    const fee = c.createEl("input", { type: "number", cls: "at-full", attr: { min: "0", step: "any", inputmode: "decimal" } });
    fee.value = f.sub.fee !== undefined ? String(f.sub.fee) : "";
    c.createEl("label", { cls: "at-field-label", text: "Note (optional)" });
    const note = c.createEl("textarea", { cls: "at-full at-draft-note", attr: { rows: "3" } });
    note.value = f.sub.notes ?? "";

    const row = c.createDiv({ cls: "at-modal-btns" });
    if (f.onDelete) row.createEl("button", { text: "Delete", cls: "mod-warning" }).onclick = () => { this.close(); f.onDelete?.(); };
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    row.createEl("button", { text: f.sub.id ? "Save" : "Add", cls: "mod-cta" }).onclick = () => {
      const isOther = venue.value === OTHER;
      const name = isOther ? other.value.trim() : f.contests.find((k) => k.path === venue.value)?.name ?? "";
      if (!name) { other.focus(); return; }
      const out: Omit<Submission, "id"> & { id?: string } = { ...f.sub, venue: name, status: status.value as Status };
      if (isOther) delete out.venuePath; else out.venuePath = venue.value;
      const set = <K extends "sent" | "decided" | "fee" | "notes">(k: K, v: Submission[K] | undefined) => { if (v === undefined || v === "") delete out[k]; else out[k] = v; };
      set("sent", parseDay(sent.value) ?? undefined);
      set("decided", parseDay(decided.value) ?? undefined);
      set("fee", fee.value ? parseNum(fee.value) : undefined);
      set("notes", note.value.trim());
      this.close();
      f.onDone(out);
    };
  }

  onClose(): void { this.contentEl.empty(); }
}

/* ---------- choose a contest ---------- */

export class ContestPicker extends Modal {
  constructor(app: App, private readonly o: { title: string; contests: Contest[]; today: string; onPick: (c: Contest) => void }) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("at-modal");
    this.titleEl.setText(this.o.title);
    const list = this.contentEl.createDiv({ cls: "at-pick" });
    for (const c of this.o.contests) {
      const row = list.createDiv({ cls: "at-item" });
      row.createSpan({ cls: "at-h-name", text: c.name });
      if (c.deadline) row.createSpan({ cls: "at-h-num", text: shortDay(c.deadline, this.o.today) });
      row.onclick = () => { this.close(); this.o.onPick(c); };
    }
  }

  onClose(): void { this.contentEl.empty(); }
}

/* ---------- a new contest note ---------- */

export class NewContestModal extends Modal {
  constructor(app: App, private readonly onDone: (props: ContestProps) => void) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("at-modal");
    this.titleEl.setText("New contest note");
    const c = this.contentEl;
    c.createEl("label", { cls: "at-field-label", text: "Name" });
    const name = c.createEl("input", { type: "text", cls: "at-full" });
    c.createEl("label", { cls: "at-field-label", text: "Deadline" });
    const deadline = c.createEl("input", { type: "date", cls: "at-full" });
    c.createEl("label", { cls: "at-field-label", text: "Longest entry (words)" });
    const max = c.createEl("input", { type: "number", cls: "at-full", attr: { min: "0", inputmode: "numeric" } });
    const anon = c.createEl("label", { cls: "at-format" });
    const anonBox = anon.createEl("input", { type: "checkbox" });
    anon.appendText("Entries are anonymous");
    const row = c.createDiv({ cls: "at-modal-btns" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const ok = (): void => {
      const n = name.value.trim();
      if (!n) { name.focus(); return; }
      const props: ContestProps = { name: n };
      const d = parseDay(deadline.value); if (d) props.deadline = d;
      const m = parseNum(max.value); if (m) props.word_max = m;
      if (anonBox.checked) props.anonymous = true;
      this.close();
      this.onDone(props);
    };
    row.createEl("button", { text: "Create", cls: "mod-cta" }).onclick = ok;
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
    window.setTimeout(() => name.focus(), 30);
  }

  onClose(): void { this.contentEl.empty(); }
}

/* ---------- import contests from a CSV ---------- */

export class ImportCsvModal extends Modal {
  constructor(app: App, private readonly onDone: (contests: ContestProps[]) => void) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("at-modal");
    this.titleEl.setText("Import contests from a CSV");
    const c = this.contentEl;
    c.createDiv({ cls: "setting-item-description", text: "One row per contest, with a header row. Recognised columns: name, deadline (YYYY-MM-DD), opens, recurs, word_min, word_max, languages, anonymous, fee, prize, url, country, theme, simultaneous, font, spacing, page_size. Nothing is sent anywhere." });
    const area = c.createEl("textarea", { cls: "at-full at-csv", attr: { rows: "8" } });
    if (canPickFile()) {
      const pick = c.createEl("button", { text: "Choose a CSV file…", cls: "at-ghost" });
      pick.onclick = () => {
        const input = createEl("input", { type: "file", attr: { accept: ".csv,.tsv,.txt,text/csv,text/plain" } });
        input.onchange = () => { const f = input.files?.[0]; if (f) void f.text().then((t) => { area.value = t; refresh(); }); };
        input.click();
      };
    }
    const info = c.createDiv({ cls: "at-hint" });
    const row = c.createDiv({ cls: "at-modal-btns" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const go = row.createEl("button", { text: "Import", cls: "mod-cta" });
    let parsed: ContestProps[] = [];
    const refresh = (): void => {
      const r = contestsFromCsv(area.value);
      parsed = r.contests;
      go.disabled = !parsed.length;
      info.setText(!area.value.trim() ? "" : parsed.length
        ? `${parsed.length} ${parsed.length === 1 ? "contest" : "contests"} found${r.skipped ? `, ${r.skipped} without a name skipped` : ""}${r.unknown.length ? `. Ignored columns: ${r.unknown.join(", ")}` : ""}.`
        : "No contests found. The first row must name the columns and each row needs a name.");
    };
    area.addEventListener("input", refresh);
    go.disabled = true;
    go.onclick = () => { if (!parsed.length) { new Notice("Nothing to import."); return; } this.close(); this.onDone(parsed); };
  }

  onClose(): void { this.contentEl.empty(); }
}
