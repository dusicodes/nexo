"use server";

import * as calendars from "@/calendars/calendars";
import type { EventTimes, Scope } from "@/events/events";
import { REPEATS, type Repeat } from "@/calendar/repeat";
import type { CalendarColour } from "@/calendar/colours";
import { requireSession } from "./require-session";

/**
 * Server Functions behind the Calendar list, Subscriptions and Calendar
 * accounts. Each one checks the signed-in session itself (require-session.ts)
 * and only checks input shapes; every rule lives in the Calendars module.
 * Fetching a Subscription's link or an account's Events happens here on the
 * server: the browser cannot fetch a link (CORS), and never holds Google's
 * tokens. Connecting an account is a pair of routes, not a Server Function
 * (src/app/api/calendar-accounts).
 */

/** Subscriptions and Calendar accounts tried within this long are not fetched again when the Calendar opens. */
const REFRESH_AFTER_MS = 5 * 60_000;

function checkText(value: unknown, what: string): asserts value is string {
  if (typeof value !== "string") {
    throw new Error(`${what} must be text.`);
  }
}

export async function loadCalendars(): Promise<calendars.OwnerCalendar[]> {
  await requireSession();
  return calendars.list();
}

/** Why a link could not be added, for the page to say in its own words. */
export type SubscribeFailure = "not-a-link" | "unreachable" | "not-a-calendar";

export async function addSubscription(input: {
  url: string;
  name: string;
  colour: CalendarColour;
}): Promise<{ ok: true; calendar: calendars.SubscriptionCalendar } | { ok: false; reason: SubscribeFailure }> {
  await requireSession();
  checkText(input?.url, "A link");
  checkText(input?.name, "A name");
  try {
    return { ok: true, calendar: await calendars.subscribe(input) };
  } catch (error) {
    if (error instanceof calendars.InvalidSubscriptionUrlError) {
      return { ok: false, reason: "not-a-link" };
    }
    if (error instanceof calendars.SubscriptionFetchError) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }
}

export async function renameCalendar(id: string, name: string): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  checkText(name, "A name");
  await calendars.rename(id, name);
}

export async function recolourCalendar(id: string, colour: CalendarColour): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  await calendars.recolour(id, colour);
}

export async function showCalendar(id: string, shown: boolean): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  await calendars.setShown(id, shown);
}

export async function removeSubscription(id: string): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  await calendars.unsubscribe(id);
}

export async function showCalendarAccount(accountId: string, shown: boolean): Promise<void> {
  await requireSession();
  checkText(accountId, "An id");
  await calendars.setAccountShown(accountId, shown);
}

export async function removeCalendarAccount(accountId: string): Promise<void> {
  await requireSession();
  checkText(accountId, "An id");
  await calendars.disconnectAccount(accountId);
}

/** Fetches the Subscriptions and Calendar accounts not tried in the last few minutes; returns the Calendars as they now stand. */
export async function refreshCalendars(): Promise<calendars.OwnerCalendar[]> {
  await requireSession();
  await calendars.refresh({ staleAfterMs: REFRESH_AFTER_MS });
  return calendars.list();
}

function checkScope(scope: unknown): Scope {
  if (scope !== "this" && scope !== "all") {
    throw new Error("A change is for this Event or all of its occurrences.");
  }
  return scope;
}

function checkRepeat(repeat: unknown): Repeat {
  if (!REPEATS.includes(repeat as Repeat)) {
    throw new Error(`Not a repeat nexo offers: ${String(repeat)}`);
  }
  return repeat as Repeat;
}

function checkZone(zone: unknown): string {
  checkText(zone, "A time zone");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    throw new Error(`Not a time zone: ${zone}`);
  }
  return zone;
}

/**
 * The outside Calendars' Events from `from` to `to` (ISO instants), with times
 * given without a zone read in the browser's own `zone`.
 */
export async function loadExternalEvents(
  from: string,
  to: string,
  zone: string,
): Promise<calendars.ExternalEvent[]> {
  await requireSession();
  checkText(from, "A start");
  checkText(to, "An end");
  return calendars.eventsBetween(new Date(from), new Date(to), checkZone(zone));
}

/**
 * Moves or renames a Google Event the owner organises, in Google. For an
 * occurrence of a repeating Event, `scope` says whether only it or all change.
 */
export async function changeOwnedGoogleEvent(
  calendarId: string,
  googleEventId: string,
  change: { title?: string; times?: EventTimes },
  zone: string,
  scope: Scope,
): Promise<void> {
  await requireSession();
  checkText(calendarId, "An id");
  checkText(googleEventId, "An id");
  if (typeof change !== "object" || change === null) {
    throw new Error("A change is needed.");
  }
  const times = change.times;
  await calendars.changeGoogleEvent({
    calendarId,
    googleEventId,
    ...(change.title === undefined ? {} : { title: String(change.title) }),
    ...(times === undefined ? {} : { times: { day: times.day, start: times.start, end: times.end } }),
    zone: checkZone(zone),
    scope: checkScope(scope),
  });
}

/**
 * Deletes a Google Event the owner organises, in Google. `confirmed` says the
 * owner confirmed it; the Calendars module refuses the delete without it.
 */
export async function deleteOwnedGoogleEvent(
  calendarId: string,
  googleEventId: string,
  confirmed: boolean,
  scope: Scope,
): Promise<void> {
  await requireSession();
  checkText(calendarId, "An id");
  checkText(googleEventId, "An id");
  await calendars.removeGoogleEvent({ calendarId, googleEventId, confirmed: confirmed === true, scope: checkScope(scope) });
}

/**
 * Makes a Google Event the owner organises, all of its occurrences, repeat by
 * a preset of the Repeat menu, or stop repeating. `confirmed` says the owner
 * confirmed stopping a repeat, which deletes every occurrence but the first.
 */
export async function setGoogleEventRepeat(
  calendarId: string,
  googleEventId: string,
  repeat: Repeat,
  zone: string,
  confirmed: boolean,
): Promise<void> {
  await requireSession();
  checkText(calendarId, "An id");
  checkText(googleEventId, "An id");
  await calendars.setGoogleRepeat({
    calendarId,
    googleEventId,
    repeat: checkRepeat(repeat),
    zone: checkZone(zone),
    confirmed: confirmed === true,
  });
}

/**
 * Moves an Event to another Calendar: made there first, then taken out of
 * where it was. `confirmed` says the owner confirmed it; the Calendars module
 * refuses the move without it.
 */
export async function moveEventToCalendar(
  from: calendars.EventSource,
  to: string,
  zone: string,
  confirmed: boolean,
): Promise<calendars.MovedEvent> {
  await requireSession();
  checkText(to, "An id");
  if (typeof from !== "object" || from === null) {
    throw new Error("The Event to move is needed.");
  }
  const source: calendars.EventSource =
    from.kind === "nexo"
      ? { kind: "nexo", eventId: String(from.eventId) }
      : { kind: "google", calendarId: String(from.calendarId), googleEventId: String(from.googleEventId) };
  return calendars.moveEvent({ from: source, to, zone: checkZone(zone), confirmed: confirmed === true });
}

/** The Calendar the owner chose for new Events (GLOSSARY.md, Default calendar). */
export async function loadDefaultCalendar(): Promise<string> {
  await requireSession();
  return calendars.defaultCalendar();
}

/** Makes nexo's own Calendar, or a Google calendar nexo may write to, the Default calendar. */
export async function chooseDefaultCalendar(id: string): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  await calendars.chooseDefaultCalendar(id);
}

/**
 * Makes a new Event in a Google calendar the owner chose for it, in their
 * zone, repeating by a preset of the Repeat menu. The owner chose the calendar on the Event, so there is no further
 * confirmation (ADR-0006). Returns the Event as the Calendar lists it.
 */
export async function addEventToGoogle(
  calendarId: string,
  title: string,
  times: EventTimes,
  zone: string,
  repeat: Repeat = "none",
): Promise<calendars.ExternalEvent> {
  await requireSession();
  checkText(calendarId, "An id");
  checkText(title, "A title");
  if (typeof times !== "object" || times === null) {
    throw new Error("An Event's day, start and end are needed.");
  }
  return calendars.addGoogleEvent({
    calendarId,
    title,
    times: { day: times.day, start: times.start, end: times.end },
    zone: checkZone(zone),
    repeat: checkRepeat(repeat),
  });
}
