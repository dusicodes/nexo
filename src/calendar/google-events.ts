/**
 * Google's Events as nexo keeps outside Events: instants, or days when they
 * last all day (D12, ADR-0002). Pure: no database, no network.
 */
import type { GoogleEvent } from "@/calendars/google";
import type { LocalDate } from "@/tasks/local-date";
import { addDays } from "./days";
import type { OutsideEvent } from "./ics";
import { fromMinutes, type WallClockTime } from "./times";
import { wallClockAt, zonedInstant } from "./zones";

/** A repeating Event's RRULE line, without its "RRULE:" prefix; null when it has none. */
export function ruleOf(event: Pick<GoogleEvent, "recurrence">): string | null {
  const line = event.recurrence?.find((entry) => /^RRULE:/i.test(entry));
  return line === undefined ? null : line.slice("RRULE:".length);
}

/** The day a Google time falls on where it was written: the date its own text gives. */
const dayOf = (time: GoogleEvent["start"]): LocalDate | null =>
  time?.date ?? (time?.dateTime ? time.dateTime.slice(0, 10) : null);

/**
 * The Event, or null for one nexo does not show: a cancelled occurrence, a
 * "working location" marker, or one with no time. `repeating` holds the
 * calendar's repeating Events by id, so an occurrence can say how it repeats.
 */
export function fromGoogle(event: GoogleEvent, repeating: Map<string, GoogleEvent> = new Map()): OutsideEvent | null {
  if (event.status === "cancelled" || event.eventType === "workingLocation") {
    return null;
  }
  const entry = {
    id: event.id,
    title: event.summary?.trim() || "Busy",
    location: event.location?.trim() || null,
  };
  if (event.start?.date) {
    const day = event.start.date;
    // Google's end of an all-day Event is the day after its last.
    const lastDay = event.end?.date && event.end.date > day ? addDays(event.end.date, -1) : day;
    return { ...entry, allDay: true, day, lastDay };
  }
  if (!event.start?.dateTime) {
    return null;
  }
  const start = new Date(event.start.dateTime).toISOString();
  const end = event.end?.dateTime ? new Date(event.end.dateTime).toISOString() : start;
  const timed = { ...entry, allDay: false as const, start, end: end > start ? end : start, editable: isOwnEvent(event) };
  if (event.recurringEventId === undefined) {
    return timed;
  }
  const series = repeating.get(event.recurringEventId);
  return {
    ...timed,
    series: {
      id: event.recurringEventId,
      rule: series === undefined ? null : ruleOf(series),
      firstDay: series === undefined ? null : dayOf(series.start),
    },
  };
}

/**
 * Whether nexo may change a Google Event: one timed Event the owner organises
 * (or made on their own calendar) that nobody else is invited to, so changing
 * it sends no one anything, and that is not a special kind. An occurrence of
 * a repeating Event counts (issue #53); the change is then for it or for all.
 */
function isOwnEvent(event: GoogleEvent): boolean {
  const organisedByOwner = event.organizer ? event.organizer.self === true : event.creator?.self === true;
  const alone = (event.attendees ?? []).every((attendee) => attendee.self === true);
  const plain = event.eventType === undefined || event.eventType === "default";
  // A repeating Event itself is never shown, only its occurrences.
  return organisedByOwner && alone && plain && event.recurrence === undefined;
}

const midnight = (day: LocalDate, zone: string) => zonedInstant(Date.parse(`${day}T00:00:00Z`), zone);

/**
 * True when the Event falls within `from` to `to` (instants, end excluded).
 * All-day Events count by their days in `zone`, the owner's own.
 */
export function overlaps(event: OutsideEvent, from: Date, to: Date, zone: string): boolean {
  const start = event.allDay ? midnight(event.day, zone) : Date.parse(event.start);
  const end = event.allDay ? midnight(addDays(event.lastDay, 1), zone) : Date.parse(event.end);
  // An Event with no length still shows when it starts within the range.
  return start < to.getTime() && (end > from.getTime() || (end === start && start >= from.getTime()));
}

/**
 * A Google Event as nexo's own Event holds times: its day and a wall-clock span
 * within it, read in the zone Google names for the Event, or `fallbackZone`,
 * the one nexo wrote it in. Null when nexo cannot hold it: all-day, past
 * midnight, or several days (ADR-0002). `title` is null when Google has none.
 */
export function nexoTimesFromGoogle(
  event: GoogleEvent,
  fallbackZone: string,
): { title: string | null; day: LocalDate; start: WallClockTime; end: WallClockTime } | null {
  if (!event.start?.dateTime || !event.end?.dateTime) {
    return null;
  }
  const readIn = (zone: string) => {
    const start = wallClockAt(Date.parse(event.start!.dateTime!), zone);
    const end = wallClockAt(Date.parse(event.end!.dateTime!), zone);
    return { start, end };
  };
  let spans: ReturnType<typeof readIn>;
  try {
    spans = readIn(event.start.timeZone ?? fallbackZone);
  } catch {
    // A zone name this runtime does not know: the one nexo wrote it in.
    spans = readIn(fallbackZone);
  }
  const { start, end } = spans;
  const sameDay = end.day === start.day && end.minutes > start.minutes;
  const untilMidnight = end.day === addDays(start.day, 1) && end.minutes === 0 && start.minutes < 24 * 60;
  if (!sameDay && !untilMidnight) {
    return null;
  }
  return {
    title: event.summary?.trim() || null,
    day: start.day,
    start: fromMinutes(start.minutes),
    end: sameDay ? fromMinutes(end.minutes) : "24:00",
  };
}
