/**
 * Converting between instants and wall-clock time in an IANA time zone, using
 * the runtime's own time zone data (Intl). Outside Events are instants (D12,
 * ADR-0002); these place them on the owner's days and hours. Free of the
 * database so the browser can import it.
 */
import { fromMinutes, type WallClockTime } from "./times";
import type { LocalDate } from "@/tasks/local-date";

const formatters = new Map<string, Intl.DateTimeFormat>();

function partsAt(instant: number, zone: string) {
  let formatter = formatters.get(zone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]),
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

/** How far `zone`'s clocks are ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, zone: string): number {
  const { year, month, day, hour, minute, second } = partsAt(instant, zone);
  const wholeSecond = instant - (((instant % 1000) + 1000) % 1000);
  return Date.UTC(year, month - 1, day, hour, minute, second) - wholeSecond;
}

/**
 * The instant (milliseconds) a wall-clock time names in `zone`. The wall-clock
 * time is given as milliseconds as if it were UTC: `Date.UTC(...)` of its fields.
 */
export function zonedInstant(wallClock: number, zone: string): number {
  const guess = wallClock - offsetAt(wallClock, zone);
  // Near a clock change the offset at the first guess can differ; take the one at the answer.
  return wallClock - offsetAt(guess, zone);
}

/** The ISO instant of a wall-clock time on a day in `zone`; "24:00" is the next midnight. */
export function instantAt(day: LocalDate, time: WallClockTime, zone: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  const wallClock = Date.parse(`${day}T00:00:00Z`) + (hours * 60 + minutes) * 60_000;
  return new Date(zonedInstant(wallClock, zone)).toISOString();
}

/** The owner's day and minutes since midnight at `instant` in `zone`. */
export function wallClockAt(instant: number, zone: string): { day: LocalDate; minutes: number } {
  const { year, month, day, hour, minute } = partsAt(instant, zone);
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return { day: `${pad(year, 4)}-${pad(month)}-${pad(day)}`, minutes: hour * 60 + minute };
}

/** Where a timed outside Event sits on one of the owner's days. */
export type DaySpan = { day: LocalDate; start: WallClockTime; end: WallClockTime };

/**
 * The parts of `start` to `end` (ISO instants) on each of `days`, in the
 * owner's wall-clock time in `zone`. An Event running past midnight shows on
 * each day it touches; one with no length shows where it starts.
 */
export function spansOnDays(start: string, end: string, days: LocalDate[], zone: string): DaySpan[] {
  const from = wallClockAt(Date.parse(start), zone);
  const to = wallClockAt(Date.parse(end), zone);
  return days.flatMap((day) => {
    if (day < from.day || day > to.day) {
      return [];
    }
    const startMinutes = day === from.day ? from.minutes : 0;
    const endMinutes = day === to.day ? to.minutes : 24 * 60;
    const empty = endMinutes <= startMinutes;
    // An Event ending at midnight does not touch the day it ends on.
    if (empty && !(day === from.day && start === end)) {
      return [];
    }
    return [{ day, start: fromMinutes(startMinutes), end: fromMinutes(endMinutes) }];
  });
}
