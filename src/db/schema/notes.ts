import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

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
 * updated_at is when the owner last changed the Note, which is the order the
 * list is in; seq settles ties, as for Tasks.
 */
export const notes = pgTable("notes", {
  id: text("id").primaryKey(),
  seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
  title: text("title").notNull().default(""),
  titleKey: text("title_key").unique(),
  body: text("body").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
