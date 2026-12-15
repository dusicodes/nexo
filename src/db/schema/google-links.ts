import { pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { accountCalendars } from "./calendar-accounts";

/**
 * Pushed items (GLOSSARY.md, Pushed): an Event or timed Task nexo wrote to a
 * Google Calendar, and the Google Event it stays linked to. Only the Calendars
 * module (src/calendars) reads or writes this table, so the Events and Tasks
 * modules know nothing about Google. `kind` is "event" or "task" and `itemId`
 * its id. Disconnecting an account deletes its Calendars and so these links,
 * which leaves the items in nexo as local only.
 */
export const googleLinks = pgTable(
  "google_links",
  {
    kind: text("kind").notNull(),
    itemId: text("item_id").notNull(),
    calendarId: text("calendar_id")
      .notNull()
      .references(() => accountCalendars.id, { onDelete: "cascade" }),
    googleEventId: text("google_event_id").notNull(),
    // The owner's time zone when it was written: Google's times are read back in it (ADR-0002).
    zone: text("zone").notNull().default("UTC"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.itemId] }),
    uniqueIndex("google_links_event_idx").on(table.calendarId, table.googleEventId),
  ],
);
