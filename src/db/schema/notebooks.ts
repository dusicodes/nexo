import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Notebooks (see GLOSSARY.md), in the order they were made (seq). Only the
 * Notes module (src/notes) reads or writes this table.
 *
 * name_key is the name as it is compared, ignoring case, worked out in
 * src/notes/notebook-names.ts for the same reason as notes.title_key.
 */
export const notebooks = pgTable("notebooks", {
  id: text("id").primaryKey(),
  seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});
