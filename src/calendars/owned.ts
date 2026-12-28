import { BlankEventTitleError, CannotMoveSeriesError, InvalidEventTimeError, type EventTimes, type Scope } from "@/events/events";
import { fromGoogle, nexoTimesFromGoogle, ruleOf } from "@/calendar/google-events";
import {
  daysBetween,
  fromGoogleRule,
  isRepeatChoice,
  ruleAfterMove,
  ruleOfChoice,
  toGoogleRule,
  type RepeatChoice,
} from "@/calendar/repeat";
import { isSameDaySpan } from "@/calendar/times";
import { addDays } from "@/calendar/days";
import { isLocalDate } from "@/tasks/local-date";
import type { OutsideEvent, TimedOutsideEvent } from "@/calendar/ics";
import { toGoogleTimes } from "@/calendar/targets";
import { wallClockTimes } from "./wall-clock";
import * as accounts from "./accounts";
import * as google from "./google";

export type ExternalEvent = OutsideEvent & { calendarId: string };

/**
 * Writing the owner's Google Events (GLOSSARY.md, Event; ADR-0006): new Events
 * made in a Google calendar, and changes to one timed Event the owner
 * organises with no one else invited. Google is written first, in the
 * owner's zone and without telling anyone; the Calendar's cached copy follows
 * at once and the next fetch settles it. `calendarId` is nexo's id for the
 * Calendar, `googleEventId` Google's for the Event. A repeating Event
 * (issue #53) is written with its RRULE, and Google works out its
 * occurrences; a change to one occurrence is for it alone or, with scope
 * "all", for the repeating Event itself.
 */

/** Thrown when a repeat is not one of the Repeat menu's presets or a well-formed custom repeat. */
export class InvalidRepeatError extends Error {
  constructor() {
    super("Not a repeat nexo offers.");
    this.name = "InvalidRepeatError";
  }
}

/** Google's rule lines for a choice of the Repeat menu on its first day, in `zone`; none for "none". */
function recurrenceFor(repeat: unknown, day: string, zone: string): string[] {
  if (!isRepeatChoice(repeat, day)) {
    throw new InvalidRepeatError();
  }
  const rule = ruleOfChoice(repeat, day);
  return rule === null ? [] : [`RRULE:${toGoogleRule(rule, zone)}`];
}

/** Refreshes the cached occurrences of a repeating Event (or the Event made to repeat) from Google. */
async function refreshSeries(calendarId: string, bearer: string, googleCalendarId: string, seriesId: string) {
  const series = await google.getEvent(bearer, googleCalendarId, seriesId);
  const { from, to } = accounts.cacheWindow();
  const instances =
    series.recurrence === undefined ? [] : await google.listInstances(bearer, googleCalendarId, seriesId, from, to);
  await accounts.recordSeries(calendarId, seriesId, series, instances);
  return { series, instances };
}

/**
 * Makes a new Event in a Google calendar, in the owner's zone, and shows it at
 * once, repeating by a preset of the Repeat menu (none by default). It is then
 * a plain Google Event: nexo keeps no copy of its own. Returns the Event as
 * the Calendar lists it: a repeating one as its first occurrence.
 */
export async function addGoogleEvent(input: {
  calendarId: string;
  title: string;
  times: EventTimes;
  zone: string;
  repeat?: RepeatChoice;
  /** Rule lines to write as they are, as moving a repeating Event does; takes the place of `repeat`. */
  recurrence?: string[];
}): Promise<ExternalEvent> {
  const title = input.title.trim();
  if (title === "") {
    throw new BlankEventTitleError();
  }
  if (!isLocalDate(input.times.day) || !isSameDaySpan(input.times.start, input.times.end)) {
    throw new InvalidEventTimeError(input.times);
  }
  const recurrence = input.recurrence ?? recurrenceFor(input.repeat ?? "none", input.times.day, input.zone);
  const target = await accounts.writer(input.calendarId);
  let created: google.GoogleEvent;
  try {
    created = await google.insertEvent(target.bearer, target.googleId, {
      summary: title,
      ...toGoogleTimes(input.times, input.zone),
      ...(recurrence.length > 0 ? { recurrence } : {}),
    });
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  let shown: OutsideEvent | null;
  if (recurrence.length > 0) {
    // The Event is written; if its occurrences cannot be read now, the next fetch brings them.
    const { instances } = await refreshSeries(input.calendarId, target.bearer, target.googleId, created.id).catch(
      () => ({ instances: [] as google.GoogleEvent[] }),
    );
    const first = instances[0] ?? created;
    shown = fromGoogle(first, new Map([[created.id, created]]));
  } else {
    await accounts.recordEvent(input.calendarId, created.id, created);
    shown = fromGoogle(created);
  }
  if (shown === null) {
    throw new accounts.GoogleWriteError();
  }
  return { ...shown, id: `${input.calendarId}:${shown.id}`, calendarId: input.calendarId };
}

/** The repeating Event an occurrence belongs to, when the change is for all of them; null otherwise. */
const seriesOf = (event: TimedOutsideEvent, scope: Scope): string | null =>
  scope === "all" && event.series !== undefined ? event.series.id : null;

/**
 * Moves or renames a Google Event the owner organises. For an occurrence of
 * a repeating Event, `scope` says whether only it changes or all of them: then
 * every occurrence takes the new start and end, and moves by as many days as
 * this one did.
 */
export async function changeGoogleEvent(input: {
  calendarId: string;
  googleEventId: string;
  title?: string;
  times?: EventTimes;
  zone: string;
  scope?: Scope;
}): Promise<void> {
  const event = (await accounts.editableEvent(input.calendarId, input.googleEventId)) as TimedOutsideEvent;
  const target = await accounts.writer(input.calendarId);
  const seriesId = seriesOf(event, input.scope ?? "this");
  const changes: Partial<google.NewGoogleEvent> = {};
  if (input.title !== undefined) {
    changes.summary = input.title.trim() || event.title;
  }
  try {
    if (input.times !== undefined) {
      Object.assign(
        changes,
        seriesId === null ? toGoogleTimes(input.times, input.zone) : await seriesTimes(target, seriesId, event, input.times, input.zone),
      );
    }
    if (seriesId === null) {
      const now = await google.patchEvent(target.bearer, target.googleId, input.googleEventId, changes);
      await accounts.recordEvent(input.calendarId, input.googleEventId, now);
      return;
    }
    await google.patchEvent(target.bearer, target.googleId, seriesId, changes);
  } catch (error) {
    throw error instanceof CannotMoveSeriesError || error instanceof accounts.NotEditableError
      ? error
      : new accounts.GoogleWriteError({ cause: error });
  }
  await refreshSeries(input.calendarId, target.bearer, target.googleId, seriesId).catch(() => undefined);
}

/**
 * A repeating Event's new start and end (and rule) when one of its
 * occurrences moves to `times` with every other: the series' first day moves
 * by as many days, and a preset rule follows the new weekday.
 */
async function seriesTimes(
  target: { bearer: string; googleId: string },
  seriesId: string,
  occurrence: TimedOutsideEvent,
  times: EventTimes,
  zone: string,
): Promise<Partial<google.NewGoogleEvent>> {
  const series = await google.getEvent(target.bearer, target.googleId, seriesId);
  const first = nexoTimesFromGoogle(series, zone);
  const shown = wallClockTimes(occurrence, zone);
  if (first === null || shown === null) {
    throw new accounts.NotEditableError(seriesId);
  }
  const days = daysBetween(shown.day, times.day);
  const firstDay = addDays(first.day, days);
  const moved = toGoogleTimes({ day: firstDay, start: times.start, end: times.end }, zone);
  if (days === 0) {
    return moved;
  }
  const rule = ruleOf(series);
  const after = rule === null ? null : ruleAfterMove(fromGoogleRule(rule, zone), first.day, firstDay);
  if (after === null) {
    // A rule nexo cannot read: its days cannot be worked out again for another first day.
    throw new CannotMoveSeriesError(seriesId);
  }
  const recurrence = (series.recurrence ?? []).map((line) =>
    /^RRULE:/i.test(line) ? `RRULE:${toGoogleRule(after, zone)}` : line,
  );
  return { ...moved, recurrence };
}

/** Thrown when a write that cannot be undone was not confirmed by the owner (ADR-0006, principle 6). */
export class ConfirmationNeededError extends Error {
  constructor() {
    super("The owner has not confirmed this change.");
    this.name = "ConfirmationNeededError";
  }
}

/**
 * Deletes a Google Event the owner organises, in Google and from the Calendar:
 * for an occurrence of a repeating Event, only it or, with scope "all", every
 * occurrence. A delete cannot be undone, so it needs the owner's confirmation (ADR-0006).
 */
export async function removeGoogleEvent(input: {
  calendarId: string;
  googleEventId: string;
  confirmed: boolean;
  scope?: Scope;
}): Promise<void> {
  if (input.confirmed !== true) {
    throw new ConfirmationNeededError();
  }
  const event = (await accounts.editableEvent(input.calendarId, input.googleEventId)) as TimedOutsideEvent;
  const target = await accounts.writer(input.calendarId);
  const seriesId = seriesOf(event, input.scope ?? "this");
  try {
    await google.deleteEvent(target.bearer, target.googleId, seriesId ?? input.googleEventId);
  } catch (error) {
    if (!google.isGone(error)) {
      throw new accounts.GoogleWriteError({ cause: error });
    }
  }
  if (seriesId === null) {
    await accounts.recordEvent(input.calendarId, input.googleEventId, null);
  } else {
    await accounts.recordSeries(input.calendarId, seriesId, null, []);
  }
}

/**
 * Makes a Google Event the owner organises repeat as the Repeat menu chose (a
 * preset or a custom repeat), or stop repeating ("none"), for the whole series; the rule is worked
 * out from its first day. Stopping a repeat leaves only the first occurrence,
 * which deletes the rest in Google, so it needs the owner's confirmation.
 */
export async function setGoogleRepeat(input: {
  calendarId: string;
  googleEventId: string;
  repeat: RepeatChoice;
  zone: string;
  confirmed: boolean;
}): Promise<void> {
  const event = (await accounts.editableEvent(input.calendarId, input.googleEventId)) as TimedOutsideEvent;
  if (event.series !== undefined && input.repeat === "none" && input.confirmed !== true) {
    throw new ConfirmationNeededError();
  }
  const target = await accounts.writer(input.calendarId);
  const seriesId = event.series?.id ?? input.googleEventId;
  try {
    const series = await google.getEvent(target.bearer, target.googleId, seriesId);
    const first = nexoTimesFromGoogle(series, input.zone);
    if (first === null) {
      throw new accounts.NotEditableError(seriesId);
    }
    await google.patchEvent(target.bearer, target.googleId, seriesId, {
      recurrence: recurrenceFor(input.repeat, first.day, input.zone),
    });
  } catch (error) {
    throw error instanceof accounts.NotEditableError || error instanceof InvalidRepeatError
      ? error
      : new accounts.GoogleWriteError({ cause: error });
  }
  await refreshSeries(input.calendarId, target.bearer, target.googleId, seriesId).catch(() => undefined);
}
