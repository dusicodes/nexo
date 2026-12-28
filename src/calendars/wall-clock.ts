import type { EventTimes } from "@/events/events";
import { addDays } from "@/calendar/days";
import { fromMinutes, isSameDaySpan } from "@/calendar/times";
import { wallClockAt } from "@/calendar/zones";

/** A Google Event's times as nexo's own wall-clock times in `zone`; null when it does not fit one day there. */
export function wallClockTimes(event: { start: string; end: string }, zone: string): EventTimes | null {
  const start = wallClockAt(Date.parse(event.start), zone);
  const end = wallClockAt(Date.parse(event.end), zone);
  const endTime =
    end.day === start.day
      ? fromMinutes(end.minutes)
      : end.day === addDays(start.day, 1) && end.minutes === 0
        ? "24:00"
        : null;
  const startTime = fromMinutes(start.minutes);
  if (endTime === null || !isSameDaySpan(startTime, endTime)) {
    return null;
  }
  return { day: start.day, start: startTime, end: endTime };
}
