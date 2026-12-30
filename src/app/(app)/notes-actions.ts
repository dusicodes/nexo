"use server";

import type { NameProblem } from "@/notes/notebook-names";
import * as notebooks from "@/notes/notebooks";
import * as notes from "@/notes/notes";
import * as suggestedTitles from "@/notes/suggested-titles";
import * as vimMotions from "@/notes/vim-switch";
import { isLocalDate } from "@/tasks/local-date";
import type { TitleClash } from "@/notes/titles";
import { requireSession } from "./require-session";

/**
 * Server Functions for Notes. Each one checks the signed-in session itself
 * (require-session.ts). They only check inputs and the session; every Note
 * rule lives in the Notes module.
 */

function checkId(id: string) {
  if (typeof id !== "string") {
    throw new Error("An id must be text.");
  }
}

function checkNotebookId(id: string | null) {
  if (id !== null && typeof id !== "string") {
    throw new Error("A Notebook id must be text, or null for none.");
  }
}

function checkName(name: string) {
  if (typeof name !== "string") {
    throw new Error("A Notebook's name must be text.");
  }
}

export async function loadNotes(limit?: number): Promise<notes.NoteListing[]> {
  await requireSession();
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new Error("A limit must be a whole number above 0.");
  }
  return notes.list(limit);
}

/** Searches the Notes in one Notebook, the Journal for JOURNAL, or all of them for null. */
export async function searchNotes(
  query: string,
  notebookId: string | null,
): Promise<notes.FoundNote[]> {
  await requireSession();
  if (typeof query !== "string") {
    throw new Error("What to search for must be text.");
  }
  checkNotebookId(notebookId);
  return notes.search(query, notebookId);
}

export async function loadNote(id: string): Promise<notes.Note> {
  await requireSession();
  checkId(id);
  return notes.get(id);
}

/**
 * What a save came to: the title the Note now has, the one it was refused, if
 * any, and the rename to undo if Links to the Note were rewritten.
 * `notEntry` says a Note meant to start a day's Entry was kept as a plain
 * Note, because the day has its Entry already or another Note has its title.
 */
export type SavedNote = {
  title: string;
  clash: TitleClash | null;
  renamed: notes.Renamed | null;
  notEntry: boolean;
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
  const { title, body, startIn, startOn } = changes;
  if (![title, body].every((text) => text === undefined || typeof text === "string")) {
    throw new Error("A Note's title and body must be text.");
  }
  if (startIn !== undefined) {
    checkNotebookId(startIn);
  }
  if (startOn !== undefined && !isLocalDate(startOn)) {
    throw new Error("An Entry's day must be a YYYY-MM-DD date.");
  }
  try {
    const { note, renamed } = await notes.write(id, { title, body, startIn, startOn });
    const notEntry = startOn !== undefined && note !== null && note.day !== startOn;
    return { title: note?.title ?? "", clash: null, renamed, notEntry };
  } catch (error) {
    if (error instanceof notes.TitleTakenError) {
      const { note } = await notes.write(id, { body, startIn, startOn });
      const clash = { title: error.title, free: error.free };
      return { title: note?.title ?? "", clash, renamed: null, notEntry: false };
    }
    throw error;
  }
}

/** Whether the owner has switched Suggested titles on. */
export async function loadSuggestedTitles(): Promise<boolean> {
  await requireSession();
  return suggestedTitles.isOn();
}

/** Whether a Note's body takes Vim motions (issue #70); on unless switched off. */
export async function loadVimMotions(): Promise<boolean> {
  await requireSession();
  return vimMotions.isOn();
}

export async function switchSuggestedTitles(on: boolean): Promise<void> {
  await requireSession();
  if (typeof on !== "boolean") {
    throw new Error("Suggested titles are on or off.");
  }
  await suggestedTitles.switchTo(on);
}

/**
 * Asks for a Suggested title for an untitled Note, once its text is saved.
 * Null when none is made; a failed call to the provider is null too, as the
 * page says nothing about it (issue #64).
 */
export async function suggestTitle(id: string): Promise<string | null> {
  await requireSession();
  checkId(id);
  try {
    return await suggestedTitles.suggest(id);
  } catch (error) {
    // The reason only: never the Note's text.
    console.error("A Suggested title could not be made:", (error as Error).name);
    return null;
  }
}

/** Makes a Note's Suggested title its title; returns the title it got, or null if none was on offer. */
export async function acceptSuggestedTitle(id: string): Promise<string | null> {
  await requireSession();
  checkId(id);
  return suggestedTitles.accept(id);
}

export async function dismissSuggestedTitle(id: string): Promise<void> {
  await requireSession();
  checkId(id);
  await suggestedTitles.dismiss(id);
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

export async function loadNotebooks(): Promise<notebooks.Notebook[]> {
  await requireSession();
  return notebooks.list();
}

/** The Notebook as it is now, or why it can't have the name, for the page to say (see saveNote). */
export type NamedNotebook =
  | { notebook: notebooks.Notebook; problem: null }
  | { notebook: null; problem: NameProblem };

async function named(naming: Promise<notebooks.Notebook>): Promise<NamedNotebook> {
  try {
    return { notebook: await naming, problem: null };
  } catch (error) {
    if (error instanceof notebooks.NotebookNameError) {
      return { notebook: null, problem: error.problem };
    }
    throw error;
  }
}

export async function makeNotebook(name: string): Promise<NamedNotebook> {
  await requireSession();
  checkName(name);
  return named(notebooks.make(name));
}

export async function renameNotebook(id: string, name: string): Promise<NamedNotebook> {
  await requireSession();
  checkId(id);
  checkName(name);
  return named(notebooks.rename(id, name));
}

export async function deleteNotebook(id: string): Promise<notebooks.NotebookSnapshot> {
  await requireSession();
  checkId(id);
  return notebooks.remove(id);
}

export async function restoreNotebook(snapshot: notebooks.NotebookSnapshot): Promise<void> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not a Notebook snapshot.");
  }
  await notebooks.restore(snapshot);
}

/** Puts a Note in a Notebook, or in none for null. */
export async function moveNote(id: string, notebookId: string | null): Promise<void> {
  await requireSession();
  checkId(id);
  checkNotebookId(notebookId);
  await notebooks.moveNote(id, notebookId);
}
