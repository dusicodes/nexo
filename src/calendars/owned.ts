import type { EventTimes } from "@/events/events";
import { toGoogleTimes } from "@/calendar/push";
import * as accounts from "./accounts";
import * as google from "./google";

/**
 * Changing the Google Events the owner organises (GLOSSARY.md, Event): one
 * timed Event with no one else invited. Google is written first, in the
 * owner's zone and without telling anyone; the Calendar's cached copy follows
 * at once and the next fetch settles it. `calendarId` is nexo's id for the
 * Calendar, `googleEventId` Google's for the Event.
 */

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

/** Deletes a Google Event the owner organises, in Google and from the Calendar. */
export async function removeGoogleEvent(input: { calendarId: string; googleEventId: string }): Promise<void> {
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
