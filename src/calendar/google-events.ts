/**
 * Google's Events as nexo keeps outside Events: instants, or days when they
 * last all day (D12, ADR-0002). Pure: no database, no network.
 */
import type { GoogleEvent } from "@/calendars/google";
import type { LocalDate } from "@/tasks/local-date";
import { addDays } from "./days";
import type { OutsideEvent } from "./ics";
import { zonedInstant } from "./zones";

/**
 * The Event, or null for one nexo does not show: a cancelled occurrence, a
 * "working location" marker, or one with no time.
 */
export function fromGoogle(event: GoogleEvent): OutsideEvent | null {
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
  return { ...entry, allDay: false, start, end: end > start ? end : start };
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
