import { desc, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { notes } from "@/db/schema";
import { isBlank } from "./blank";
import { firstLine } from "./first-line";
import { cleanTitle, freeTitle, titleKey } from "./titles";

/**
 * The Notes module: the only code that reads or writes Notes (GLOSSARY.md).
 * The Notes page and, later, the assistant's tools both go through it.
 *
 * A Note's id is made by whoever starts it, so a page can save a new Note the
 * same way as any other: the first write that holds something starts it.
 */

/** A Note as it is opened. */
export type Note = {
  id: string;
  /** Empty while the Note is untitled. */
  title: string;
  /** Markdown, exactly as written (ADR-0004). */
  body: string;
  /** When the owner last changed it, as an ISO instant. */
  editedAt: string;
};

/** A Note as a list shows it. */
export type NoteListing = Omit<Note, "body"> & {
  /** The first words of the body, without Markdown marks; empty when there are none. */
  firstLine: string;
};

/** What to change in a Note; what is left out stays as it is. */
export type NoteChanges = { title?: string; body?: string };

type Row = typeof notes.$inferSelect;

/**
 * Everything stored about a Note, as `delete` returns it. Handing it to
 * `restore` puts the Note back with the same id, text and place.
 */
export type NoteSnapshot = Row;

/** Thrown when an id names no stored Note. */
export class NoteNotFoundError extends Error {
  constructor(id: string) {
    super(`No Note with id ${id}.`);
    this.name = "NoteNotFoundError";
  }
}

/** Thrown when a Note would get a title another Note has; `free` is one it could have. */
export class TitleTakenError extends Error {
  constructor(
    readonly title: string,
    readonly free: string,
  ) {
    super(`Another Note is already called "${title}".`);
    this.name = "TitleTakenError";
  }
}

function toNote({ id, title, body, updatedAt }: Row): Note {
  return { id, title, body, editedAt: updatedAt.toISOString() };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The Notes, most recently edited first; only the first `limit` if given. One
 * nothing is left in is not listed: it is about to be thrown away.
 */
export async function list(limit?: number): Promise<NoteListing[]> {
  const query = getDb()
    .select()
    .from(notes)
    .where(or(ne(notes.title, ""), ne(sql`trim(${notes.body})`, "")))
    .orderBy(desc(notes.updatedAt), desc(notes.seq));
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    firstLine: firstLine(row.body),
    editedAt: row.updatedAt.toISOString(),
  }));
}

/** One Note, to open it. */
export async function get(id: string): Promise<Note> {
  return toNote(await find(id));
}

async function find(id: string): Promise<Row> {
  const [row] = await getDb().select().from(notes).where(eq(notes.id, id));
  if (row === undefined) {
    throw new NoteNotFoundError(id);
  }
  return row;
}

/**
 * Saves what the owner wrote in a Note, starting the Note if there is none
 * with this id yet. Starting one with nothing in it stores nothing, and
 * returns null. Refuses a title another Note has (TitleTakenError), leaving
 * the Note as it was.
 */
export async function write(id: string, changes: NoteChanges): Promise<Note | null> {
  if (!UUID.test(id)) {
    throw new Error(`Not a Note id: ${id}`);
  }
  const [before] = await getDb().select().from(notes).where(eq(notes.id, id));
  const title = changes.title === undefined ? (before?.title ?? "") : cleanTitle(changes.title);
  const body = changes.body ?? before?.body ?? "";
  if (before === undefined && isBlank({ title, body })) {
    return null;
  }
  if (before !== undefined && before.title === title && before.body === body) {
    return toNote(before);
  }

  const now = new Date();
  // Only what was asked for is set, so a title and a body saved at once never undo each other.
  const set = {
    ...(changes.title === undefined ? {} : titleColumns(title)),
    ...(changes.body === undefined ? {} : { body }),
    updatedAt: now,
  };
  try {
    const [written] = await getDb()
      .insert(notes)
      .values({ id, ...titleColumns(title), body, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: notes.id, set })
      .returning();
    return toNote(written);
  } catch (error) {
    // The database holds the rule that titles are unique; this only says it better.
    const taken = await otherTitles(id);
    const free = freeTitle(title, taken);
    throw title !== "" && free !== title ? new TitleTakenError(title, free) : error;
  }
}

const titleColumns = (title: string) => ({
  title,
  titleKey: title === "" ? null : titleKey(title),
});

async function otherTitles(id: string): Promise<string[]> {
  const rows = await getDb()
    .select({ id: notes.id, title: notes.title })
    .from(notes)
    .where(isNotNull(notes.titleKey));
  return rows.filter((row) => row.id !== id).map((row) => row.title);
}

/** Deletes a Note and returns its snapshot, so the delete can be undone. */
async function deleteNote(id: string): Promise<NoteSnapshot> {
  const [deleted] = await getDb().delete(notes).where(eq(notes.id, id)).returning();
  if (deleted === undefined) {
    throw new NoteNotFoundError(id);
  }
  return deleted;
}

// `delete` is a reserved word, so it cannot name a function declaration.
export { deleteNote as delete };

/**
 * Puts a deleted Note back from its snapshot, under a free title if another
 * Note took its title meanwhile. The snapshot may have travelled through the
 * browser, so it is checked like any other input.
 */
export async function restore(snapshot: NoteSnapshot): Promise<Note> {
  const checked = checkSnapshot(snapshot);
  const title =
    checked.title === "" ? "" : freeTitle(checked.title, await otherTitles(checked.id));
  const [restored] = await getDb()
    .insert(notes)
    .values({ ...checked, ...titleColumns(title) })
    .returning();
  return toNote(restored);
}

function checkSnapshot({ id, seq, title, body, createdAt, updatedAt }: NoteSnapshot) {
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    !Number.isSafeInteger(seq) ||
    typeof title !== "string" ||
    typeof body !== "string" ||
    !(createdAt instanceof Date) ||
    !(updatedAt instanceof Date)
  ) {
    throw new Error("Not a Note snapshot.");
  }
  return { id, seq, title: cleanTitle(title), body, createdAt, updatedAt };
}

/** Throws a Note away if it has no title and no body, as when the owner leaves it empty. */
export async function discardIfEmpty(id: string): Promise<void> {
  const [row] = await getDb().select().from(notes).where(eq(notes.id, id));
  if (row !== undefined && isBlank(row)) {
    await getDb().delete(notes).where(eq(notes.id, id));
  }
}
