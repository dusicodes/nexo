import * as events from "@/events/events";
import { toGoogleTimes } from "@/calendar/push";
import * as accounts from "./accounts";
import * as google from "./google";
import * as links from "./links";

/**
 * Pushing nexo's own Events to Google, changing them there and deleting them
 * (GLOSSARY.md, Pushed). Google is written first: when it refuses, nothing
 * changes in nexo. Nothing is retried in the background (architecture.md,
 * section 10). Google never emails anyone: nexo only writes the owner's own
 * Events, with no guests.
 */

/** Thrown when an item is already linked to a Google Event. */
export class AlreadyPushedError extends Error {
  constructor(id: string) {
    super(`${id} is already pushed to Google.`);
    this.name = "AlreadyPushedError";
  }
}

/**
 * Writes an Event to one of the owner's Google Calendars, in the owner's time
 * zone, and links the two. `calendarId` is nexo's id for the Calendar.
 */
export async function pushEvent(input: { eventId: string; calendarId: string; zone: string }): Promise<void> {
  const event = await events.get(input.eventId);
  if (await links.find("event", event.id)) {
    throw new AlreadyPushedError(event.id);
  }
  const target = await accounts.writer(input.calendarId);
  let created: google.GoogleEvent;
  try {
    created = await google.insertEvent(target.bearer, target.googleId, {
      summary: event.title,
      ...toGoogleTimes(event, input.zone),
    });
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  await links.add({
    kind: "event",
    itemId: event.id,
    calendarId: input.calendarId,
    googleEventId: created.id,
    zone: input.zone,
  });
}

/**
 * Changes an Event's title or times. A Pushed Event is changed in Google
 * first, in the owner's zone, and in nexo only once Google has taken it. If
 * Google no longer has it, the Event is changed in nexo and is local only.
 */
export async function changeEvent(input: {
  eventId: string;
  title?: string;
  times?: events.EventTimes;
  zone: string;
}): Promise<events.CalendarEvent> {
  const event = await events.get(input.eventId);
  const title = input.title === undefined ? event.title : events.cleanTitle(input.title);
  const times = events.checkTimes(input.times ?? event);
  const link = await links.find("event", event.id);
  if (link !== undefined) {
    const target = await accounts.writer(link.calendarId);
    try {
      await google.patchEvent(target.bearer, target.googleId, link.googleEventId, {
        summary: title,
        ...toGoogleTimes(times, input.zone),
      });
      await links.setZone("event", event.id, input.zone);
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
      await links.remove("event", event.id);
    }
  }
  if (title !== event.title) {
    await events.rename(event.id, title);
  }
  if (times.day !== event.day || times.start !== event.start || times.end !== event.end) {
    await events.reschedule(event.id, times);
  }
  return events.get(event.id);
}

/**
 * Deletes an Event in nexo, and in Google too when `alsoInGoogle` says so
 * (Google first, so a refusal leaves both). Without it a Pushed Event's Google
 * copy stays as an ordinary Google Event. Returns the snapshot Undo needs, which
 * brings the Event back in nexo only.
 */
export async function removeEvent(input: { eventId: string; alsoInGoogle: boolean }): Promise<events.EventSnapshot> {
  const link = await links.find("event", input.eventId);
  if (link !== undefined && input.alsoInGoogle) {
    const target = await accounts.writer(link.calendarId);
    try {
      await google.deleteEvent(target.bearer, target.googleId, link.googleEventId);
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
    }
  }
  const snapshot = await events.delete(input.eventId);
  await links.remove("event", input.eventId);
  return snapshot;
}

/** Every Pushed item, with the Calendar it was pushed to. */
export const pushed = links.all;
