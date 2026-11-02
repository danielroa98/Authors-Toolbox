import { Modal } from "obsidian";
import type { App } from "obsidian";
import { IDEA_KINDS, IDEA_LABEL } from "./ideas";
import type { IdeaKind, IdeaPrompt } from "./ideas";

/** Write down an idea for what could come next, with prompts drawn from the work itself. */
export class IdeaModal extends Modal {
  kind: IdeaKind = "sequel";
  text = "";
  area!: HTMLTextAreaElement;
  constructor(app: App, private title: string, private prompts: IdeaPrompt[], private hasNote: boolean,
    private onSave: (kind: IdeaKind, idea: string) => void, private onOpenNote: () => void) { super(app); }

  onOpen(): void {
    this.titleEl.setText(`An idea for “${this.title}”`);
    this.render();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createDiv({ cls: "at-hint", text: "Ideas are kept in their own note, one section per kind. The prompts below come from the text of this work; nothing leaves this device." });
    const kinds = contentEl.createDiv({ cls: "at-chips at-idea-kinds" });
    for (const k of IDEA_KINDS) {
      const c = kinds.createEl("button", { cls: "at-chip" + (k === this.kind ? " is-active" : ""), text: IDEA_LABEL[k] });
      c.onclick = () => { this.text = this.area?.value ?? this.text; this.kind = k; this.render(); };
    }
    this.area = contentEl.createEl("textarea", { cls: "at-idea-text", attr: { rows: "4", placeholder: "Write the idea…", "aria-label": "Idea" } });
    this.area.value = this.text;
    const mine = this.prompts.filter((p) => p.kind === this.kind);
    if (mine.length) {
      contentEl.createDiv({ cls: "at-label at-sub", text: "Prompts — tap one to start from it" });
      const list = contentEl.createDiv({ cls: "at-idea-prompts" });
      for (const p of mine) {
        const b = list.createEl("button", { cls: "at-idea-prompt", text: p.text });
        b.onclick = () => { this.area.value = this.area.value ? `${this.area.value}\n${p.text}` : p.text; this.text = this.area.value; this.area.focus(); };
      }
    }
    const bar = contentEl.createDiv({ cls: "at-idea-bar" });
    const save = bar.createEl("button", { cls: "mod-cta", text: "Add to the ideas note" });
    save.onclick = () => {
      const idea = this.area.value.trim();
      if (!idea) { this.area.focus(); return; }
      this.close();
      this.onSave(this.kind, idea);
    };
    if (this.hasNote) {
      const open = bar.createEl("button", { text: "Open the ideas note" });
      open.onclick = () => { this.close(); this.onOpenNote(); };
    }
  }
  onClose(): void { this.contentEl.empty(); }
}
