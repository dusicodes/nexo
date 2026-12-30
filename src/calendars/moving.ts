import * as events from "@/events/events";
import type { CalendarEvent, EventTimes } from "@/events/events";
import { NEXO_CALENDAR_ID } from "@/calendar/colours";
import { fromMinutes, isSameDaySpan } from "@/calendar/times";
import { addDays } from "@/calendar/days";
import { wallClockAt } from "@/calendar/zones";
import * as accounts from "./accounts";
import { addGoogleEvent, ConfirmationNeededError, removeGoogleEvent, type ExternalEvent } from "./owned";

/**
 * Moving an Event to another Calendar (ADR-0006): from nexo's own to a Google
 * calendar, back, or between Google calendars. It is made in the new Calendar
 * first, so a refusal there changes nothing, and then taken out of the old
 * one. Taking it out cannot be undone, so the move needs the owner's
 * confirmation. A Google Event can only be moved when nexo may change it.
 */

/** Where an Event is now: nexo's own Calendar, or a Google calendar. */
export type EventSource =
  | { kind: "nexo"; eventId: string }
  | { kind: "google"; calendarId: string; googleEventId: string };

/** The moved Event, as the Calendar shows it in its new place. */
export type MovedEvent = { kind: "nexo"; event: CalendarEvent } | { kind: "google"; event: ExternalEvent };

/** Thrown when an Event would be moved to the Calendar it is already in. */
export class SameCalendarError extends Error {
  constructor() {
    super("The Event is already in that Calendar.");
    this.name = "SameCalendarError";
  }
}

/** A Google Event's times as nexo's own wall-clock times in `zone`; null when it does not fit one day there. */
function wallClockTimes(event: { start: string; end: string }, zone: string): EventTimes | null {
  const start = wallClockAt(Date.parse(event.start), zone);
  const end = wallClockAt(Date.parse(event.end), zone);
  const endTime = end.day === start.day ? fromMinutes(end.minutes) : end.day === addDays(start.day, 1) && end.minutes === 0 ? "24:00" : null;
  const startTime = fromMinutes(start.minutes);
  if (endTime === null || !isSameDaySpan(startTime, endTime)) {
    return null;
  }
  return { day: start.day, start: startTime, end: endTime };
}

export async function moveEvent(input: {
  from: EventSource;
  to: string;
  zone: string;
  confirmed: boolean;
}): Promise<MovedEvent> {
  if (input.confirmed !== true) {
    throw new ConfirmationNeededError();
  }
  const { from, to, zone } = input;
  const fromId = from.kind === "nexo" ? NEXO_CALENDAR_ID : from.calendarId;
  if (fromId === to) {
    throw new SameCalendarError();
  }

  let title: string;
  let times: EventTimes;
  if (from.kind === "nexo") {
    const event = await events.get(from.eventId);
    title = event.title;
    times = { day: event.day, start: event.start, end: event.end };
  } else {
    const event = await accounts.editableEvent(from.calendarId, from.googleEventId);
    const wallClock = event.allDay ? null : wallClockTimes(event, zone);
    if (wallClock === null) {
      throw new accounts.NotEditableError(from.googleEventId);
    }
    title = event.title;
    times = wallClock;
  }

  const moved: MovedEvent =
    to === NEXO_CALENDAR_ID
      ? { kind: "nexo", event: await events.add({ title, ...times }) }
      : { kind: "google", event: await addGoogleEvent({ calendarId: to, title, times, zone }) };

  if (from.kind === "nexo") {
    await events.delete(from.eventId);
  } else {
    await removeGoogleEvent({ calendarId: from.calendarId, googleEventId: from.googleEventId, confirmed: true });
  }
  return moved;
}
