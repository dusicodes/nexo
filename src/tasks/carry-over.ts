/**
 * Carried-over Tasks (GLOSSARY.md): open Tasks whose Planned day is before
 * today. Free of the database so the Today page shares these rules with the
 * Tasks module.
 */
import type { LocalDate } from "./local-date";
import type { PlannedTime, TaskPlan } from "./planned-time";

type TaskDays = { plannedDay: LocalDate; completedDay: LocalDate | null };

/**
 * True when Today shows `task` on `today`: open and planned for today or
 * earlier, or done on today. The Tasks module's `today` query is this rule.
 */
export function isOnToday(task: TaskDays, today: LocalDate): boolean {
  return task.completedDay === null ? task.plannedDay <= today : task.completedDay === today;
}

/** True when `task` is open and was planned for a day before `today`. */
export function isCarriedOver(task: TaskDays, today: LocalDate): boolean {
  return task.completedDay === null && task.plannedDay < today;
}

/**
 * The Planned time Today shows for `task`: none when it was planned for an
 * earlier day (a Carried-over Task, or one carried over and then done
 * today), since that time was on that day. The Calendar still shows it there.
 */
export function timeOnToday(task: TaskPlan, today: LocalDate): PlannedTime | null {
  return task.plannedDay < today ? null : task.plannedTime;
}

/**
 * The Planned day and time a Task gets when it is given `time` on Today, or
 * has its time cleared (null). A time set there is a time today, so a Task
 * from an earlier day given one moves to today. Clearing it on Today clears
 * the time Today shows; a Task from an earlier day shows none, so its old
 * time stays on its own day.
 */
export function planFromToday(task: TaskPlan, today: LocalDate, time: PlannedTime | null): TaskPlan {
  if (task.plannedDay >= today) {
    return { plannedDay: task.plannedDay, plannedTime: time };
  }
  return time === null
    ? { plannedDay: task.plannedDay, plannedTime: task.plannedTime }
    : { plannedDay: today, plannedTime: time };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to`; calendar arithmetic, so no time zone or DST. */
function daysBetween(from: LocalDate, to: LocalDate): number {
  const utc = (day: LocalDate) => Date.parse(`${day}T00:00:00Z`);
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/**
 * The small hint a Carried-over Task shows of its Planned day: the weekday
 * ("from Tuesday") within the last week, otherwise a short date, with the
 * year when it is not this year. `locale` defaults to the runtime's own.
 */
export function plannedDayHint(
  plannedDay: LocalDate,
  today: LocalDate,
  locale?: string,
): string {
  // Format at UTC noon of the day, so no time zone can move it to a neighbour.
  const day = new Date(`${plannedDay}T12:00:00Z`);
  const options: Intl.DateTimeFormatOptions =
    daysBetween(plannedDay, today) < 7
      ? { weekday: "long" }
      : plannedDay.slice(0, 4) === today.slice(0, 4)
        ? { day: "numeric", month: "short" }
        : { day: "numeric", month: "short", year: "numeric" };
  return `from ${new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(day)}`;
}
