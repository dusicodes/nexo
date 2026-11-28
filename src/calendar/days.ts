/**
 * The days the Calendar shows. Local calendar days are `YYYY-MM-DD` text
 * (D11, ADR-0002), so day arithmetic runs on the calendar itself, never on
 * instants, and a clock change cannot shift a day. Free of the database so
 * the browser can import it.
 */
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";

/** The Calendar's two views (GLOSSARY.md, Calendar). */
export type CalendarView = "week" | "day";

const utc = (day: LocalDate) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date));
};

/** The day `days` days after `day` (before it when negative). */
export function addDays(day: LocalDate, days: number): LocalDate {
  const moved = utc(day);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** The Monday on or before `day`: weeks run Monday to Sunday. */
export function startOfWeek(day: LocalDate): LocalDate {
  const weekday = utc(day).getUTCDay(); // 0 is Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** The days the view shows around `anchor`: its whole week, or just the day. */
export function shownDays(view: CalendarView, anchor: LocalDate): LocalDate[] {
  if (view === "day") {
    return [anchor];
  }
  const monday = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** Where the previous (-1) or next (1) step of the view lands. */
export function step(
  view: CalendarView,
  anchor: LocalDate,
  direction: -1 | 1,
): LocalDate {
  return addDays(anchor, direction * (view === "week" ? 7 : 1));
}

/**
 * The Calendar's heading for the shown days: "23–29 November" (spacing varies by ICU) for a week,
 * "Thursday 26 November" for a day, with years only when a week spans two.
 * `locale` defaults to the runtime's own.
 */
export function rangeTitle(days: LocalDate[], locale?: string): string {
  const first = startOfLocalDate(days[0]);
  if (days.length === 1) {
    return new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(first);
  }
  const last = startOfLocalDate(days[days.length - 1]);
  const acrossYears = first.getFullYear() !== last.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    ...(acrossYears && { year: "numeric" }),
  }).formatRange(first, last);
}
