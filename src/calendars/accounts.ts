import { and, asc, eq, notInArray } from "drizzle-orm";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { getDb } from "@/db/client";
import { accountCalendars, calendarAccounts } from "@/db/schema";
import type { ConnectOutcome } from "@/calendar/connect-outcome";
import { isCalendarColour, nearestColour, NEXO_COLOUR, type CalendarColour } from "@/calendar/colours";
import { fromGoogle, overlaps } from "@/calendar/google-events";
import type { OutsideEvent } from "@/calendar/ics";
import { readAuthConfig } from "@/lib/auth-config";
import * as google from "./google";
import type { GoogleEvent } from "./google";

/**
 * The Calendar accounts half of the Calendars module (only calendars.ts calls
 * it): connecting Google accounts, keeping a local copy of their calendars'
 * Events, and giving them up.
 */

export type AccountCalendar = {
  kind: "account";
  id: string;
  name: string;
  colour: CalendarColour;
  shown: boolean;
  accountId: string;
  /** The owner's switch for the whole account; off hides every Calendar of it. */
  accountShown: boolean;
  /** The Google account's email address. */
  account: string;
  /** ISO instant of the account's last fetch that worked. */
  fetchedAt: string | null;
  /** True when the latest fetch of this Calendar failed, so its Events are the last copy. */
  failing: boolean;
  /** True when Google stopped taking the account's token: it has to be connected again. */
  reconnect: boolean;
  /** True when the owner let nexo write Events to this account when they connected it. */
  canWrite: boolean;
  /** True when nexo may write Events to this Calendar: the account allows it and Google lets the owner edit it. */
  writable: boolean;
  /** True for the account's main calendar, the one named by its address. */
  main: boolean;
};

/** Thrown when a Calendar cannot be written to: it is not there, read-only, or its account needs reconnecting. */
export class NotWritableError extends Error {
  constructor(calendarId: string) {
    super(`nexo cannot write to the Calendar ${calendarId}.`);
    this.name = "NotWritableError";
  }
}

/** Thrown when Google refused or could not take a write; nothing was written. */
export class GoogleWriteError extends Error {
  constructor(options?: ErrorOptions) {
    super("Google did not take the change.", options);
    this.name = "GoogleWriteError";
  }
}

/** Why an account could not be connected. */
export type ConnectFailure = Extract<ConnectOutcome, "not-allowed" | "failed">;

export class ConnectAccountError extends Error {
  constructor(
    readonly reason: ConnectFailure,
    options?: ErrorOptions,
  ) {
    super(`Couldn't connect the Google account: ${reason}`, options);
    this.name = "ConnectAccountError";
  }
}

/** How far back and ahead of today Events are cached. */
const DAYS_BACK = 90;
const DAYS_AHEAD = 400;

/** The instants Events are cached between, from now. */
export function cacheWindow(): { from: Date; to: Date } {
  const day = 24 * 60 * 60_000;
  return { from: new Date(Date.now() - DAYS_BACK * day), to: new Date(Date.now() + DAYS_AHEAD * day) };
}

type AccountRow = typeof calendarAccounts.$inferSelect;
type CalendarRow = typeof accountCalendars.$inferSelect;

const accountRows = () => getDb().select().from(calendarAccounts).orderBy(asc(calendarAccounts.seq));

const calendarRows = () =>
  getDb()
    .select({ calendar: accountCalendars, account: calendarAccounts })
    .from(accountCalendars)
    .innerJoin(calendarAccounts, eq(accountCalendars.accountId, calendarAccounts.id))
    .orderBy(asc(calendarAccounts.seq), asc(accountCalendars.seq));

function toCalendar({ calendar, account }: { calendar: CalendarRow; account: AccountRow }): AccountCalendar {
  const accountFailing =
    account.failedAt !== null && (account.fetchedAt === null || account.failedAt > account.fetchedAt);
  return {
    kind: "account",
    id: calendar.id,
    name: calendar.name,
    colour: isCalendarColour(calendar.colour) ? calendar.colour : NEXO_COLOUR,
    shown: calendar.shown,
    accountId: account.id,
    accountShown: account.shown,
    account: account.email,
    fetchedAt: account.fetchedAt?.toISOString() ?? null,
    failing: account.needsReconnect || accountFailing || calendar.failedAt !== null,
    reconnect: account.needsReconnect,
    canWrite: account.canWrite,
    writable: account.canWrite && calendar.editable,
    main: calendar.googleId === account.email,
  };
}

/** Every Calendar of every account, accounts in the order they were connected. */
export async function list(): Promise<AccountCalendar[]> {
  return (await calendarRows()).map(toCalendar);
}

/** Changes the owner's own choices for one Calendar; false when no account Calendar has the id. */
export async function change(id: string, values: { colour?: CalendarColour; shown?: boolean }): Promise<boolean> {
  const rows = await getDb().update(accountCalendars).set(values).where(eq(accountCalendars.id, id)).returning();
  return rows.length > 0;
}

/** Switches a whole account on or off; false when no account has the id. */
export async function show(accountId: string, shown: boolean): Promise<boolean> {
  const rows = await getDb()
    .update(calendarAccounts)
    .set({ shown })
    .where(eq(calendarAccounts.id, accountId))
    .returning();
  return rows.length > 0;
}

/**
 * Brings the account's calendar list and Events up to date. A calendar that
 * cannot be read keeps its copy and is marked failing; the others still update.
 */
async function sync(account: AccountRow, bearer: string, listed: google.GoogleCalendar[]): Promise<void> {
  const db = getDb();
  const kept = listed.map((calendar) => calendar.id);
  await db
    .delete(accountCalendars)
    .where(
      and(
        eq(accountCalendars.accountId, account.id),
        kept.length > 0 ? notInArray(accountCalendars.googleId, kept) : undefined,
      ),
    );

  const rows: { id: string; googleId: string }[] = [];
  for (const calendar of listed) {
    const name = calendar.summaryOverride?.trim() || calendar.summary?.trim() || calendar.id;
    const editable = calendar.accessRole === "owner" || calendar.accessRole === "writer";
    const [row] = await db
      .insert(accountCalendars)
      .values({
        accountId: account.id,
        googleId: calendar.id,
        name,
        editable,
        colour: nearestColour(calendar.backgroundColor),
      })
      // The colour and switch are the owner's from here on; only the name and what the owner may do follow Google.
      .onConflictDoUpdate({
        target: [accountCalendars.accountId, accountCalendars.googleId],
        set: { name, editable },
      })
      .returning();
    rows.push(row);
  }

  const { from, to } = cacheWindow();
  await Promise.all(
    rows.map(async (row) => {
      try {
        const [fetched, repeating] = await Promise.all([
          google.listEvents(bearer, row.googleId, from, to),
          google.listRepeating(bearer, row.googleId, from, to),
        ]);
        const series = new Map(repeating.map((event) => [event.id, event]));
        const events = fetched.map((event) => fromGoogle(event, series)).filter((event) => event !== null);
        await db
          .update(accountCalendars)
          .set({ events: JSON.stringify(events), failedAt: null })
          .where(eq(accountCalendars.id, row.id));
      } catch (error) {
        console.error(`Couldn't read calendar ${row.id}:`, error);
        await db.update(accountCalendars).set({ failedAt: new Date() }).where(eq(accountCalendars.id, row.id));
      }
    }),
  );

  await db
    .update(calendarAccounts)
    .set({ fetchedAt: new Date(), failedAt: null, needsReconnect: false })
    .where(eq(calendarAccounts.id, account.id));
}

/** Runs a sync of one account; a failure keeps the cached copies and is recorded, never thrown. */
async function recording(account: AccountRow, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const revoked = error instanceof google.GoogleAccessRevokedError;
    if (!revoked) {
      console.error(`Couldn't refresh Calendar account ${account.id}:`, error);
    }
    await getDb()
      .update(calendarAccounts)
      .set({ failedAt: new Date(), ...(revoked ? { needsReconnect: true } : {}) })
      // Not if the account was connected again while this ran: the new token is untried.
      .where(and(eq(calendarAccounts.id, account.id), eq(calendarAccounts.refreshToken, account.refreshToken)));
  }
}

const secret = () => readAuthConfig().secret;

/** Records that Google stopped taking the account's token, unless the account was connected again meanwhile. */
async function markRevoked(account: AccountRow): Promise<void> {
  await getDb()
    .update(calendarAccounts)
    .set({ needsReconnect: true })
    .where(and(eq(calendarAccounts.id, account.id), eq(calendarAccounts.refreshToken, account.refreshToken)));
}

/**
 * What a write to one Calendar needs: Google's id for it and a fresh access
 * token. Refuses a Calendar nexo may not write to. A token Google no longer
 * takes marks the account to be connected again.
 */
export async function writer(calendarId: string): Promise<{ googleId: string; bearer: string }> {
  const [row] = (await calendarRows()).filter(({ calendar }) => calendar.id === calendarId);
  if (row === undefined || !row.account.canWrite || !row.calendar.editable || row.account.needsReconnect) {
    throw new NotWritableError(calendarId);
  }
  try {
    return { googleId: row.calendar.googleId, bearer: await google.accessToken(await openToken(row.account)) };
  } catch (error) {
    if (error instanceof google.GoogleAccessRevokedError) {
      await markRevoked(row.account);
    }
    throw new GoogleWriteError({ cause: error });
  }
}

/** The account's refresh token; one the app's secret can no longer open counts as revoked. */
async function openToken(account: AccountRow): Promise<string> {
  try {
    return await symmetricDecrypt({ key: secret(), data: account.refreshToken });
  } catch {
    throw new google.GoogleAccessRevokedError();
  }
}

/**
 * Connects the Google account behind an OAuth code, or connects it again, and
 * fetches its calendars. Nothing is saved unless the owner let nexo read them.
 */
export async function connect(input: { code: string; redirectUri: string }): Promise<{ canWrite: boolean }> {
  let granted: Awaited<ReturnType<typeof google.exchangeCode>>;
  let listed: google.GoogleCalendar[];
  try {
    granted = await google.exchangeCode(input);
    if (!granted.scopes.includes(google.CALENDAR_SCOPE)) {
      throw new ConnectAccountError("not-allowed");
    }
    // The primary calendar's id is the account's address, so no further scope is needed to name it.
    listed = await google.listCalendars(granted.accessToken);
  } catch (error) {
    throw error instanceof ConnectAccountError ? error : new ConnectAccountError("failed", { cause: error });
  }
  const email = listed.find((calendar) => calendar.primary)?.id;
  if (!granted.refreshToken || !email) {
    throw new ConnectAccountError("failed");
  }

  const refreshToken = await symmetricEncrypt({ key: secret(), data: granted.refreshToken });
  // Google lets the owner untick writing on the consent screen; then the account is read-only.
  const canWrite = granted.scopes.includes(google.WRITE_SCOPE);
  const [account] = await getDb()
    .insert(calendarAccounts)
    .values({ email, refreshToken, canWrite })
    .onConflictDoUpdate({
      target: calendarAccounts.email,
      set: { refreshToken, canWrite, needsReconnect: false },
    })
    .returning();
  // With the list already in hand, a connected account always has Calendars to show and disconnect it by.
  await recording(account, () => sync(account, granted.accessToken, listed));
  return { canWrite };
}

/** Refreshes under way, by account, so overlapping calls share one. */
const refreshing = new Map<string, Promise<void>>();

function refreshOne(account: AccountRow): Promise<void> {
  let running = refreshing.get(account.id);
  if (running === undefined) {
    running = recording(account, async () => {
      const bearer = await google.accessToken(await openToken(account));
      await sync(account, bearer, await google.listCalendars(bearer));
    }).finally(() => refreshing.delete(account.id));
    refreshing.set(account.id, running);
  }
  return running;
}

/** Fetches every account last tried more than `staleAfterMs` ago, each with a new access token. */
export async function refresh(staleAfterMs: number): Promise<void> {
  const now = Date.now();
  const tried = (row: AccountRow) => Math.max(row.fetchedAt?.getTime() ?? 0, row.failedAt?.getTime() ?? 0);
  const stale = (await accountRows()).filter((row) => now - tried(row) >= staleAfterMs);
  await Promise.all(stale.map(refreshOne));
}

/** Forgets an account, its Calendars and their cached Events; false when no account has the id. */
export async function disconnect(accountId: string): Promise<boolean> {
  const [deleted] = await getDb().delete(calendarAccounts).where(eq(calendarAccounts.id, accountId)).returning();
  if (deleted === undefined) {
    return false;
  }
  try {
    await google.revoke(await openToken(deleted));
  } catch (error) {
    // The account is gone from nexo either way; the owner can also remove access at Google.
    console.error(`Couldn't revoke access for Calendar account ${deleted.id}:`, error);
  }
  return true;
}

/** Thrown when an Event nexo may not change is asked to be changed. */
export class NotEditableError extends Error {
  constructor(id: string) {
    super(`nexo may not change the Event ${id}.`);
    this.name = "NotEditableError";
  }
}

/**
 * One cached Event of a Calendar, which must be one nexo may change. Throws
 * NotEditableError for any other, or one that is not cached.
 */
export async function editableEvent(calendarId: string, googleEventId: string): Promise<OutsideEvent> {
  const [row] = (await calendarRows()).filter(({ calendar }) => calendar.id === calendarId);
  const event = row && (JSON.parse(row.calendar.events) as OutsideEvent[]).find((other) => other.id === googleEventId);
  if (event === undefined || event.allDay || event.editable !== true) {
    throw new NotEditableError(googleEventId);
  }
  return event;
}

/** Replaces one cached Event with what Google now says, adds it when it is new, or drops it (null). */
export async function recordEvent(calendarId: string, googleEventId: string, now: GoogleEvent | null): Promise<void> {
  const [row] = (await calendarRows()).filter(({ calendar }) => calendar.id === calendarId);
  if (row === undefined) {
    return;
  }
  const cached = JSON.parse(row.calendar.events) as OutsideEvent[];
  const before = cached.find((event) => event.id === googleEventId);
  let replacement = now === null ? null : fromGoogle(now);
  // One occurrence changed on its own still repeats as its series does, which Google only says on the series.
  if (replacement !== null && !replacement.allDay && before !== undefined && !before.allDay && before.series) {
    replacement = { ...replacement, series: before.series };
  }
  const kept = cached.flatMap((event) =>
    event.id !== googleEventId ? [event] : replacement === null ? [] : [replacement],
  );
  if (replacement !== null && !cached.some((event) => event.id === googleEventId)) {
    kept.push(replacement);
  }
  await getDb()
    .update(accountCalendars)
    .set({ events: JSON.stringify(kept) })
    .where(eq(accountCalendars.id, calendarId));
}

/**
 * Replaces every cached occurrence of a repeating Event with what Google now
 * says: `series` is the repeating Event itself (null once it is deleted) and
 * `instances` its occurrences. A single Event made to repeat goes from the
 * cache too, as its occurrences take its place.
 */
export async function recordSeries(
  calendarId: string,
  seriesId: string,
  series: GoogleEvent | null,
  instances: GoogleEvent[],
): Promise<void> {
  const [row] = (await calendarRows()).filter(({ calendar }) => calendar.id === calendarId);
  if (row === undefined) {
    return;
  }
  const repeating = new Map(series === null || series.recurrence === undefined ? [] : [[seriesId, series]]);
  const cached = JSON.parse(row.calendar.events) as OutsideEvent[];
  const kept = cached.filter((event) => event.id !== seriesId && (event.allDay || event.series?.id !== seriesId));
  const replacements =
    series === null
      ? []
      : series.recurrence === undefined
        ? [fromGoogle(series)]
        : instances.map((instance) => fromGoogle(instance, repeating));
  await getDb()
    .update(accountCalendars)
    .set({ events: JSON.stringify([...kept, ...replacements.filter((event) => event !== null)]) })
    .where(eq(accountCalendars.id, calendarId));
}

/** The cached Events of every account Calendar, on or off, within the range. */
export async function eventsBetween(
  from: Date,
  to: Date,
  zone: string,
): Promise<(OutsideEvent & { calendarId: string })[]> {
  return (await calendarRows()).flatMap(({ calendar }) =>
    (JSON.parse(calendar.events) as OutsideEvent[])
      .filter((event) => overlaps(event, from, to, zone))
      .map((event) => ({ ...event, id: `${calendar.id}:${event.id}`, calendarId: calendar.id })),
  );
}
