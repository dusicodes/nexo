import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Events made in nexo (GLOSSARY.md, Event). Only the Events module
 * (src/events) reads or writes this table.
 *
 * Times are the owner's wall-clock time with no time zone (D12, ADR-0002):
 * a local day as `YYYY-MM-DD` text and a start and end as `HH:MM` text on
 * that day, so "Gym at 10:00" stays at 10:00 wherever the owner is. An Event
 * starts and ends on the same day; an end of "24:00" is that day's midnight.
 * Column types stay within Drizzle's portable subset, like the tasks table.
 *
 * A repeating Event (issue #53) is one row: `day`, `start` and `end` are its
 * first occurrence, `rule` its RRULE text (null for an Event that does not
 * repeat), and `exceptions` a JSON list of the occurrences that were cancelled
 * or given their own title or times (src/calendar/repeat.ts, Exception).
 */
export const events = pgTable("events", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  title: text("title").notNull(),
  day: text("day").notNull(),
  start: text("start").notNull(),
  end: text("end").notNull(),
  rule: text("rule"),
  exceptions: text("exceptions").notNull().default("[]"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
