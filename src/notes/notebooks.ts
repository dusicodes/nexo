import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { notebooks, notes } from "@/db/schema";
import {
  cleanNotebookName,
  nameProblem,
  notebookNameKey,
  type NameProblem,
} from "./notebook-names";
import { UUID } from "./notes";

/**
 * The part of the Notes module that keeps Notebooks (GLOSSARY.md) and which
 * Note is in which. A Note is in one or none. Putting a Note in another
 * Notebook is not an edit of it, so it keeps its place in the list.
 */

export type Notebook = { id: string; name: string };

/**
 * A deleted Notebook and the ids of the Notes that were in it, as `remove`
 * returns it. Handing it to `restore` puts all of that back.
 */
export type NotebookSnapshot = { notebook: typeof notebooks.$inferSelect; noteIds: string[] };

/** Thrown when an id names no Notebook. */
export class NotebookNotFoundError extends Error {
  constructor(id: string) {
    super(`No Notebook with id ${id}.`);
    this.name = "NotebookNotFoundError";
  }
}

/** Thrown when a Notebook can't have the name asked for. */
export class NotebookNameError extends Error {
  constructor(readonly problem: NameProblem) {
    super(`A Notebook can't have that name: ${problem}.`);
    this.name = "NotebookNameError";
  }
}

const toNotebook = ({ id, name }: Notebook): Notebook => ({ id, name });

/** The Notebooks, in the order they were made. */
export async function list(): Promise<Notebook[]> {
  const rows = await getDb().select().from(notebooks).orderBy(asc(notebooks.seq));
  return rows.map(toNotebook);
}

/** Makes a Notebook. Refuses a name it can't have (NotebookNameError). */
export async function make(name: string): Promise<Notebook> {
  const named = await nameColumns(name, null);
  const [made] = await getDb()
    .insert(notebooks)
    .values({ id: crypto.randomUUID(), ...named, createdAt: new Date() })
    .returning();
  return toNotebook(made);
}

/** Gives a Notebook another name. Refuses one it can't have (NotebookNameError). */
export async function rename(id: string, name: string): Promise<Notebook> {
  const named = await nameColumns(name, id);
  const [renamed] = await getDb()
    .update(notebooks)
    .set(named)
    .where(eq(notebooks.id, id))
    .returning();
  if (renamed === undefined) {
    throw new NotebookNotFoundError(id);
  }
  return toNotebook(renamed);
}

/** The name as it is stored, checked against every Notebook but the one with `id`. */
async function nameColumns(name: string, id: string | null) {
  const others = (await list()).filter((notebook) => notebook.id !== id);
  const problem = nameProblem(
    name,
    others.map((notebook) => notebook.name),
  );
  if (problem !== null) {
    throw new NotebookNameError(problem);
  }
  return { name: cleanNotebookName(name), nameKey: notebookNameKey(name) };
}

/** Deletes a Notebook but none of its Notes, which are then in none. */
export async function remove(id: string): Promise<NotebookSnapshot> {
  return getDb().transaction(async (tx) => {
    const held = await tx.select({ id: notes.id }).from(notes).where(eq(notes.notebookId, id));
    // The foreign key takes the Notes out of it.
    const [notebook] = await tx.delete(notebooks).where(eq(notebooks.id, id)).returning();
    if (notebook === undefined) {
      throw new NotebookNotFoundError(id);
    }
    return { notebook, noteIds: held.map((note) => note.id) };
  });
}

/**
 * Puts a deleted Notebook back in its old place, with the Notes that were in
 * it, except those put in another one since. Refuses if its name was given to
 * another Notebook meanwhile (NotebookNameError). The snapshot has been
 * through the browser, so it is checked like any other input.
 */
export async function restore(snapshot: NotebookSnapshot): Promise<Notebook> {
  const { notebook, noteIds } = checkSnapshot(snapshot);
  const { id, seq, createdAt } = notebook;
  const named = await nameColumns(notebook.name, id);
  return getDb().transaction(async (tx) => {
    const [restored] = await tx
      .insert(notebooks)
      .values({ id, seq, createdAt, ...named })
      .returning();
    await tx
      .update(notes)
      .set({ notebookId: id })
      .where(and(inArray(notes.id, noteIds), isNull(notes.notebookId)));
    return toNotebook(restored);
  });
}

function checkSnapshot(snapshot: NotebookSnapshot): NotebookSnapshot {
  const { notebook, noteIds } = snapshot;
  if (
    typeof notebook?.id !== "string" ||
    !UUID.test(notebook.id) ||
    !Number.isSafeInteger(notebook.seq) ||
    typeof notebook.name !== "string" ||
    !(notebook.createdAt instanceof Date) ||
    !Array.isArray(noteIds) ||
    !noteIds.every((id) => typeof id === "string")
  ) {
    throw new Error("Not a Notebook snapshot.");
  }
  return snapshot;
}

/**
 * Puts a Note in a Notebook, or in none for null. Does nothing for a Note
 * nothing is stored of yet: it joins its Notebook with the write that starts it.
 * The Journal has no row here: an Entry stays in it, and nothing else goes in.
 */
export async function moveNote(noteId: string, notebookId: string | null): Promise<void> {
  if (notebookId !== null) {
    const [found] = await getDb().select().from(notebooks).where(eq(notebooks.id, notebookId));
    if (found === undefined) {
      throw new NotebookNotFoundError(notebookId);
    }
  }
  const [note] = await getDb()
    .select({ day: notes.journalDay })
    .from(notes)
    .where(eq(notes.id, noteId));
  if (note?.day != null) {
    if (notebookId !== null) {
      throw new Error("An Entry stays in the Journal.");
    }
    return;
  }
  await getDb().update(notes).set({ notebookId }).where(eq(notes.id, noteId));
}
