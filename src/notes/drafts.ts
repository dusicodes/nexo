import type { NoteChanges } from "./notes";

/** Whether what the owner typed in a Note is stored yet. */
export type SaveState = "saved" | "saving" | "failed";

type Draft = {
  changes: NoteChanges;
  failed: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  running: Promise<void> | null;
};

/**
 * What the owner has typed in Notes but is not stored yet, titles and bodies
 * alike. It saves each Note after a pause in typing its body, one save at a
 * time. A title waits until the owner is done with it (`settle`), because a
 * new title is a rename, which rewrites Links: half a title must not. It keeps the text and tries
 * again when a save fails, so nothing typed is lost while the page is open.
 */
export class Drafts {
  private readonly drafts = new Map<string, Draft>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly save: (id: string, changes: NoteChanges) => Promise<unknown>,
    private readonly wait: { pause: number; retry: number },
  ) {}

  /** Takes a Note's new title or body; a body is saved once typing pauses. */
  write(id: string, changes: NoteChanges): void {
    const draft = this.drafts.get(id);
    if (draft === undefined) {
      this.drafts.set(id, { changes, failed: false, timer: null, running: null });
      this.tell();
    } else {
      draft.changes = { ...draft.changes, ...changes };
    }
    if (changes.body !== undefined) {
      this.schedule(id, this.wait.pause);
    }
  }

  /** What is still to be saved in a Note, or undefined when what is stored is current. */
  unsaved(id: string): NoteChanges | undefined {
    return this.drafts.get(id)?.changes;
  }

  /** The ids of the Notes with something still to be saved. */
  ids(): string[] {
    return [...this.drafts.keys()];
  }

  anyUnsaved(): boolean {
    return this.drafts.size > 0;
  }

  state(id: string): SaveState {
    const draft = this.drafts.get(id);
    return draft === undefined ? "saved" : draft.failed ? "failed" : "saving";
  }

  /** Saves a Note now; true once everything typed in it is stored, false if saving failed. */
  async settle(id: string): Promise<boolean> {
    while (this.drafts.has(id)) {
      await this.run(id);
      if (this.drafts.get(id)?.failed) {
        return false;
      }
    }
    return true;
  }

  /** Resolves once nothing typed in a Note is left to save, however many tries that takes. */
  stored(id: string): Promise<void> {
    return new Promise((resolve) => {
      if (!this.drafts.has(id)) {
        resolve();
        return;
      }
      const stop = this.subscribe(() => {
        if (!this.drafts.has(id)) {
          stop();
          resolve();
        }
      });
    });
  }

  /** Forgets what is unsaved in a Note, and resolves once no save of it is under way. */
  async drop(id: string): Promise<void> {
    const draft = this.drafts.get(id);
    if (draft === undefined) {
      return;
    }
    this.drafts.delete(id);
    if (draft.timer !== null) {
      clearTimeout(draft.timer);
    }
    this.tell();
    await draft.running;
  }

  /** Saves everything now, as when the page is about to be hidden. */
  settleAll(): void {
    for (const id of this.drafts.keys()) {
      void this.settle(id);
    }
  }

  /** Calls `listener` whenever a Note's state changes; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private tell() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private schedule(id: string, after: number) {
    const draft = this.drafts.get(id);
    if (draft === undefined) {
      return;
    }
    if (draft.timer !== null) {
      clearTimeout(draft.timer);
    }
    draft.timer = setTimeout(() => {
      // Cleared even when a save is under way, so that save knows to schedule the next one.
      draft.timer = null;
      void this.run(id);
    }, after);
  }

  /** Runs one save, or waits for the one under way. Never rejects. */
  private run(id: string): Promise<void> {
    const draft = this.drafts.get(id);
    if (draft === undefined) {
      return Promise.resolve();
    }
    draft.running ??= this.saveOnce(id, draft).finally(() => {
      draft.running = null;
    });
    return draft.running;
  }

  private async saveOnce(id: string, draft: Draft) {
    if (draft.timer !== null) {
      clearTimeout(draft.timer);
      draft.timer = null;
    }
    const sent = draft.changes;
    let failed = false;
    try {
      await this.save(id, sent);
    } catch {
      failed = true;
    }
    if (this.drafts.get(id) !== draft) {
      return; // Dropped meanwhile.
    }
    if (!failed) {
      draft.changes = changedSince(sent, draft.changes);
    }
    if (Object.keys(draft.changes).length === 0) {
      if (draft.timer !== null) {
        clearTimeout(draft.timer);
      }
      this.drafts.delete(id);
      this.tell();
      return;
    }
    if (failed !== draft.failed) {
      draft.failed = failed;
      this.tell();
    }
    if (failed) {
      this.schedule(id, this.wait.retry);
    } else if (draft.timer === null && draft.changes.body !== undefined) {
      this.schedule(id, this.wait.pause);
    }
  }
}

/**
 * What was typed after `sent` was: only that is still to be saved. `startIn`
 * and `startOn` stay with it, as the save may have held nothing worth starting
 * a Note for.
 */
function changedSince(sent: NoteChanges, now: NoteChanges): NoteChanges {
  const typed = {
    ...(now.title === sent.title ? {} : { title: now.title }),
    ...(now.body === sent.body ? {} : { body: now.body }),
  };
  if (Object.keys(typed).length === 0) {
    return typed;
  }
  return {
    ...typed,
    ...(now.startIn === undefined ? {} : { startIn: now.startIn }),
    ...(now.startOn === undefined ? {} : { startOn: now.startOn }),
  };
}
