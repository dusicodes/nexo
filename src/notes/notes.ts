import { and, asc, desc, eq, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isLocalDate, type LocalDate } from "@/tasks/local-date";
import { notebooks, notes } from "@/db/schema";
import { isBlank } from "./blank";
import type { ExportedNote } from "./export-names";
import { firstLine } from "./first-line";
import { entryTitle, JOURNAL } from "./journal";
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
  /** The day it is the Entry for, in the Journal; null for any other Note. */
  day: LocalDate | null;
  /** When the owner last changed it, as an ISO instant. */
  editedAt: string;
  /** The Suggested title on offer while it is untitled, or null (suggested-titles.ts). */
  suggestedTitle: string | null;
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
 * `startOn` instead makes the Note it starts the Entry for that day, titled
 * with the date and in the Journal.
 */
export type NoteChanges = {
  title?: string;
  body?: string;
  startIn?: string | null;
  startOn?: LocalDate;
};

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

function toNote({ id, title, body, notebookId, journalDay, updatedAt, suggestedTitle }: Row): Note {
  return {
    id,
    title,
    body,
    notebookId,
    day: journalDay,
    editedAt: updatedAt.toISOString(),
    suggestedTitle,
  };
}

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A Note with something in it; one without is about to be thrown away (blank.ts). */
const kept = or(
  ne(sql`trim(${notes.body})`, ""),
  and(ne(notes.title, ""), isNull(notes.journalDay)),
);

/**
 * The Notes, most recently edited first; only the first `limit` if given. One
 * nothing is left in is not listed: it is about to be thrown away.
 */
export async function list(limit?: number): Promise<NoteListing[]> {
  const query = listed();
  return (await (limit === undefined ? query : query.limit(limit))).map(toListing);
}

/**
 * Every Note with something in it, oldest first, with its Notebook's name,
 * or "Journal" for an Entry:
 * what an export holds (issue #62). Oldest first keeps "Untitled 1" the same
 * Note from one export to the next.
 */
export async function everyNote(): Promise<ExportedNote[]> {
  const rows = await getDb()
    .select({
      title: notes.title,
      body: notes.body,
      notebook: notebooks.name,
      day: notes.journalDay,
      editedAt: notes.updatedAt,
    })
    .from(notes)
    .leftJoin(notebooks, eq(notes.notebookId, notebooks.id))
    .where(kept)
    .orderBy(asc(notes.createdAt), asc(notes.seq));
  // No Notebook may be called Journal (notebook-names.ts), so its folder is the Entries' own.
  return rows.map(({ day, notebook, ...note }) => ({
    ...note,
    notebook: day === null ? notebook : "Journal",
  }));
}

/** The Notes in a Notebook, or the Entries for JOURNAL, or every Note for null. */
const listed = (notebookId: string | null = null) =>
  getDb()
    .select()
    .from(notes)
    .where(
      and(
        kept,
        notebookId === null
          ? undefined
          : notebookId === JOURNAL
            ? isNotNull(notes.journalDay)
            : eq(notes.notebookId, notebookId),
      ),
    )
    // The Journal lists Entries by day, the latest first.
    .orderBy(
      ...(notebookId === JOURNAL ? [desc(notes.journalDay)] : []),
      desc(notes.updatedAt),
      desc(notes.seq),
    );

const toListing = (row: Row): NoteListing => ({
  id: row.id,
  title: row.title,
  firstLine: firstLine(row.body),
  notebookId: row.notebookId,
  day: row.journalDay,
  editedAt: row.updatedAt.toISOString(),
  suggestedTitle: row.suggestedTitle,
});

/**
 * The Notes that hold `query`, ignoring case: those with it in the title
 * first, then the rest, each most recently edited first. Looks in one
 * Notebook, in the Journal for JOURNAL, or in every Note for null.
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
  const day =
    before === undefined
      ? changes.startOn === undefined
        ? null
        : await freeDay(changes.startOn)
      : before.journalDay;
  const title =
    before === undefined && day !== null
      ? entryTitle(day)
      : changes.title === undefined
        ? (before?.title ?? "")
        : cleanTitle(changes.title);
  const body = changes.body ?? before?.body ?? "";
  if (before?.journalDay != null && title !== before.title) {
    throw new Error("An Entry's title is its day, so it can't be changed.");
  }
  if (before === undefined && isBlank({ title, body, day })) {
    return { note: null, renamed: null };
  }
  if (before !== undefined && before.title === title && before.body === body) {
    return { note: toNote(before), renamed: null };
  }

  const now = new Date();
  // Only what was asked for is set, so a title and a body saved at once never undo each other.
  const set = {
    ...(changes.title === undefined ? {} : titleColumns(title)),
    // A title typed replaces a Suggested title; one cleared lets another be made (suggested-titles.ts).
    ...(before !== undefined && before.title !== title
      ? { suggestedTitle: null, titleAsked: false }
      : {}),
    ...(changes.body === undefined ? {} : { body }),
    updatedAt: now,
  };
  try {
    return await getDb().transaction(async (tx) => {
      const notebookId = day === null ? await existingNotebook(changes.startIn ?? null, tx) : null;
      await tx
        .insert(notes)
        .values({
          id,
          ...titleColumns(title),
          body,
          notebookId,
          journalDay: day,
          createdAt: now,
          updatedAt: now,
        })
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

/**
 * `day` if its Entry can be started: the day has none yet, and no other Note
 * has its title. Otherwise null, and what is written is kept as a plain Note.
 */
async function freeDay(day: LocalDate): Promise<LocalDate | null> {
  const [taken] = await getDb()
    .select({ id: notes.id })
    .from(notes)
    .where(or(eq(notes.journalDay, day), eq(notes.titleKey, titleKey(entryTitle(day)))));
  return taken === undefined ? day : null;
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

/** The titles of every titled Note but `id`. */
export async function otherTitles(id: string): Promise<string[]> {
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
 * Note took its title meanwhile, and in no Notebook if its own is gone. An
 * Entry whose day has another Entry by then comes back as a plain Note. The snapshot may have travelled through the
 * browser, so it is checked like any other input.
 */
export async function restore(snapshot: NoteSnapshot): Promise<Note> {
  const checked = checkSnapshot(snapshot);
  const title =
    checked.title === "" ? "" : freeTitle(checked.title, await otherTitles(checked.id));
  // An Entry whose day or title was taken meanwhile comes back as a plain Note.
  const day =
    checked.journalDay !== null && title === checked.title
      ? await freeDay(checked.journalDay)
      : null;
  const [restored] = await getDb()
    .insert(notes)
    .values({
      ...checked,
      ...titleColumns(title),
      journalDay: day,
      notebookId: await existingNotebook(checked.notebookId, getDb()),
    })
    .returning();
  return toNote(restored);
}

function checkSnapshot(snapshot: NoteSnapshot) {
  const { id, seq, title, body, notebookId, journalDay, createdAt, updatedAt } = snapshot;
  if (
    !(journalDay === null || isLocalDate(journalDay)) ||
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
  return {
    id,
    seq,
    title: cleanTitle(title),
    body,
    notebookId,
    journalDay,
    createdAt,
    updatedAt,
  };
}

/** Throws a Note away if nothing is left in it (blank.ts), as when the owner leaves it empty. */
export async function discardIfEmpty(id: string): Promise<void> {
  const [row] = await getDb().select().from(notes).where(eq(notes.id, id));
  if (row !== undefined && isBlank({ ...row, day: row.journalDay })) {
    await getDb().delete(notes).where(eq(notes.id, id));
  }
}
