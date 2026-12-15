import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { googleLinks } from "@/db/schema";

/**
 * The links between nexo's Events and Tasks and the Google Events they were
 * pushed as (GLOSSARY.md, Pushed). Only the Calendars module reads or writes
 * them (src/db/schema/google-links.ts).
 */

export type ItemKind = "event" | "task";

/** One Pushed item: what it is, and the Calendar it was pushed to. */
export type PushedItem = { kind: ItemKind; itemId: string; calendarId: string };

/** Every Pushed item. */
export async function all(): Promise<PushedItem[]> {
  const rows = await getDb().select().from(googleLinks);
  return rows.map(({ kind, itemId, calendarId }) => ({ kind: kind as ItemKind, itemId, calendarId }));
}

/** The Google Events that are Pushed items, as `calendarId:googleEventId`. */
export async function googleEventIds(): Promise<Set<string>> {
  const rows = await getDb().select().from(googleLinks);
  return new Set(rows.map((row) => `${row.calendarId}:${row.googleEventId}`));
}

/** The link of one item, or undefined when it is local only. */
export async function find(kind: ItemKind, itemId: string) {
  const [row] = await getDb()
    .select()
    .from(googleLinks)
    .where(and(eq(googleLinks.kind, kind), eq(googleLinks.itemId, itemId)));
  return row;
}

/** Links an item to the Google Event it was pushed as. */
export async function add(link: { kind: ItemKind; itemId: string; calendarId: string; googleEventId: string }) {
  await getDb().insert(googleLinks).values(link);
}
