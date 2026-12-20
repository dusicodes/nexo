import { BlankEventTitleError, InvalidEventTimeError, type EventTimes } from "@/events/events";
import { fromGoogle } from "@/calendar/google-events";
import { isSameDaySpan } from "@/calendar/times";
import { isLocalDate } from "@/tasks/local-date";
import type { OutsideEvent } from "@/calendar/ics";
import { toGoogleTimes } from "@/calendar/targets";
import * as accounts from "./accounts";
import * as google from "./google";

export type ExternalEvent = OutsideEvent & { calendarId: string };

/**
 * Writing the owner's Google Events (GLOSSARY.md, Event; ADR-0006): new Events
 * made in a Google calendar, and changes to one timed Event the owner
 * organises with no one else invited. Google is written first, in the
 * owner's zone and without telling anyone; the Calendar's cached copy follows
 * at once and the next fetch settles it. `calendarId` is nexo's id for the
 * Calendar, `googleEventId` Google's for the Event.
 */

/**
 * Makes a new Event in a Google calendar, in the owner's zone, and shows it at
 * once. It is then a plain Google Event: nexo keeps no copy of its own.
 * Returns the Event as the Calendar lists it.
 */
export async function addGoogleEvent(input: {
  calendarId: string;
  title: string;
  times: EventTimes;
  zone: string;
}): Promise<ExternalEvent> {
  const title = input.title.trim();
  if (title === "") {
    throw new BlankEventTitleError();
  }
  if (!isLocalDate(input.times.day) || !isSameDaySpan(input.times.start, input.times.end)) {
    throw new InvalidEventTimeError(input.times);
  }
  const target = await accounts.writer(input.calendarId);
  let created: google.GoogleEvent;
  try {
    created = await google.insertEvent(target.bearer, target.googleId, {
      summary: title,
      ...toGoogleTimes(input.times, input.zone),
    });
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  await accounts.recordEvent(input.calendarId, created.id, created);
  const shown = fromGoogle(created);
  if (shown === null) {
    throw new accounts.GoogleWriteError();
  }
  return { ...shown, id: `${input.calendarId}:${shown.id}`, calendarId: input.calendarId };
}

/** Moves or renames a Google Event the owner organises. */
export async function changeGoogleEvent(input: {
  calendarId: string;
  googleEventId: string;
  title?: string;
  times?: EventTimes;
  zone: string;
}): Promise<void> {
  const event = await accounts.editableEvent(input.calendarId, input.googleEventId);
  const target = await accounts.writer(input.calendarId);
  const changes: Partial<google.NewGoogleEvent> = {};
  if (input.title !== undefined) {
    changes.summary = input.title.trim() || event.title;
  }
  if (input.times !== undefined) {
    Object.assign(changes, toGoogleTimes(input.times, input.zone));
  }
  let now: google.GoogleEvent;
  try {
    now = await google.patchEvent(target.bearer, target.googleId, input.googleEventId, changes);
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  await accounts.recordEvent(input.calendarId, input.googleEventId, now);
}

/** Thrown when a write that cannot be undone was not confirmed by the owner (ADR-0006, principle 6). */
export class ConfirmationNeededError extends Error {
  constructor() {
    super("The owner has not confirmed this change.");
    this.name = "ConfirmationNeededError";
  }
}

/**
 * Deletes a Google Event the owner organises, in Google and from the Calendar.
 * A delete cannot be undone, so it needs the owner's confirmation (ADR-0006).
 */
export async function removeGoogleEvent(input: {
  calendarId: string;
  googleEventId: string;
  confirmed: boolean;
}): Promise<void> {
  if (input.confirmed !== true) {
    throw new ConfirmationNeededError();
  }
  await accounts.editableEvent(input.calendarId, input.googleEventId);
  const target = await accounts.writer(input.calendarId);
  try {
    await google.deleteEvent(target.bearer, target.googleId, input.googleEventId);
  } catch (error) {
    if (!google.isGone(error)) {
      throw new accounts.GoogleWriteError({ cause: error });
    }
  }
  await accounts.recordEvent(input.calendarId, input.googleEventId, null);
}
