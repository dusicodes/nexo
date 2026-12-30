/**
 * Where a new Event goes (ADR-0006, GLOSSARY.md, Default calendar): nexo's own
 * Calendar or a Google calendar nexo may write to, and how nexo's wall-clock
 * times are written to Google. Pure: no database, no network, so the browser
 * can import it.
 */
import type { OwnerCalendar, AccountCalendar } from "@/calendars/calendars";
import type { LocalDate } from "@/tasks/local-date";
import { NEXO_CALENDAR_ID } from "./colours";
import { addDays } from "./days";
import type { WallClockTime } from "./times";
import { isVisible } from "./visibility";

/** A Google time as the Calendar API takes it: wall-clock time in a named zone. */
export type GoogleWallTime = { dateTime: string; timeZone: string };

/**
 * An Event's day, start and end written for Google, with the owner's zone
 * attached (ADR-0002). An end of "24:00" is the next day's midnight.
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
 * The Google calendars a new Event can go to, in account order: switched on,
 * writable, and in an account that is not waiting to be connected again.
 */
export function googleTargets(calendars: OwnerCalendar[]): AccountCalendar[] {
  return calendars.filter(
    (calendar): calendar is AccountCalendar =>
      calendar.kind === "account" && isVisible(calendar) && calendar.writable && !calendar.reconnect,
  );
}

/** Why the Default calendar the owner chose cannot take new Events now, so nexo's own is used. */
export type DefaultFallback = "gone" | "read-only" | "reconnect" | "hidden";

/**
 * The Calendar new Events go to: the owner's Default calendar while it can
 * take them, otherwise nexo's own with the reason. nexo never picks another
 * Google calendar by itself.
 */
export function defaultTarget(
  calendars: OwnerCalendar[],
  chosen: string,
): { id: string; fallback: DefaultFallback | null } {
  if (chosen === NEXO_CALENDAR_ID) {
    return { id: NEXO_CALENDAR_ID, fallback: null };
  }
  const calendar = calendars.find((candidate) => candidate.id === chosen);
  const fallback = (reason: DefaultFallback) => ({ id: NEXO_CALENDAR_ID, fallback: reason });
  if (calendar === undefined || calendar.kind !== "account") {
    return fallback("gone");
  }
  if (calendar.reconnect) {
    return fallback("reconnect");
  }
  if (!calendar.writable) {
    return fallback("read-only");
  }
  if (!isVisible(calendar)) {
    return fallback("hidden");
  }
  return { id: calendar.id, fallback: null };
}

/** The Google calendar the toggle picks when the owner switches the default to Google: the first account's main one. */
export function mainGoogleTarget(calendars: OwnerCalendar[]): AccountCalendar | null {
  const targets = googleTargets(calendars);
  return targets.find((calendar) => calendar.main) ?? targets[0] ?? null;
}
