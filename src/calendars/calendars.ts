import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings, subscriptions } from "@/db/schema";
import {
  isCalendarColour,
  nextColour,
  NEXO_COLOUR,
  type CalendarColour,
} from "@/calendar/colours";
import {
  eventsBetween as expand,
  NotACalendarError,
  parseCalendar,
  type OutsideEvent,
  type ParsedCalendar,
} from "@/calendar/ics";

/**
 * The Calendars module: the only code that reads or writes the owner's
 * Calendars (GLOSSARY.md, Calendar) other than nexo's own Events, which the
 * Events module keeps. It holds nexo's own Calendar's on/off switch and the
 * Subscriptions: adding one fetches its link on the server (the browser
 * cannot, because of CORS), and refreshing keeps the last copy that worked
 * when a fetch fails. Their Events are read from that copy for any range, as
 * instants or days (D12, ADR-0002).
 */

/** The id of nexo's own Calendar, the default one, which is always there. */
export const NEXO_CALENDAR_ID = "nexo";

export type NexoCalendar = {
  kind: "nexo";
  id: typeof NEXO_CALENDAR_ID;
  name: string;
  colour: CalendarColour;
  shown: boolean;
};

export type SubscriptionCalendar = {
  kind: "subscription";
  id: string;
  name: string;
  colour: CalendarColour;
  shown: boolean;
  url: string;
  /** ISO instant of the last fetch that worked. */
  fetchedAt: string | null;
  /** True when the latest fetch failed, so the Events shown are the copy from fetchedAt. */
  failing: boolean;
};

export type Calendar = NexoCalendar | SubscriptionCalendar;

/** An Event from a Subscription, with the Calendar it belongs to. */
export type SubscriptionEvent = OutsideEvent & { calendarId: string };

/** Thrown when a link is not an http(s) or webcal URL. */
export class InvalidSubscriptionUrlError extends Error {
  constructor(url: string) {
    super(`Not a calendar link: ${url}`);
    this.name = "InvalidSubscriptionUrlError";
  }
}

/** Thrown when a link cannot be fetched, or does not give a calendar. */
export class SubscriptionFetchError extends Error {
  constructor(
    readonly reason: "unreachable" | "not-a-calendar",
    detail: string,
  ) {
    super(`Couldn't read the calendar: ${detail}`);
    this.name = "SubscriptionFetchError";
  }
}

/** Thrown when a Calendar would be renamed to nothing. */
export class BlankCalendarNameError extends Error {
  constructor() {
    super("A Calendar needs a name.");
    this.name = "BlankCalendarNameError";
  }
}

/** Thrown for a colour that is not one of the Calendar colours. */
export class UnknownCalendarColourError extends Error {
  constructor(colour: unknown) {
    super(`Not a Calendar colour: ${String(colour)}`);
    this.name = "UnknownCalendarColourError";
  }
}

/** Thrown when an id names no Calendar that can be changed this way. */
export class CalendarNotFoundError extends Error {
  constructor(id: string) {
    super(`No Subscription with id ${id}.`);
    this.name = "CalendarNotFoundError";
  }
}

const NEXO_SHOWN_KEY = "calendar.nexo.shown";

type SubscriptionRow = typeof subscriptions.$inferSelect;

function toCalendar(row: SubscriptionRow): SubscriptionCalendar {
  return {
    kind: "subscription",
    id: row.id,
    name: row.name,
    colour: isCalendarColour(row.colour) ? row.colour : NEXO_COLOUR,
    shown: row.shown,
    url: row.url,
    fetchedAt: row.fetchedAt?.toISOString() ?? null,
    failing: row.failedAt !== null && (row.fetchedAt === null || row.failedAt > row.fetchedAt),
  };
}

async function nexoShown(): Promise<boolean> {
  const [row] = await getDb().select().from(settings).where(eq(settings.key, NEXO_SHOWN_KEY));
  return row === undefined ? true : row.value !== false;
}

async function subscriptionRows(): Promise<SubscriptionRow[]> {
  return getDb().select().from(subscriptions).orderBy(asc(subscriptions.seq));
}

/** Every Calendar: nexo's own first, then the Subscriptions in the order they were added. */
export async function list(): Promise<Calendar[]> {
  const nexo: NexoCalendar = {
    kind: "nexo",
    id: NEXO_CALENDAR_ID,
    name: "nexo",
    colour: NEXO_COLOUR,
    shown: await nexoShown(),
  };
  return [nexo, ...(await subscriptionRows()).map(toCalendar)];
}

/** A pasted link as it will be fetched: trimmed, with webcal:// read as https://. */
function cleanUrl(url: string): string {
  const trimmed = typeof url === "string" ? url.trim() : "";
  const fetched = trimmed.replace(/^webcals?:\/\//i, "https://");
  let parsed: URL;
  try {
    parsed = new URL(fetched);
  } catch {
    throw new InvalidSubscriptionUrlError(trimmed);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new InvalidSubscriptionUrlError(trimmed);
  }
  return parsed.toString();
}

function cleanName(name: string): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed === "") {
    throw new BlankCalendarNameError();
  }
  return trimmed;
}

function checkColour(colour: unknown): CalendarColour {
  if (!isCalendarColour(colour)) {
    throw new UnknownCalendarColourError(colour);
  }
  return colour;
}

const FETCH_TIMEOUT_MS = 15_000;
/** Larger than any real calendar; stops a wrong link from filling the database. */
const MAX_CALENDAR_BYTES = 10 * 1024 * 1024;

/** Fetches a link and checks it gives a calendar; returns its text and what it reads as. */
async function fetchCalendar(url: string): Promise<{ text: string; calendar: ParsedCalendar }> {
  let text: string;
  try {
    const response = await fetch(url, {
      headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.5" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (Number(response.headers.get("content-length") ?? 0) > MAX_CALENDAR_BYTES) {
      throw new Error("too large");
    }
    text = await response.text();
  } catch (error) {
    throw new SubscriptionFetchError("unreachable", error instanceof Error ? error.message : String(error));
  }
  if (text.length > MAX_CALENDAR_BYTES) {
    throw new SubscriptionFetchError("unreachable", "too large");
  }
  try {
    return { text, calendar: parseCalendar(text) };
  } catch (error) {
    if (error instanceof NotACalendarError) {
      throw new SubscriptionFetchError("not-a-calendar", url);
    }
    throw error;
  }
}

// Parsing is the slow part of reading Events, so each Subscription's copy is
// parsed once per fetch. Keyed by id; a new fetch replaces the entry.
const parsed = new Map<string, { fetchedAt: number; calendar: ParsedCalendar }>();

/**
 * Adds a Subscription from a pasted link. The link is fetched first, so a
 * link that does not give a calendar is refused and nothing is saved. A
 * blank name takes the name the calendar gives itself, or the link's host; a
 * missing colour takes the first one no Calendar has yet.
 */
export async function subscribe(input: {
  url: string;
  name?: string;
  colour?: CalendarColour;
}): Promise<SubscriptionCalendar> {
  const url = cleanUrl(input.url);
  const colour =
    input.colour === undefined
      ? nextColour((await list()).map((calendar) => calendar.colour))
      : checkColour(input.colour);
  const { text, calendar } = await fetchCalendar(url);
  const typed = typeof input.name === "string" ? input.name.trim() : "";
  const name = typed || calendar.name || new URL(url).hostname;
  const [row] = await getDb()
    .insert(subscriptions)
    .values({ name, url, colour, ics: text, fetchedAt: new Date() })
    .returning();
  parsed.set(row.id, { fetchedAt: row.fetchedAt!.getTime(), calendar });
  return toCalendar(row);
}

async function update(id: string, values: Partial<SubscriptionRow>): Promise<SubscriptionCalendar> {
  const [row] = await getDb()
    .update(subscriptions)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(subscriptions.id, id))
    .returning();
  if (row === undefined) {
    throw new CalendarNotFoundError(id);
  }
  return toCalendar(row);
}

/** Gives a Subscription a new name. nexo's own Calendar keeps its name. */
export async function rename(id: string, name: string): Promise<SubscriptionCalendar> {
  return update(id, { name: cleanName(name) });
}

/** Gives a Subscription a new colour. nexo's own Calendar keeps its colour. */
export async function recolour(id: string, colour: CalendarColour): Promise<SubscriptionCalendar> {
  return update(id, { colour: checkColour(colour) });
}

/** Switches a Calendar, nexo's own included, on or off. The choice is kept. */
export async function setShown(id: string, shown: boolean): Promise<void> {
  if (typeof shown !== "boolean") {
    throw new Error("Shown must be true or false.");
  }
  if (id === NEXO_CALENDAR_ID) {
    await getDb()
      .insert(settings)
      .values({ key: NEXO_SHOWN_KEY, value: shown })
      .onConflictDoUpdate({ target: settings.key, set: { value: shown, updatedAt: new Date() } });
    return;
  }
  await update(id, { shown });
}

/** Removes a Subscription and its cached copy. */
export async function unsubscribe(id: string): Promise<void> {
  const [deleted] = await getDb().delete(subscriptions).where(eq(subscriptions.id, id)).returning();
  if (deleted === undefined) {
    throw new CalendarNotFoundError(id);
  }
  parsed.delete(id);
}

/**
 * Fetches every Subscription last tried more than `staleAfterMs` ago (all of
 * them, by default). A fetch that works replaces the cached copy; one that
 * fails keeps it and marks the Subscription as failing.
 */
export async function refresh({ staleAfterMs = 0 }: { staleAfterMs?: number } = {}): Promise<void> {
  const now = Date.now();
  const tried = (row: SubscriptionRow) =>
    Math.max(row.fetchedAt?.getTime() ?? 0, row.failedAt?.getTime() ?? 0);
  const stale = (await subscriptionRows()).filter((row) => now - tried(row) >= staleAfterMs);
  await Promise.all(
    stale.map(async (row) => {
      try {
        const { text, calendar } = await fetchCalendar(row.url);
        const fetchedAt = new Date();
        await getDb()
          .update(subscriptions)
          .set({ ics: text, fetchedAt, failedAt: null })
          .where(eq(subscriptions.id, row.id));
        parsed.set(row.id, { fetchedAt: fetchedAt.getTime(), calendar });
      } catch (error) {
        if (!(error instanceof SubscriptionFetchError)) {
          throw error;
        }
        await getDb()
          .update(subscriptions)
          .set({ failedAt: new Date() })
          .where(eq(subscriptions.id, row.id));
      }
    }),
  );
}

/**
 * The Events of every Subscription, on or off, that overlap `from` to `to`
 * (instants, end excluded), read from each one's cached copy. `floatingZone`
 * is the owner's IANA time zone, for times a calendar gives without one.
 */
export async function eventsBetween(
  from: Date,
  to: Date,
  floatingZone: string,
): Promise<SubscriptionEvent[]> {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error("Events need a range of instants.");
  }
  const rows = await subscriptionRows();
  return rows.flatMap((row) => {
    if (row.ics === null || row.fetchedAt === null) {
      return [];
    }
    let cached = parsed.get(row.id);
    if (cached === undefined || cached.fetchedAt !== row.fetchedAt.getTime()) {
      cached = { fetchedAt: row.fetchedAt.getTime(), calendar: parseCalendar(row.ics) };
      parsed.set(row.id, cached);
    }
    return expand(cached.calendar, from, to, floatingZone).map((event) => ({
      ...event,
      id: `${row.id}:${event.id}`,
      calendarId: row.id,
    }));
  });
}
