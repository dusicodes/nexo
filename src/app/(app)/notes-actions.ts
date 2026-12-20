"use server";

import * as notes from "@/notes/notes";
import type { TitleClash } from "@/notes/titles";
import { requireSession } from "./require-session";

/**
 * Server Functions for Notes. Each one checks the signed-in session itself
 * (require-session.ts). They only check inputs and the session; every Note
 * rule lives in the Notes module.
 */

function checkId(id: string) {
  if (typeof id !== "string") {
    throw new Error("A Note id must be text.");
  }
}

export async function loadNotes(limit?: number): Promise<notes.NoteListing[]> {
  await requireSession();
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new Error("A limit must be a whole number above 0.");
  }
  return notes.list(limit);
}

export async function loadNote(id: string): Promise<notes.Note> {
  await requireSession();
  checkId(id);
  return notes.get(id);
}

/**
 * What a save came to: the title the Note now has, the one it was refused, if
 * any, and the rename to undo if Links to the Note were rewritten.
 */
export type SavedNote = {
  title: string;
  clash: TitleClash | null;
  renamed: notes.Renamed | null;
};

/**
 * Saves what changed in a Note. A title another Note has is refused and comes
 * back as `clash`, because the message of an error thrown here never reaches
 * the page in production; the body is saved all the same.
 */
export async function saveNote(id: string, changes: notes.NoteChanges): Promise<SavedNote> {
  await requireSession();
  checkId(id);
  if (typeof changes !== "object" || changes === null) {
    throw new Error("Not changes to a Note.");
  }
  const { title, body } = changes;
  if (![title, body].every((text) => text === undefined || typeof text === "string")) {
    throw new Error("A Note's title and body must be text.");
  }
  try {
    const { note, renamed } = await notes.write(id, { title, body });
    return { title: note?.title ?? "", clash: null, renamed };
  } catch (error) {
    if (error instanceof notes.TitleTakenError) {
      const { note } = await notes.write(id, { body });
      const clash = { title: error.title, free: error.free };
      return { title: note?.title ?? "", clash, renamed: null };
    }
    throw error;
  }
}

/** Takes a rename back, with the Links it rewrote. */
export async function undoRename(renamed: notes.Renamed): Promise<void> {
  await requireSession();
  if (typeof renamed !== "object" || renamed === null) {
    throw new Error("Not a rename.");
  }
  await notes.undoRename(renamed);
}

export async function loadBacklinks(id: string): Promise<notes.Backlink[]> {
  await requireSession();
  checkId(id);
  return notes.backlinks(id);
}

export async function deleteNote(id: string): Promise<notes.NoteSnapshot> {
  await requireSession();
  checkId(id);
  return notes.delete(id);
}

export async function restoreNote(snapshot: notes.NoteSnapshot): Promise<notes.Note> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not a Note snapshot.");
  }
  return notes.restore(snapshot);
}

export async function discardEmptyNote(id: string): Promise<void> {
  await requireSession();
  checkId(id);
  await notes.discardIfEmpty(id);
}
