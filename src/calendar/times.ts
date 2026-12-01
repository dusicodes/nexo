/**
 * Wall-clock times on the Calendar (D12, ADR-0002): `HH:MM` text with no time
 * zone, "00:00" to "24:00", where "24:00" is the end of the day. Free of the
 * database so the browser can import it.
 */

/** A wall-clock time, `HH:MM`, from "00:00" to "24:00". */
export type WallClockTime = string;

const WALL_CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

export const MINUTES_PER_DAY = 24 * 60;

/** True when `value` is a wall-clock time written as `HH:MM`, "24:00" included. */
export function isWallClockTime(value: unknown): value is WallClockTime {
  return typeof value === "string" && WALL_CLOCK_TIME.test(value);
}

/** Minutes since midnight: "10:30" is 630. */
export function toMinutes(time: WallClockTime): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** The wall-clock time `minutes` after midnight, within the day: 630 is "10:30". */
export function fromMinutes(minutes: number): WallClockTime {
  const clamped = Math.min(Math.max(Math.round(minutes), 0), MINUTES_PER_DAY);
  const hours = String(Math.floor(clamped / 60)).padStart(2, "0");
  return `${hours}:${String(clamped % 60).padStart(2, "0")}`;
}

/** True when `start` to `end` is a span of time within one day. */
export function isSameDaySpan(start: unknown, end: unknown): boolean {
  return isWallClockTime(start) && isWallClockTime(end) && toMinutes(start) < toMinutes(end);
}

/** Dragging on the Calendar moves in steps of this many minutes. */
export const SNAP_MINUTES = 15;

/** `minutes` rounded to the nearest quarter hour. */
export function snap(minutes: number): number {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

type Span = { start: WallClockTime; end: WallClockTime };

/** Where an Event sits across its day's width: column `column` of `columns`. */
export type Placement = { column: number; columns: number };

/**
 * Places one day's Events side by side where they overlap in time, keyed by
 * id. Each Event takes the leftmost column free at its start, and Events that
 * overlap, directly or through others, split the width into as many columns as
 * they need. Events that only touch (one ends as the next starts) do not overlap.
 */
export function sideBySide(events: (Span & { id: string })[]): Map<string, Placement> {
  const placed = new Map<string, Placement>();
  const sorted = [...events].sort(
    (a, b) => toMinutes(a.start) - toMinutes(b.start) || toMinutes(b.end) - toMinutes(a.end),
  );
  // A group of Events that overlap, directly or through others.
  let group: { id: string; column: number }[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -1;
  const closeGroup = () => {
    for (const { id, column } of group) {
      placed.set(id, { column, columns: columnEnds.length });
    }
    group = [];
    columnEnds = [];
  };
  for (const event of sorted) {
    const start = toMinutes(event.start);
    const end = toMinutes(event.end);
    if (start >= groupEnd) {
      closeGroup();
    }
    let column = columnEnds.findIndex((columnEnd) => columnEnd <= start);
    if (column === -1) {
      column = columnEnds.length;
    }
    columnEnds[column] = end;
    group.push({ id: event.id, column });
    // A new group's old end is at most its start, so this is right for both.
    groupEnd = Math.max(groupEnd, end);
  }
  closeGroup();
  return placed;
}

/**
 * What the Calendar Panel names from today's Events at `minuteOfDay`: the
 * Event on now, or else the next to start; null once the day's are over.
 */
export function nextUp<E extends Span>(
  events: E[],
  minuteOfDay: number,
): { event: E; now: boolean } | null {
  const ahead = events
    .filter((event) => toMinutes(event.end) > minuteOfDay)
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  if (ahead.length === 0) {
    return null;
  }
  return { event: ahead[0], now: toMinutes(ahead[0].start) <= minuteOfDay };
}
