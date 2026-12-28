import ICAL from "ical.js";
import type { LocalDate } from "@/tasks/local-date";
import { zonedInstant } from "./zones";

/**
 * Reading iCal/ICS calendars, the text a Subscription's link gives
 * (GLOSSARY.md, Subscription). Outside Events are instants, or days when they
 * last all day (D12, ADR-0002): repeating Events (RRULE, RDATE, EXDATE and
 * changed or cancelled occurrences) are expanded only for the range asked for,
 * and each occurrence's wall-clock time is read in its own time zone, so a
 * weekly 09:00 lecture in London stays at 09:00 London time across a clock
 * change. Pure: no database, no network.
 */

/** An Event from outside nexo that happens at a time, between two instants. */
export type TimedOutsideEvent = {
  id: string;
  title: string;
  location: string | null;
  allDay: false;
  /** ISO instant, UTC. */
  start: string;
  /** ISO instant, UTC; after start, or equal to it for an Event with no length. */
  end: string;
  /**
   * True for a Google Event nexo may change: single, timed, organised by the
   * owner, with no one else invited (GLOSSARY.md, Event). Never set by a Subscription.
   */
  editable?: boolean;
  /** Set on an occurrence of a repeating Google Event. Never set by a Subscription. */
  series?: OutsideSeries;
};

/** What an occurrence of a repeating Google Event knows of its series (issue #53). */
export type OutsideSeries = {
  /** Google's id for the repeating Event itself. */
  id: string;
  /** Its RRULE text, without the "RRULE:" prefix; null when Google did not give it. */
  rule: string | null;
  /** The day of its first occurrence, which the Repeat menu's words are for; null when not known. */
  firstDay: LocalDate | null;
};

/** An Event from outside nexo that lasts whole days, from `day` to `lastDay` included. */
export type AllDayOutsideEvent = {
  id: string;
  title: string;
  location: string | null;
  allDay: true;
  day: LocalDate;
  lastDay: LocalDate;
};

export type OutsideEvent = TimedOutsideEvent | AllDayOutsideEvent;

/** Thrown when text is not an iCal calendar. */
export class NotACalendarError extends Error {
  constructor() {
    super("That is not an iCal calendar.");
    this.name = "NotACalendarError";
  }
}

/** A calendar read from ICS text, ready to be expanded for any range. */
export type ParsedCalendar = {
  /** The name the calendar gives itself (X-WR-CALNAME), if any. */
  name: string | null;
  events: ICAL.Event[];
  /** Time zones the calendar defines itself (VTIMEZONE), by TZID. */
  zones: Map<string, ICAL.Timezone>;
};

/** Reads ICS text. Throws NotACalendarError when it is not a calendar. */
export function parseCalendar(text: string): ParsedCalendar {
  let calendar: ICAL.Component;
  try {
    calendar = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new NotACalendarError();
  }
  if (calendar.name !== "vcalendar") {
    throw new NotACalendarError();
  }

  const zones = new Map<string, ICAL.Timezone>();
  for (const component of calendar.getAllSubcomponents("vtimezone")) {
    const zone = new ICAL.Timezone(component);
    zones.set(zone.tzid, zone);
    // ical.js looks zones up here while it expands repeats, to compare a zoned
    // start with an UNTIL, EXDATE or RECURRENCE-ID given in UTC.
    ICAL.TimezoneService.register(zone);
  }

  // Changed occurrences are VEVENTs of their own with the master's UID and a
  // RECURRENCE-ID; each joins its master. One with no master stands alone.
  const all = calendar.getAllSubcomponents("vevent").map((component) => new ICAL.Event(component));
  const masters = new Map<string, ICAL.Event>();
  for (const event of all) {
    if (!event.isRecurrenceException()) {
      masters.set(event.uid, event);
    }
  }
  const events = [...masters.values()];
  for (const event of all) {
    if (event.isRecurrenceException()) {
      const master = masters.get(event.uid);
      if (master === undefined) {
        events.push(event);
      } else {
        // ical.js matches a changed occurrence by its RECURRENCE-ID's text, so
        // one given in UTC (as Google writes them) is put in the start's zone first.
        const zone = master.startDate.zone;
        if (event.recurrenceId.zone !== zone && zone?.tzid !== "floating" && !event.recurrenceId.isDate) {
          event.recurrenceId = event.recurrenceId.convertToZone(zone);
        }
        master.relateException(event);
      }
    }
  }

  const name = calendar.getFirstPropertyValue("x-wr-calname");
  return { name: typeof name === "string" && name.trim() !== "" ? name.trim() : null, events, zones };
}

/** Stops a rule that never ends, or a broken one, from running forever. */
const MAX_OCCURRENCES = 20_000;

/**
 * The Events of a calendar that overlap `from` to `to` (instants, end
 * excluded). `floatingZone` is the IANA zone for times the calendar gives
 * with no zone at all, which mean "at this clock time wherever you are": the
 * owner's own zone. All-day Events count by their days in that zone too.
 */
export function eventsBetween(
  calendar: ParsedCalendar,
  from: Date,
  to: Date,
  floatingZone: string,
): OutsideEvent[] {
  const range = { from: from.getTime(), to: to.getTime() };
  const found: OutsideEvent[] = [];
  const toInstant = (time: ICAL.Time, item: ICAL.Event, property: "dtstart" | "dtend") =>
    instantOf(time, zoneId(time, item, property), calendar.zones, floatingZone);

  /**
   * Adds one occurrence. `endProperty` names where its end's zone is written:
   * DTEND for a single Event, DTSTART for a repeat, whose end ical.js works
   * out from its start.
   */
  const add = (
    item: ICAL.Event,
    start: ICAL.Time,
    end: ICAL.Time,
    recurrenceId: ICAL.Time | null,
    endProperty: "dtstart" | "dtend",
  ) => {
    if (cancelled(item)) {
      return;
    }
    const id = recurrenceId === null ? item.uid : `${item.uid}/${recurrenceId.toString()}`;
    const title = item.summary?.trim() || "Busy";
    const location = item.location?.trim() || null;
    if (start.isDate) {
      const day = dayOf(start);
      // DTEND of an all-day Event is the day after its last.
      const lastDay = end.isDate && end.compare(start) > 0 ? dayBefore(end) : day;
      const startsAt = instantOf(start, null, calendar.zones, floatingZone);
      const endsAt = instantOf(end.compare(start) > 0 ? end : nextDay(start), null, calendar.zones, floatingZone);
      if (startsAt < range.to && endsAt > range.from) {
        found.push({ id, title, location, allDay: true, day, lastDay });
      }
      return;
    }
    const startsAt = toInstant(start, item, "dtstart");
    const endsAt = Math.max(toInstant(end, item, endProperty), startsAt);
    // An Event with no length still shows when it starts within the range.
    if (startsAt < range.to && (endsAt > range.from || (endsAt === startsAt && startsAt >= range.from))) {
      found.push({
        id,
        title,
        location,
        allDay: false,
        start: new Date(startsAt).toISOString(),
        end: new Date(endsAt).toISOString(),
      });
    }
  };

  for (const event of calendar.events) {
    if (!event.isRecurring()) {
      add(event, event.startDate, endOf(event), event.isRecurrenceException() ? event.recurrenceId : null, "dtend");
      continue;
    }
    const seen = new Set<string>();
    const occurrences = event.iterator();
    for (let count = 0, next = occurrences.next(); next && count < MAX_OCCURRENCES; next = occurrences.next(), count++) {
      // Occurrences come in order of their original start; past the range's end, no later one can start within it.
      if (toInstant(next, event, "dtstart") >= range.to) {
        break;
      }
      const details = event.getOccurrenceDetails(next);
      seen.add(details.recurrenceId.toString());
      add(details.item, details.startDate, details.endDate, details.recurrenceId, "dtstart");
    }
    // A changed occurrence may have been moved into the range from a later original time.
    for (const exception of Object.values(event.exceptions) as ICAL.Event[]) {
      if (!seen.has(exception.recurrenceId.toString())) {
        add(exception, exception.startDate, endOf(exception), exception.recurrenceId, "dtend");
      }
    }
  }
  return found;
}

function cancelled(event: ICAL.Event): boolean {
  const status = event.component.getFirstPropertyValue("status");
  return typeof status === "string" && status.toUpperCase() === "CANCELLED";
}

/** An Event's end: DTEND, or DTSTART plus DURATION, or for a day without either, the next day. */
function endOf(event: ICAL.Event): ICAL.Time {
  const hasEnd = event.component.hasProperty("dtend") || event.component.hasProperty("duration");
  if (hasEnd) {
    return event.endDate;
  }
  return event.startDate.isDate ? nextDay(event.startDate) : event.startDate;
}

function nextDay(time: ICAL.Time): ICAL.Time {
  const next = time.clone();
  next.adjust(1, 0, 0, 0);
  return next;
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

function dayOf(time: ICAL.Time): LocalDate {
  return `${pad(time.year, 4)}-${pad(time.month)}-${pad(time.day)}`;
}

function dayBefore(time: ICAL.Time): LocalDate {
  const previous = time.clone();
  previous.adjust(-1, 0, 0, 0);
  return dayOf(previous);
}

/**
 * Which zone a time is in: "UTC", a TZID, or null for a floating time. A
 * time in a zone the calendar defines carries it; otherwise it is read from
 * the TZID of the property the time came from (`property`, or DTSTART when
 * the Event has none), since ical.js leaves zones it does not know floating.
 */
function zoneId(time: ICAL.Time, item: ICAL.Event, property: "dtstart" | "dtend"): string | null {
  if (time.zone === ICAL.Timezone.utcTimezone) {
    return "UTC";
  }
  const carried = time.zone?.tzid;
  if (carried && time.zone !== ICAL.Timezone.localTimezone && carried !== "floating") {
    return carried;
  }
  const written =
    item.component.getFirstProperty(property) ?? item.component.getFirstProperty("dtstart");
  const tzid = written?.getParameter("tzid");
  if (typeof tzid === "string") {
    return tzid;
  }
  return written?.getFirstValue() instanceof ICAL.Time &&
    (written.getFirstValue() as ICAL.Time).zone === ICAL.Timezone.utcTimezone
    ? "UTC"
    : null;
}

const knownZones = new Map<string, boolean>();

/** True when the runtime knows `zone` as an IANA time zone. */
function isIanaZone(zone: string): boolean {
  let known = knownZones.get(zone);
  if (known === undefined) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      known = true;
    } catch {
      known = false;
    }
    knownZones.set(zone, known);
  }
  return known;
}

/**
 * The instant (milliseconds) a wall-clock time in `zone` names. IANA zones
 * use the runtime's own time zone data; a zone only the calendar defines
 * (Outlook's "W. Europe Standard Time", say) uses its VTIMEZONE; anything
 * else, and floating times, are read in `floatingZone`.
 */
function instantOf(
  time: ICAL.Time,
  zone: string | null,
  zones: Map<string, ICAL.Timezone>,
  floatingZone: string,
): number {
  const wallClock = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  if (zone === "UTC") {
    return wallClock;
  }
  if (zone !== null && !isIanaZone(zone)) {
    const defined = zones.get(zone);
    if (defined !== undefined) {
      return wallClock - defined.utcOffset(time) * 1000;
    }
  }
  return zonedInstant(wallClock, zone !== null && isIanaZone(zone) ? zone : floatingZone);
}
