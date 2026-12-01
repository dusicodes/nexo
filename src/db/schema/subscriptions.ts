import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Subscriptions (GLOSSARY.md): calendar links (iCal/ICS) the owner pasted,
 * each a read-only Calendar. Only the Calendars module (src/calendars) reads
 * or writes this table.
 *
 * `ics` is the provider cache: the calendar text from the last fetch that
 * worked, kept when a later fetch fails and deleted with the row. Its Events
 * are read out of it as instants or days (D12, ADR-0002) for the range the
 * Calendar shows, since repeating Events are expanded per range. `colour`
 * names one of the Calendar colour tokens in globals.css. seq keeps the order
 * they were added in, as for Tasks. Column types stay within Drizzle's
 * portable subset.
 */
export const subscriptions = pgTable("subscriptions", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  colour: text("colour").notNull(),
  shown: boolean("shown").notNull().default(true),
  ics: text("ics"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  failedAt: timestamp("failed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
