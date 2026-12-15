"use server";

import * as calendars from "@/calendars/calendars";
import { EventNotFoundError, type EventTimes } from "@/events/events";
import { TaskNotFoundError, type TaskPlan } from "@/tasks/tasks";
import type { CalendarColour } from "@/calendar/colours";
import { checkZone } from "./check-zone";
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

/** The Events and Tasks pushed to Google, with the Calendar each was pushed to. */
export async function loadPushed(): Promise<calendars.PushedItem[]> {
  await requireSession();
  return calendars.pushed();
}

/** Why an Event was not written to Google, for the page to say in its own words. */
export type PushFailure = "not-writable" | "google" | "already-pushed" | "gone";

export type PushResult = { ok: true } | { ok: false; reason: PushFailure };

/** Writes a nexo Event to a Google Calendar the owner chose; the Event stays in nexo whatever happens. */
export async function pushEventToGoogle(eventId: string, calendarId: string, zone: string): Promise<PushResult> {
  await requireSession();
  checkText(eventId, "An id");
  checkText(calendarId, "An id");
  try {
    await calendars.pushEvent({ eventId, calendarId, zone: checkZone(zone) });
    return { ok: true };
  } catch (error) {
    if (error instanceof calendars.NotWritableError) {
      return { ok: false, reason: "not-writable" };
    }
    if (error instanceof calendars.GoogleWriteError) {
      return { ok: false, reason: "google" };
    }
    if (error instanceof calendars.AlreadyPushedError) {
      return { ok: false, reason: "already-pushed" };
    }
    if (error instanceof EventNotFoundError) {
      return { ok: false, reason: "gone" };
    }
    throw error;
  }
}

/** Writes a timed Task to a Google Calendar the owner chose; the Task stays in nexo whatever happens. */
export async function pushTaskToGoogle(
  taskId: string,
  calendarId: string,
  zone: string,
): Promise<PushResult | { ok: false; reason: "not-timed" }> {
  await requireSession();
  checkText(taskId, "An id");
  checkText(calendarId, "An id");
  try {
    await calendars.pushTask({ taskId, calendarId, zone: checkZone(zone) });
    return { ok: true };
  } catch (error) {
    if (error instanceof calendars.TaskNotTimedError) {
      return { ok: false, reason: "not-timed" };
    }
    if (error instanceof calendars.NotWritableError) {
      return { ok: false, reason: "not-writable" };
    }
    if (error instanceof calendars.GoogleWriteError) {
      return { ok: false, reason: "google" };
    }
    if (error instanceof calendars.AlreadyPushedError) {
      return { ok: false, reason: "already-pushed" };
    }
    if (error instanceof TaskNotFoundError) {
      return { ok: false, reason: "gone" };
    }
    throw error;
  }
}

/**
 * Gives a Task a new Planned day and time from the Calendar, where a change
 * that reaches Google was confirmed. `alsoInGoogle` says whether clearing the
 * time takes the Task's Google Event away too.
 */
export async function planTaskInGoogle(
  id: string,
  plan: TaskPlan,
  zone: string,
  alsoInGoogle: boolean,
): Promise<void> {
  await requireSession();
  checkText(id, "An id");
  if (typeof plan !== "object" || plan === null) {
    throw new Error("A Planned day and time are needed.");
  }
  await calendars.planTask({
    taskId: id,
    plan: { plannedDay: plan.plannedDay, plannedTime: plan.plannedTime },
    zone: checkZone(zone),
    confirmed: true,
    alsoInGoogle: alsoInGoogle === true,
  });
}

/** Moves or renames a Google Event the owner organises, in Google, once the owner has confirmed it. */
export async function changeOwnedGoogleEvent(
  calendarId: string,
  googleEventId: string,
  change: { title?: string; times?: EventTimes },
  zone: string,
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
  });
}

/** Deletes a Google Event the owner organises, in Google, once the owner has confirmed it. */
export async function deleteOwnedGoogleEvent(calendarId: string, googleEventId: string): Promise<void> {
  await requireSession();
  checkText(calendarId, "An id");
  checkText(googleEventId, "An id");
  await calendars.removeGoogleEvent({ calendarId, googleEventId });
}
