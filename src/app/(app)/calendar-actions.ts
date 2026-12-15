"use server";

import * as calendars from "@/calendars/calendars";
import * as events from "@/events/events";
import { checkZone } from "./check-zone";
import { pushEventToGoogle, type PushResult } from "./calendars-actions";
import { requireSession } from "./require-session";

/**
 * Server Functions behind the Calendar. Each one checks the signed-in session
 * itself (require-session.ts). They only check inputs and the session; every Event rule
 * lives in the Events module.
 */

// The Events module checks the times themselves; these only check the shapes.
function checkTimes(times: events.EventTimes): events.EventTimes {
  if (typeof times !== "object" || times === null) {
    throw new Error("An Event needs a day, a start and an end.");
  }
  return { day: times.day, start: times.start, end: times.end };
}

function checkText(value: string, what: string): void {
  if (typeof value !== "string") {
    throw new Error(`An Event ${what} must be text.`);
  }
}

export async function loadEvents(from: string, to: string): Promise<events.CalendarEvent[]> {
  await requireSession();
  return events.between(from, to);
}

export async function addEvent(
  title: string,
  times: events.EventTimes,
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(title, "title");
  return events.add({ title, ...checkTimes(times) });
}

/**
 * Adds an Event in nexo, then writes it to the Google Calendar the owner
 * confirmed. When Google does not take it, the Event is still saved, in nexo only.
 */
export async function addEventAndPush(
  title: string,
  times: events.EventTimes,
  calendarId: string,
  zone: string,
): Promise<{ event: events.CalendarEvent; push: PushResult }> {
  await requireSession();
  checkText(title, "title");
  const event = await events.add({ title, ...checkTimes(times) });
  return { event, push: await pushEventToGoogle(event.id, calendarId, zone) };
}

// A Pushed Event is changed in Google first (the Calendars module); a local one only in nexo.
export async function renameEvent(id: string, title: string, zone: string): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  checkText(title, "title");
  return calendars.changeEvent({ eventId: id, title, zone: checkZone(zone) });
}

export async function rescheduleEvent(
  id: string,
  times: events.EventTimes,
  zone: string,
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  return calendars.changeEvent({ eventId: id, times: checkTimes(times), zone: checkZone(zone) });
}

/** Deletes an Event; `alsoInGoogle` deletes a Pushed Event's Google copy too. Undo brings it back in nexo only. */
export async function deleteEvent(id: string, alsoInGoogle: boolean): Promise<events.EventSnapshot> {
  await requireSession();
  checkText(id, "id");
  return calendars.removeEvent({ eventId: id, alsoInGoogle: alsoInGoogle === true });
}

export async function restoreEvent(snapshot: events.EventSnapshot): Promise<events.CalendarEvent> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not an Event snapshot.");
  }
  return events.restore(snapshot);
}
