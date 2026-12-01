/**
 * Planned time (GLOSSARY.md): the optional start and end on a Task's Planned
 * day when the owner means to do it, as wall-clock `HH:MM` text (D12,
 * ADR-0002). Free of the database so the browser can import it.
 */
import {
  fromMinutes,
  isSameDaySpan,
  isWallClockTime,
  MINUTES_PER_DAY,
  toMinutes,
  type WallClockTime,
} from "@/calendar/times";
import type { LocalDate } from "./local-date";

/** A Planned time: a start and a later end on the Task's Planned day. */
export type PlannedTime = { start: WallClockTime; end: WallClockTime };

/** When a Task is meant to be done: its Planned day, and its Planned time on it, if any. */
export type TaskPlan = { plannedDay: LocalDate; plannedTime: PlannedTime | null };

/** True when `value` is a Planned time: a span of wall-clock time within one day. */
export function isPlannedTime(value: unknown): value is PlannedTime {
  return (
    typeof value === "object" &&
    value !== null &&
    isSameDaySpan((value as PlannedTime).start, (value as PlannedTime).end)
  );
}

/** A clock time as typed: "9", "9:30", "09:30" or "9.30". */
const TYPED_TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?`;
const TYPED_PLANNED_TIME = new RegExp(
  String.raw`^${TYPED_TIME}(?:\s*(?:-|–|—|to)\s*${TYPED_TIME})?$`,
  "i",
);

/** A typed hour and minutes as `HH:MM`, or null when they are not a time of day. */
function wallClock(hours: string, minutes = "00"): WallClockTime | null {
  const time = `${hours.padStart(2, "0")}:${minutes}`;
  return isWallClockTime(time) ? time : null;
}

/** A start on its own lasts this long, or until midnight. */
const START_ONLY_MINUTES = 60;

/**
 * Reads what the owner typed in Today's time control: a start and an end
 * ("14:00–15:30", "9-10", "9:30 to 11"), or a start alone, which lasts an
 * hour. Blank is no time (null); anything else that is not a span of time
 * within one day is "invalid". Only this control is read: titles never are.
 */
export function readPlannedTime(text: string): PlannedTime | null | "invalid" {
  const trimmed = text.trim();
  if (trimmed === "") {
    return null;
  }
  const match = TYPED_PLANNED_TIME.exec(trimmed);
  if (match === null) {
    return "invalid";
  }
  const [, startHours, startMinutes, endHours, endMinutes] = match;
  const start = wallClock(startHours, startMinutes);
  if (start === null) {
    return "invalid";
  }
  const end =
    endHours === undefined
      ? fromMinutes(Math.min(toMinutes(start) + START_ONLY_MINUTES, MINUTES_PER_DAY))
      : wallClock(endHours, endMinutes);
  const time = { start, end };
  return isPlannedTime(time) ? time : "invalid";
}

/** A Planned time as Today's time control shows it: "14:00–15:30". */
export function writePlannedTime({ start, end }: PlannedTime): string {
  return `${start}–${end}`;
}
