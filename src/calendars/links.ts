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

export type Link = PushedItem & { googleEventId: string; zone: string };

const toLink = (row: typeof googleLinks.$inferSelect): Link => ({
  kind: row.kind as ItemKind,
  itemId: row.itemId,
  calendarId: row.calendarId,
  googleEventId: row.googleEventId,
  zone: row.zone,
});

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

/** The links of one Calendar's Pushed items. */
export async function forCalendar(calendarId: string): Promise<Link[]> {
  const rows = await getDb().select().from(googleLinks).where(eq(googleLinks.calendarId, calendarId));
  return rows.map(toLink);
}

/** The link of one item, or undefined when it is local only. */
export async function find(kind: ItemKind, itemId: string): Promise<Link | undefined> {
  const [row] = await getDb()
    .select()
    .from(googleLinks)
    .where(and(eq(googleLinks.kind, kind), eq(googleLinks.itemId, itemId)));
  return row === undefined ? undefined : toLink(row);
}

/** Links an item to the Google Event it was pushed as. */
export async function add(link: Link): Promise<void> {
  await getDb().insert(googleLinks).values(link);
}

/** Notes the zone an item was last written in. */
export async function setZone(kind: ItemKind, itemId: string, zone: string): Promise<void> {
  await getDb()
    .update(googleLinks)
    .set({ zone })
    .where(and(eq(googleLinks.kind, kind), eq(googleLinks.itemId, itemId)));
}

/** Makes an item local only again. Nothing in Google changes. */
export async function remove(kind: ItemKind, itemId: string): Promise<void> {
  await getDb().delete(googleLinks).where(and(eq(googleLinks.kind, kind), eq(googleLinks.itemId, itemId)));
}
