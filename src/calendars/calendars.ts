import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings, subscriptions } from "@/db/schema";
import {
  isCalendarColour,
  NEXO_CALENDAR_ID,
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
import * as accounts from "./accounts";

/**
 * The Calendars module: the only code that reads or writes the owner's
 * Calendars (GLOSSARY.md, Calendar) other than nexo's own Events, which the
 * Events module keeps. It holds nexo's own Calendar's on/off switch, the
 * Calendar accounts (accounts.ts) and the Subscriptions: adding one fetches its link on the server (the browser
 * cannot, because of CORS), and refreshing keeps the last copy that worked
 * when a fetch fails. Their Events are read from that copy for any range, as
 * instants or days (D12, ADR-0002).
 */

export { NEXO_CALENDAR_ID };
export {
  ConnectAccountError,
  GoogleWriteError,
  NotEditableError,
  NotWritableError,
  type AccountCalendar,
  type ConnectFailure,
} from "./accounts";
export {
  addGoogleEvent,
  changeGoogleEvent,
  ConfirmationNeededError,
  InvalidRepeatError,
  removeGoogleEvent,
  setGoogleRepeat,
} from "./owned";
export { CannotMoveSeriesError } from "@/events/events";
export { moveEvent, SameCalendarError, type EventSource, type MovedEvent } from "./moving";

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

/** A Calendar (GLOSSARY.md): nexo's own, one from a Calendar account, or a Subscription. */
export type OwnerCalendar = NexoCalendar | accounts.AccountCalendar | SubscriptionCalendar;

/** An Event from a Subscription or a Calendar account, with the Calendar it belongs to. */
export type ExternalEvent = OutsideEvent & { calendarId: string };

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

/** Thrown when an id names no Calendar or Calendar account that can be changed this way. */
export class CalendarNotFoundError extends Error {
  constructor(id: string) {
    super(`No Calendar with id ${id}.`);
    this.name = "CalendarNotFoundError";
  }
}

const NEXO_SHOWN_KEY = "calendar.nexo.shown";
const NEXO_COLOUR_KEY = "calendar.nexo.colour";
const DEFAULT_KEY = "calendar.default";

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

async function nexoColour(): Promise<CalendarColour> {
  const [row] = await getDb().select().from(settings).where(eq(settings.key, NEXO_COLOUR_KEY));
  return isCalendarColour(row?.value) ? row.value : NEXO_COLOUR;
}

/** Keeps one of nexo's own Calendar's choices in the settings store. */
async function keepNexoSetting(key: string, value: unknown): Promise<void> {
  await getDb()
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

async function subscriptionRows(): Promise<SubscriptionRow[]> {
  return getDb().select().from(subscriptions).orderBy(asc(subscriptions.seq));
}

/**
 * The Calendar the owner chose for new Events (GLOSSARY.md, Default
 * calendar): nexo's own until they choose a Google calendar. It may since
 * have stopped taking Events; `defaultTarget` (src/calendar/targets.ts) says
 * where new Events go then.
 */
export async function defaultCalendar(): Promise<string> {
  const [row] = await getDb().select().from(settings).where(eq(settings.key, DEFAULT_KEY));
  return typeof row?.value === "string" ? row.value : NEXO_CALENDAR_ID;
}

/** Makes nexo's own Calendar, or a Google calendar nexo may write to, the Default calendar. */
export async function chooseDefaultCalendar(id: string): Promise<void> {
  if (id !== NEXO_CALENDAR_ID) {
    const calendar = (await accounts.list()).find((candidate) => candidate.id === id);
    if (calendar === undefined) {
      throw new CalendarNotFoundError(id);
    }
    if (!calendar.writable || calendar.reconnect) {
      throw new accounts.NotWritableError(id);
    }
  }
  await keepNexoSetting(DEFAULT_KEY, id);
}

/** Every Calendar: nexo's own first, then the Calendar accounts', then the Subscriptions. */
export async function list(): Promise<OwnerCalendar[]> {
  const nexo: NexoCalendar = {
    kind: "nexo",
    id: NEXO_CALENDAR_ID,
    name: "nexo",
    colour: await nexoColour(),
    shown: await nexoShown(),
  };
  return [nexo, ...(await accounts.list()), ...(await subscriptionRows()).map(toCalendar)];
}

const trimmed = (text: unknown) => (typeof text === "string" ? text.trim() : "");

/** A pasted link as it will be fetched: trimmed, with webcal:// read as https://. */
function cleanUrl(url: string): string {
  const pasted = trimmed(url);
  const fetched = pasted.replace(/^webcals?:\/\//i, "https://");
  let parsed: URL;
  try {
    parsed = new URL(fetched);
  } catch {
    throw new InvalidSubscriptionUrlError(pasted);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new InvalidSubscriptionUrlError(pasted);
  }
  return parsed.toString();
}

function cleanName(name: string): string {
  const cleaned = trimmed(name);
  if (cleaned === "") {
    throw new BlankCalendarNameError();
  }
  return cleaned;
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
    text = await readCapped(response);
  } catch (error) {
    throw new SubscriptionFetchError("unreachable", error instanceof Error ? error.message : String(error));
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

/** A response's text, refused once it passes MAX_CALENDAR_BYTES, however it is sent. */
async function readCapped(response: Response): Promise<string> {
  if (Number(response.headers.get("content-length") ?? 0) > MAX_CALENDAR_BYTES) {
    throw new Error("too large");
  }
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    size += chunk.value.byteLength;
    if (size > MAX_CALENDAR_BYTES) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(chunk.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// Parsing is the slow part of reading Events, so each Subscription's copy is
// parsed once per fetch. Keyed by id; a new fetch replaces the entry.
const parsed = new Map<string, { fetchedAt: number; calendar: ParsedCalendar }>();

const remember = (id: string, fetchedAt: Date, calendar: ParsedCalendar) =>
  parsed.set(id, { fetchedAt: fetchedAt.getTime(), calendar });

/**
 * Adds a Subscription from a pasted link. The link is fetched first, so a
 * link that does not give a calendar is refused and nothing is saved. A
 * blank name takes the name the calendar gives itself, or the link's host.
 */
export async function subscribe(input: {
  url: string;
  name: string;
  colour: CalendarColour;
}): Promise<SubscriptionCalendar> {
  const url = cleanUrl(input.url);
  const colour = checkColour(input.colour);
  const { text, calendar } = await fetchCalendar(url);
  const name = trimmed(input.name) || calendar.name || new URL(url).hostname;
  const [row] = await getDb()
    .insert(subscriptions)
    .values({ name, url, colour, ics: text, fetchedAt: new Date() })
    .returning();
  remember(row.id, row.fetchedAt!, calendar);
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

/** Gives a Calendar, nexo's own included, a new colour. The choice is kept. */
export async function recolour(id: string, colour: CalendarColour): Promise<void> {
  const checked = checkColour(colour);
  if (id === NEXO_CALENDAR_ID) {
    await keepNexoSetting(NEXO_COLOUR_KEY, checked);
    return;
  }
  if (await accounts.change(id, { colour: checked })) {
    return;
  }
  await update(id, { colour: checked });
}

/** Switches a Calendar, nexo's own included, on or off. The choice is kept. */
export async function setShown(id: string, shown: boolean): Promise<void> {
  if (typeof shown !== "boolean") {
    throw new Error("Shown must be true or false.");
  }
  if (id === NEXO_CALENDAR_ID) {
    await keepNexoSetting(NEXO_SHOWN_KEY, shown);
    return;
  }
  if (await accounts.change(id, { shown })) {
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

/** Connects a Google account from the code its consent screen gave back. */
export async function connectAccount(input: { code: string; redirectUri: string }): Promise<{ canWrite: boolean }> {
  return accounts.connect(input);
}

/** Switches every Calendar of a Google account on or off at once, keeping each one's own switch. */
export async function setAccountShown(accountId: string, shown: boolean): Promise<void> {
  if (typeof shown !== "boolean") {
    throw new Error("Shown must be true or false.");
  }
  if (!(await accounts.show(accountId, shown))) {
    throw new CalendarNotFoundError(accountId);
  }
}

/** Disconnects a Google account, removing its Calendars and their cached Events. */
export async function disconnectAccount(accountId: string): Promise<void> {
  if (!(await accounts.disconnect(accountId))) {
    throw new CalendarNotFoundError(accountId);
  }
}

/** Fetches the Subscriptions and Calendar accounts last tried more than `staleAfterMs` ago. */
export async function refresh({ staleAfterMs = 0 }: { staleAfterMs?: number } = {}): Promise<void> {
  await Promise.all([refreshSubscriptions(staleAfterMs), accounts.refresh(staleAfterMs)]);
}

/**
 * Fetches every Subscription last tried more than `staleAfterMs` ago (all of
 * them, by default). A fetch that works replaces the cached copy; one that
 * fails keeps it and marks the Subscription as failing.
 */
async function refreshSubscriptions(staleAfterMs: number): Promise<void> {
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
        remember(row.id, fetchedAt, calendar);
      } catch (error) {
        // Whatever went wrong, the cached copy stays and the other Subscriptions still refresh.
        if (!(error instanceof SubscriptionFetchError)) {
          console.error(`Couldn't refresh Subscription ${row.id}:`, error);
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
 * The Events of every Calendar account and Subscription Calendar, on or off,
 * that overlap `from` to `to` (instants, end excluded), read from the cached
 * copies. `floatingZone`
 * is the owner's IANA time zone, for times a calendar gives without one.
 */
export async function eventsBetween(
  from: Date,
  to: Date,
  floatingZone: string,
): Promise<ExternalEvent[]> {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error("Events need a range of instants.");
  }
  const fromAccounts = await accounts.eventsBetween(from, to, floatingZone);
  const rows = await subscriptionRows();
  const fromSubscriptions = rows.flatMap((row) => {
    if (row.ics === null || row.fetchedAt === null) {
      return [];
    }
    let cached = parsed.get(row.id);
    try {
      if (cached === undefined || cached.fetchedAt !== row.fetchedAt.getTime()) {
        cached = remember(row.id, row.fetchedAt, parseCalendar(row.ics)).get(row.id)!;
      }
      return expand(cached.calendar, from, to, floatingZone).map((event) => ({
        ...event,
        id: `${row.id}:${event.id}`,
        calendarId: row.id,
      }));
    } catch (error) {
      // One copy that cannot be read hides its own Events, not every Subscription's.
      console.error(`Couldn't read the cached copy of Subscription ${row.id}:`, error);
      return [];
    }
  });
  // Links first: where both carry an Event, the link's is the one shown (src/calendar/duplicates.ts).
  return [...fromSubscriptions, ...fromAccounts];
}
