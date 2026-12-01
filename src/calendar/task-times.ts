/**
 * Tasks on the Calendar (issue #42): where a day's Tasks sit, and where
 * dragging one takes it. A Task with a Planned time sits in its day's hours;
 * one without sits in the day's top strip. Free of the database so the
 * browser can import it.
 */
import type { LocalDate } from "@/tasks/local-date";
import type { PlannedTime } from "@/tasks/planned-time";
import { fromMinutes, MINUTES_PER_DAY, SNAP_MINUTES, snap, toMinutes } from "./times";

type PlannedTask = { plannedDay: LocalDate; plannedTime: PlannedTime | null };

/** A day's Tasks: those without a time for its strip, those with one for its hours. */
export function placeTasks<T extends PlannedTask>(
  tasks: T[],
  day: LocalDate,
): { strip: T[]; hours: (T & { plannedTime: PlannedTime })[] } {
  const ofDay = tasks.filter((task) => task.plannedDay === day);
  return {
    strip: ofDay.filter((task) => task.plannedTime === null),
    hours: ofDay.filter((task): task is T & { plannedTime: PlannedTime } => task.plannedTime !== null),
  };
}

/** A Task taken from the strip into the hours gets this long. */
export const PLACED_MINUTES = 60;

/**
 * Where on the Calendar a dragged Task is let go: a day's hours, `minutes`
 * into the day, or the day's strip (minutes null).
 */
export type Drop = { day: LocalDate; minutes: number | null };

/**
 * The Planned day and time a Task gets when dragged to `drop`, held `grab`
 * minutes below its start. On a strip it loses its time; in the hours it
 * keeps its length (an hour, coming from the strip), snapped to a quarter
 * hour and kept within the day. Either way its Planned day becomes that day.
 */
export function moveTask(task: PlannedTask, grab: number, drop: Drop): PlannedTask {
  if (drop.minutes === null) {
    return { plannedDay: drop.day, plannedTime: null };
  }
  const length =
    task.plannedTime === null
      ? PLACED_MINUTES
      : toMinutes(task.plannedTime.end) - toMinutes(task.plannedTime.start);
  const start = Math.min(Math.max(snap(drop.minutes - grab), 0), MINUTES_PER_DAY - length);
  return {
    plannedDay: drop.day,
    plannedTime: { start: fromMinutes(start), end: fromMinutes(start + length) },
  };
}

/** A Planned time with its end dragged to `minutes`: snapped, a quarter hour at least, within the day. */
export function resizeTask(time: PlannedTime, minutes: number): PlannedTime {
  const start = toMinutes(time.start);
  const end = Math.min(Math.max(snap(minutes), start + SNAP_MINUTES), MINUTES_PER_DAY);
  return { start: time.start, end: fromMinutes(end) };
}
