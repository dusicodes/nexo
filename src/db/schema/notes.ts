import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { notebooks } from "./notebooks";

/**
 * Notes (see GLOSSARY.md). Only the Notes module (src/notes) reads or writes
 * this table.
 *
 * body is Markdown text (ADR-0004). title is empty for an untitled Note.
 * title_key is the title as it is compared, ignoring case, and null while the
 * Note is untitled, so the unique rule holds for titled Notes only. It is
 * worked out in src/notes/titles.ts rather than by an expression index, which
 * is outside Drizzle's portable subset.
 *
 * notebook_id is the one Notebook the Note is in, null for none; deleting the
 * Notebook keeps the Note.
 *
 * journal_day makes the Note the Entry for that local day (D11, `YYYY-MM-DD`)
 * in the Journal, which is no Notebook row; null for any other Note. Unique,
 * so a day has at most one Entry. An Entry is in no Notebook.
 *
 * suggested_title is the Suggested title on offer for an untitled Note, null
 * when there is none (issue #64, ADR-0005). title_asked says one has been made
 * for the Note since it was last untitled, so it is made once; clearing the
 * title, or switching Suggested titles off, lets it be made again.
 *
 * updated_at is when the owner last changed the Note, which is the order the
 * list is in; seq settles ties, as for Tasks.
 */
export const notes = pgTable("notes", {
  id: text("id").primaryKey(),
  seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
  title: text("title").notNull().default(""),
  titleKey: text("title_key").unique(),
  body: text("body").notNull().default(""),
  notebookId: text("notebook_id").references(() => notebooks.id, { onDelete: "set null" }),
  journalDay: text("journal_day").unique(),
  suggestedTitle: text("suggested_title"),
  titleAsked: boolean("title_asked").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
