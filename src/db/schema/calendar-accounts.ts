import { boolean, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Calendar accounts (GLOSSARY.md): the Google accounts the owner connected,
 * and the Calendars each brings in. Only the Calendars module (src/calendars)
 * reads or writes these tables. Column types stay within Drizzle's portable
 * subset; seq keeps the order rows were added in.
 *
 * `shown` is the owner's switch for the whole account, over each Calendar's own.
 * `refreshToken` is Google's, encrypted with the app's secret; it never leaves
 * the server. `needsReconnect` is set when Google stops taking it.
 * `canWrite` is whether the owner let nexo write Events when they connected.
 */
export const calendarAccounts = pgTable("calendar_accounts", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
  email: text("email").notNull().unique(),
  refreshToken: text("refresh_token").notNull(),
  shown: boolean("shown").notNull().default(true),
  needsReconnect: boolean("needs_reconnect").notNull().default(false),
  canWrite: boolean("can_write").notNull().default(false),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  failedAt: timestamp("failed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * `events` is the provider cache: the calendar's Events from the last fetch
 * that worked, as JSON, instants or days (D12, ADR-0002). `colour` and
 * `shown` are the owner's, and a refresh leaves them alone. `editable` is
 * Google's word on whether the owner may change this calendar's Events.
 */
export const accountCalendars = pgTable(
  "account_calendars",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    seq: integer("seq").notNull().generatedByDefaultAsIdentity(),
    accountId: text("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    googleId: text("google_id").notNull(),
    name: text("name").notNull(),
    colour: text("colour").notNull(),
    shown: boolean("shown").notNull().default(true),
    editable: boolean("editable").notNull().default(false),
    events: text("events").notNull().default("[]"),
    failedAt: timestamp("failed_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("account_calendars_google_idx").on(table.accountId, table.googleId)],
);
