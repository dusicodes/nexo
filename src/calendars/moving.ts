import * as events from "@/events/events";
import type { CalendarEvent } from "@/events/events";
import { NEXO_CALENDAR_ID } from "@/calendar/colours";
import { nexoTimesFromGoogle, ruleOf } from "@/calendar/google-events";
import { fromGoogleRule, isRepeatRule, repeatDays, toGoogleRule, type Exception } from "@/calendar/repeat";
import { wallClockAt } from "@/calendar/zones";
import { addDays } from "@/calendar/days";
import * as google from "./google";
import { wallClockTimes } from "./wall-clock";
import * as accounts from "./accounts";
import { addGoogleEvent, ConfirmationNeededError, removeGoogleEvent, type ExternalEvent } from "./owned";

/**
 * Moving an Event to another Calendar (ADR-0006): from nexo's own to a Google
 * calendar, back, or between Google calendars. It is made in the new Calendar
 * first, so a refusal there changes nothing, and then taken out of the old
 * one. Taking it out cannot be undone, so the move needs the owner's
 * confirmation. A Google Event can only be moved when nexo may change it.
 * A repeating Event moves with all its occurrences, never one alone.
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

/** Everything an Event carries to its new Calendar: a repeating one with its rule and changed occurrences. */
type Moving = Omit<events.StoredEvent, "id">;

/** A nexo Event's cancelled occurrences as Google's EXDATE lines, at its start time in `zone`. */
function exdates(event: Moving, zone: string): string[] {
  const cancelled = event.exceptions.filter((exception) => exception.cancelled);
  const at = (day: string) => `${day.replaceAll("-", "")}T${event.start.replace(":", "")}00`;
  return cancelled.length === 0 ? [] : [`EXDATE;TZID=${zone}:${cancelled.map((exception) => at(exception.day)).join(",")}`];
}

/** What to move out of a Google calendar: the Event, or for an occurrence, its whole repeating Event. */
async function fromGoogle(calendarId: string, googleEventId: string, zone: string): Promise<Moving & { recurrence?: string[] }> {
  const event = await accounts.editableEvent(calendarId, googleEventId);
  const wallClock = event.allDay ? null : wallClockTimes(event, zone);
  if (event.allDay || wallClock === null) {
    throw new accounts.NotEditableError(googleEventId);
  }
  if (event.series === undefined) {
    return { title: event.title, ...wallClock, rule: null, exceptions: [] };
  }
  const target = await accounts.writer(calendarId);
  const { from, to } = accounts.cacheWindow();
  let series: google.GoogleEvent;
  let instances: google.GoogleEvent[];
  try {
    [series, instances] = await Promise.all([
      google.getEvent(target.bearer, target.googleId, event.series.id),
      google.listInstances(target.bearer, target.googleId, event.series.id, from, to),
    ]);
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  const first = nexoTimesFromGoogle(series, zone);
  const written = ruleOf(series);
  // nexo's own repeats on days, so an UNTIL instant becomes its day in the owner's zone.
  const rule = written === null ? null : fromGoogleRule(written, zone);
  if (first === null || rule === null || !isRepeatRule(rule)) {
    throw new accounts.NotEditableError(googleEventId);
  }
  const title = series.summary?.trim() || event.title;
  return {
    title,
    day: first.day,
    start: first.start,
    end: first.end,
    rule,
    exceptions: exceptionsOf({ ...first, title, rule }, instances, from, to, zone),
    recurrence: series.recurrence,
  };
}

/**
 * How a Google repeating Event's occurrences differ from its rule, as nexo
 * keeps them: the days within the cached range with no occurrence are
 * cancelled, and occurrences with their own title or times keep them.
 */
function exceptionsOf(
  series: { title: string; day: string; start: string; end: string; rule: string },
  instances: google.GoogleEvent[],
  from: Date,
  to: Date,
  zone: string,
): Exception[] {
  const firstShown = wallClockAt(from.getTime(), zone).day;
  // The last day may be cut short by the range's end, so it is not counted.
  const lastShown = addDays(wallClockAt(to.getTime(), zone).day, -1);
  const found = new Map<string, Exception>();
  for (const instance of instances) {
    const originalAt = instance.originalStartTime?.dateTime ?? instance.originalStartTime?.date;
    const shown = nexoTimesFromGoogle(instance, zone);
    if (instance.status === "cancelled" || originalAt === undefined || shown === null) {
      continue;
    }
    const originalDay = instance.originalStartTime?.date ?? wallClockAt(Date.parse(originalAt), zone).day;
    const times = { day: shown.day, start: shown.start, end: shown.end };
    const sameTimes = times.day === originalDay && times.start === series.start && times.end === series.end;
    const title = shown.title !== null && shown.title !== series.title ? shown.title : undefined;
    found.set(originalDay, {
      day: originalDay,
      ...(title === undefined ? {} : { title }),
      ...(sameTimes ? {} : { times }),
    });
  }
  // Past the last occurrence Google listed, nothing is known, so nothing counts as cancelled.
  const lastListed = [...found.keys()].sort().at(-1);
  const last = lastListed !== undefined && lastListed < lastShown ? lastListed : lastShown;
  return repeatDays(series.rule, series.day, firstShown < series.day ? series.day : firstShown, last).flatMap(
    (day): Exception[] => {
      const exception = found.get(day);
      if (exception === undefined) {
        return [{ day, cancelled: true }];
      }
      return Object.keys(exception).length > 1 ? [exception] : [];
    },
  );
}

/**
 * Moves an Event to another Calendar. A repeating Event always moves whole
 * (issue #53): its rule goes with it, and so do its cancelled occurrences.
 * Into nexo, occurrences changed on their own keep their changes too; into
 * Google, they take the series' title and times again.
 */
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

  const moving: Moving & { recurrence?: string[] } =
    from.kind === "nexo"
      ? await events.stored(from.eventId)
      : await fromGoogle(from.calendarId, from.googleEventId, zone);
  const times = { day: moving.day, start: moving.start, end: moving.end };

  let moved: MovedEvent;
  if (to === NEXO_CALENDAR_ID) {
    moved = { kind: "nexo", event: await events.addStored(moving) };
  } else {
    // From Google, its own rule lines go as they are; from nexo, its rule and the occurrences cancelled.
    const recurrence =
      moving.rule === null
        ? []
        : from.kind === "google" && moving.recurrence !== undefined
          ? [...moving.recurrence.filter((line) => !/^EXDATE/i.test(line)), ...exdates(moving, zone)]
          : [`RRULE:${toGoogleRule(moving.rule, zone)}`, ...exdates(moving, zone)];
    moved = { kind: "google", event: await addGoogleEvent({ calendarId: to, title: moving.title, times, zone, recurrence }) };
  }

  if (from.kind === "nexo") {
    await events.delete(from.eventId, "all");
  } else {
    await removeGoogleEvent({
      calendarId: from.calendarId,
      googleEventId: from.googleEventId,
      confirmed: true,
      scope: "all",
    });
  }
  return moved;
}
