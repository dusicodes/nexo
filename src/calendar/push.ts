/**
 * Pushing to Google (GLOSSARY.md, Pushed): which Calendar a new item goes to,
 * and how nexo's wall-clock times are written. Pure: no database, no network,
 * so the browser can import it.
 */
import type { OwnerCalendar, AccountCalendar } from "@/calendars/calendars";
import type { LocalDate } from "@/tasks/local-date";
import { addDays } from "./days";
import type { WallClockTime } from "./times";
import { isVisible } from "./visibility";

/** A Google time as the Calendar API takes it: wall-clock time in a named zone. */
export type GoogleWallTime = { dateTime: string; timeZone: string };

/**
 * An Event's or Planned time's day, start and end written for Google, with the
 * owner's zone attached (ADR-0002). An end of "24:00" is the next day's midnight.
 */
export function toGoogleTimes(
  { day, start, end }: { day: LocalDate; start: WallClockTime; end: WallClockTime },
  zone: string,
): { start: GoogleWallTime; end: GoogleWallTime } {
  const at = (when: WallClockTime): GoogleWallTime =>
    when === "24:00"
      ? { dateTime: `${addDays(day, 1)}T00:00:00`, timeZone: zone }
      : { dateTime: `${day}T${when}:00`, timeZone: zone };
  return { start: at(start), end: at(end) };
}

/**
 * The Google Calendars a new item could go to, in account order: switched on,
 * written to by nexo, and in an account that is not waiting to be connected again.
 */
export function pushTargets(calendars: OwnerCalendar[]): AccountCalendar[] {
  return calendars.filter(
    (calendar): calendar is AccountCalendar =>
      calendar.kind === "account" && isVisible(calendar) && calendar.writable && !calendar.reconnect,
  );
}

/**
 * Where a new item goes by default: the first of the targets. Null means no
 * Google Calendar qualifies, so it stays in nexo only.
 */
export function pickTarget(calendars: OwnerCalendar[]): AccountCalendar | null {
  return pushTargets(calendars)[0] ?? null;
}
