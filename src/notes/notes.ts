import { and, asc, desc, eq, isNotNull, like, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { notebooks, notes } from "@/db/schema";
import { isBlank } from "./blank";
import type { ExportedNote } from "./export-names";
import { firstLine } from "./first-line";
import { lineLinkingTo, renameLinks } from "./links";
import { searchIn, type Found } from "./search";
import { cleanTitle, freeTitle, titleKey } from "./titles";

/**
 * The Notes module: the only code that reads or writes Notes (GLOSSARY.md).
 * The Notes page and, later, the assistant's tools both go through it. Its
 * Notebooks are in notebooks.ts.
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
  /** The Notebook it is in, or null for none. */
  notebookId: string | null;
  /** When the owner last changed it, as an ISO instant. */
  editedAt: string;
};

/** A Note as a list shows it. */
export type NoteListing = Omit<Note, "body"> & {
  /** The first words of the body, without Markdown marks; empty when there are none. */
  firstLine: string;
};

/** A Note a search found, with where. */
export type FoundNote = NoteListing & { found: Found };

/**
 * What to change in a Note; what is left out stays as it is. `startIn` is the
 * Notebook the Note joins if this write starts it, and means nothing after
 * that: a stored Note changes Notebook only by being moved (notebooks.ts).
 */
export type NoteChanges = { title?: string; body?: string; startIn?: string | null };

/**
 * A rename that rewrote Links, with what `undoRename` needs to take it back:
 * the bodies that linked to the Note, as they were.
 */
export type Renamed = {
  id: string;
  from: string;
  to: string;
  linking: { id: string; body: string }[];
};

/** What a write came to. `note` is null when nothing was stored; `renamed` when no Link changed. */
export type Written = { note: Note | null; renamed: Renamed | null };

/** A Note that links to another, with the words of the line the Link is in. */
export type Backlink = { id: string; title: string; firstLine: string; line: string };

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

function toNote({ id, title, body, notebookId, updatedAt }: Row): Note {
  return { id, title, body, notebookId, editedAt: updatedAt.toISOString() };
}

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The Notes, most recently edited first; only the first `limit` if given. One
 * nothing is left in is not listed: it is about to be thrown away.
 */
export async function list(limit?: number): Promise<NoteListing[]> {
  const query = listed();
  return (await (limit === undefined ? query : query.limit(limit))).map(toListing);
}

/**
 * Every Note with something in it, oldest first, with its Notebook's name:
 * what an export holds (issue #62). Oldest first keeps "Untitled 1" the same
 * Note from one export to the next.
 */
export async function everyNote(): Promise<ExportedNote[]> {
  const rows = await getDb()
    .select({
      title: notes.title,
      body: notes.body,
      notebook: notebooks.name,
      editedAt: notes.updatedAt,
    })
    .from(notes)
    .leftJoin(notebooks, eq(notes.notebookId, notebooks.id))
    .where(or(ne(notes.title, ""), ne(sql`trim(${notes.body})`, "")))
    .orderBy(asc(notes.createdAt), asc(notes.seq));
  return rows;
}

const listed = (notebookId: string | null = null) =>
  getDb()
    .select()
    .from(notes)
    .where(
      and(
        or(ne(notes.title, ""), ne(sql`trim(${notes.body})`, "")),
        notebookId === null ? undefined : eq(notes.notebookId, notebookId),
      ),
    )
    .orderBy(desc(notes.updatedAt), desc(notes.seq));

const toListing = (row: Row): NoteListing => ({
  id: row.id,
  title: row.title,
  firstLine: firstLine(row.body),
  notebookId: row.notebookId,
  editedAt: row.updatedAt.toISOString(),
});

/**
 * The Notes that hold `query`, ignoring case: those with it in the title
 * first, then the rest, each most recently edited first. Looks in one
 * Notebook, or in every Note for null.
 */
export async function search(query: string, notebookId: string | null): Promise<FoundNote[]> {
  return searchIn(await listed(notebookId), query).map(({ note, found }) => ({
    ...toListing(note),
    found,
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
 * with this id yet. Starting one with nothing in it stores nothing. A new
 * title in place of an old one also rewrites every Link to the Note, at once
 * or not at all. Refuses a title another Note has (TitleTakenError), leaving
 * everything as it was.
 */
export async function write(id: string, changes: NoteChanges): Promise<Written> {
  if (!UUID.test(id)) {
    throw new Error(`Not a Note id: ${id}`);
  }
  const [before] = await getDb().select().from(notes).where(eq(notes.id, id));
  const title = changes.title === undefined ? (before?.title ?? "") : cleanTitle(changes.title);
  const body = changes.body ?? before?.body ?? "";
  if (before === undefined && isBlank({ title, body })) {
    return { note: null, renamed: null };
  }
  if (before !== undefined && before.title === title && before.body === body) {
    return { note: toNote(before), renamed: null };
  }

  const now = new Date();
  // Only what was asked for is set, so a title and a body saved at once never undo each other.
  const set = {
    ...(changes.title === undefined ? {} : titleColumns(title)),
    ...(changes.body === undefined ? {} : { body }),
    updatedAt: now,
  };
  try {
    return await getDb().transaction(async (tx) => {
      const notebookId = await existingNotebook(changes.startIn ?? null, tx);
      await tx
        .insert(notes)
        .values({ id, ...titleColumns(title), body, notebookId, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({ target: notes.id, set });
      const from = before?.title ?? "";
      const linking =
        from === "" || title === "" || from === title ? [] : await rewriteLinks(tx, from, title);
      const [written] = await tx.select().from(notes).where(eq(notes.id, id));
      return {
        note: toNote(written),
        renamed: linking.length === 0 ? null : { id, from, to: title, linking },
      };
    });
  } catch (error) {
    // The database holds the rule that titles are unique; this only says it better.
    const taken = await otherTitles(id);
    const free = freeTitle(title, taken);
    throw title !== "" && free !== title ? new TitleTakenError(title, free) : error;
  }
}

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** `id` if there is such a Notebook, else null: one deleted meanwhile must not cost the owner the Note. */
async function existingNotebook(
  id: string | null,
  db: Pick<Transaction, "select">,
): Promise<string | null> {
  if (id === null) {
    return null;
  }
  const [found] = await db.select().from(notebooks).where(eq(notebooks.id, id));
  return found?.id ?? null;
}

/**
 * Points every Link to `from` at `to`, and returns the bodies it changed as
 * they were. The owner did not edit those Notes, so they keep their place.
 */
async function rewriteLinks(tx: Transaction, from: string, to: string) {
  const changed: { id: string; body: string }[] = [];
  for (const { id, body } of await tx.select().from(notes).where(like(notes.body, "%[[%"))) {
    const rewritten = renameLinks(body, from, to);
    if (rewritten !== body) {
      await tx.update(notes).set({ body: rewritten }).where(eq(notes.id, id));
      changed.push({ id, body });
    }
  }
  return changed;
}

/**
 * Takes a rename back: the Note has its old title again, and so do the Links
 * the rename rewrote. A body written in since keeps its new words. Refuses if
 * another Note has the old title by now (TitleTakenError). `renamed` has been
 * through the browser, so it is checked like any other input.
 */
export async function undoRename(renamed: Renamed): Promise<Note> {
  const { id, to, linking } = checkRenamed(renamed);
  const from = cleanTitle(renamed.from);
  const taken = await otherTitles(id);
  if (freeTitle(from, taken) !== from) {
    throw new TitleTakenError(from, freeTitle(from, taken));
  }
  await find(id);
  return getDb().transaction(async (tx) => {
    const [note] = await tx
      .update(notes)
      .set(titleColumns(from))
      .where(eq(notes.id, id))
      .returning();
    for (const before of linking) {
      const [now] = await tx.select().from(notes).where(eq(notes.id, before.id));
      if (now !== undefined) {
        const untouched = now.body === renameLinks(before.body, from, to);
        const body = untouched ? before.body : renameLinks(now.body, to, from);
        await tx.update(notes).set({ body }).where(eq(notes.id, now.id));
      }
    }
    return toNote(note);
  });
}

function checkRenamed(renamed: Renamed): Renamed {
  const { id, from, to, linking } = renamed;
  if (
    ![id, from, to].every((text) => typeof text === "string" && text !== "") ||
    !Array.isArray(linking) ||
    !linking.every((note) => typeof note?.id === "string" && typeof note.body === "string")
  ) {
    throw new Error("Not a rename.");
  }
  return renamed;
}

/**
 * The other Notes that link to a Note, most recently edited first. None for a
 * Note without a title, or one nothing is stored of yet: no Link can name it.
 */
export async function backlinks(id: string): Promise<Backlink[]> {
  const [note] = await getDb().select().from(notes).where(eq(notes.id, id));
  if (note === undefined || note.title === "") {
    return [];
  }
  const { title } = note;
  const rows = await getDb()
    .select()
    .from(notes)
    .where(and(ne(notes.id, id), like(notes.body, "%[[%")))
    .orderBy(desc(notes.updatedAt), desc(notes.seq));
  return rows.flatMap((row) => {
    const line = lineLinkingTo(row.body, title);
    return line === null
      ? []
      : [{ id: row.id, title: row.title, firstLine: firstLine(row.body), line }];
  });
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
 * Note took its title meanwhile, and in no Notebook if its own is gone. The snapshot may have travelled through the
 * browser, so it is checked like any other input.
 */
export async function restore(snapshot: NoteSnapshot): Promise<Note> {
  const checked = checkSnapshot(snapshot);
  const title =
    checked.title === "" ? "" : freeTitle(checked.title, await otherTitles(checked.id));
  const [restored] = await getDb()
    .insert(notes)
    .values({
      ...checked,
      ...titleColumns(title),
      notebookId: await existingNotebook(checked.notebookId, getDb()),
    })
    .returning();
  return toNote(restored);
}

function checkSnapshot(snapshot: NoteSnapshot) {
  const { id, seq, title, body, notebookId, createdAt, updatedAt } = snapshot;
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    !Number.isSafeInteger(seq) ||
    typeof title !== "string" ||
    typeof body !== "string" ||
    !(notebookId === null || typeof notebookId === "string") ||
    !(createdAt instanceof Date) ||
    !(updatedAt instanceof Date)
  ) {
    throw new Error("Not a Note snapshot.");
  }
  return { id, seq, title: cleanTitle(title), body, notebookId, createdAt, updatedAt };
}

/** Throws a Note away if it has no title and no body, as when the owner leaves it empty. */
export async function discardIfEmpty(id: string): Promise<void> {
  const [row] = await getDb().select().from(notes).where(eq(notes.id, id));
  if (row !== undefined && isBlank(row)) {
    await getDb().delete(notes).where(eq(notes.id, id));
  }
}
