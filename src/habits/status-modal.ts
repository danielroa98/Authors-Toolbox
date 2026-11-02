import { Modal } from "obsidian";
import type { App } from "obsidian";
import { WORK_STATUSES, WORK_STATUS_HINT, WORK_STATUS_NAME } from "./status";
import type { WorkStatus } from "./status";

/** Pick where a work stands: idea, draft, editing, finished or published. One tap saves. */
export class StatusModal extends Modal {
  constructor(app: App, private title: string, private current: WorkStatus | null, private suggested: WorkStatus | null, private onPick: (s: WorkStatus | null) => void) { super(app); }
  onOpen(): void {
    this.titleEl.setText(`Status of “${this.title}”`);
    const { contentEl } = this;
    contentEl.empty();
    const list = contentEl.createDiv({ cls: "at-status-list" });
    for (const s of WORK_STATUSES) {
      const b = list.createEl("button", { cls: "at-status-opt" + (s === this.current ? " is-active" : "") });
      b.createSpan({ cls: "at-status-name", text: WORK_STATUS_NAME[s] + (s === this.suggested && s !== this.current ? " (suggested)" : "") });
      b.createSpan({ cls: "at-hint", text: WORK_STATUS_HINT[s] });
      b.onclick = () => { this.close(); this.onPick(s); };
    }
    if (this.current) {
      const clear = contentEl.createEl("button", { cls: "at-ghost", text: "Remove the status" });
      clear.onclick = () => { this.close(); this.onPick(null); };
    }
  }
  onClose(): void { this.contentEl.empty(); }
}
