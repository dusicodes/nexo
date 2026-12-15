import * as events from "@/events/events";
import { toGoogleTimes } from "@/calendar/push";
import * as accounts from "./accounts";
import * as google from "./google";
import * as links from "./links";

/**
 * Pushing nexo's own Events to Google (GLOSSARY.md, Pushed). Google is
 * written first: when it refuses, nothing changes in nexo and the Event stays
 * local only. Nothing is retried in the background (architecture.md, section 10).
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
  await links.add({ kind: "event", itemId: event.id, calendarId: input.calendarId, googleEventId: created.id });
}

/** Every Pushed item, with the Calendar it was pushed to. */
export const pushed = links.all;
