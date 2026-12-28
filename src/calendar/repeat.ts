import ICAL from "ical.js";
import type { LocalDate } from "@/tasks/local-date";
import { addDays } from "./days";
import type { WallClockTime } from "./times";

/**
 * Repeating Events (GLOSSARY.md, Repeat; issue #53). One rule format for
 * every Calendar: the RRULE text of iCalendar, as Google writes it on a
 * repeating Event and as nexo stores it on its own (without the "RRULE:"
 * prefix). The Event form offers six presets; a rule that is none of them
 * (one made in Google, every two weeks, say) is "custom" and is kept as it is.
 * nexo's own Events repeat on wall-clock days (ADR-0002), so their occurrences
 * are worked out on days, never instants. Pure: no database, no network, so
 * the browser can import it.
 */

/** The Repeat menu's choices, in its order. */
export const REPEATS = ["none", "daily", "weekly", "monthly", "annually", "weekdays"] as const;

export type Repeat = (typeof REPEATS)[number];

/** An RRULE value, such as "FREQ=WEEKLY;BYDAY=TU", without the "RRULE:" prefix. */
export type RepeatRule = string;

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

const dateOf = (day: LocalDate) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date));
};

/** Which of its weekday in the month `day` is: 1 for the first, -1 for the last of five. */
function weekOfMonth(day: LocalDate): number {
  const week = Math.ceil(dateOf(day).getUTCDate() / 7);
  return week === 5 ? -1 : week;
}

const weekdayOf = (day: LocalDate) => WEEKDAYS[dateOf(day).getUTCDay()];

/** The rule for a preset, for an Event whose first occurrence is on `day`; null for "none". */
export function ruleFor(repeat: Repeat, day: LocalDate): RepeatRule | null {
  switch (repeat) {
    case "none":
      return null;
    case "daily":
      return "FREQ=DAILY";
    case "weekly":
      return `FREQ=WEEKLY;BYDAY=${weekdayOf(day)}`;
    case "monthly":
      return `FREQ=MONTHLY;BYDAY=${weekOfMonth(day)}${weekdayOf(day)}`;
    case "annually":
      return "FREQ=YEARLY";
    case "weekdays":
      return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
  }
}

/** A rule's parts, keyed by name, with list values sorted, so two ways of writing one rule compare equal. */
function partsOf(rule: RepeatRule, day: LocalDate): Map<string, string> {
  const parts = new Map(
    rule
      .replace(/^RRULE:/i, "")
      .toUpperCase()
      .split(";")
      .filter((part) => part.includes("="))
      .map((part) => {
        const [name, value] = part.split("=");
        return [name, value.split(",").sort().join(",")] as const;
      }),
  );
  // Weeks start on Monday unless a rule says otherwise, which changes nothing for these presets.
  if (parts.get("WKST") === "MO") {
    parts.delete("WKST");
  }
  // A weekly rule with no day repeats on its first occurrence's weekday.
  if (parts.get("FREQ") === "WEEKLY" && !parts.has("BYDAY")) {
    parts.set("BYDAY", weekdayOf(day));
  }
  return parts;
}

const sameParts = (a: Map<string, string>, b: Map<string, string>) =>
  a.size === b.size && [...a].every(([name, value]) => b.get(name) === value);

/**
 * Which preset a rule is, for an Event whose first occurrence is on `day`:
 * "none" without a rule, "custom" for any rule the menu does not offer.
 */
export function repeatOf(rule: RepeatRule | null, day: LocalDate): Repeat | "custom" {
  if (rule === null) {
    return "none";
  }
  const parts = partsOf(rule, day);
  return (
    REPEATS.find((repeat) => {
      const preset = ruleFor(repeat, day);
      return preset !== null && sameParts(parts, partsOf(preset, day));
    }) ?? "custom"
  );
}

const ORDINALS = new Map([
  [1, "first"],
  [2, "second"],
  [3, "third"],
  [4, "fourth"],
  [-1, "last"],
]);

/**
 * The menu's words for a preset on `day`: "Weekly on Tuesday", "Monthly on
 * the second Tuesday", "Annually on 29 December". `locale` defaults to the
 * runtime's own; the words around the names are nexo's English.
 */
export function repeatLabel(repeat: Repeat | "custom", day: LocalDate, locale?: string): string {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(dateOf(day));
  switch (repeat) {
    case "none":
      return "Does not repeat";
    case "daily":
      return "Daily";
    case "weekly":
      return `Weekly on ${format({ weekday: "long" })}`;
    case "monthly":
      return `Monthly on the ${ORDINALS.get(weekOfMonth(day))} ${format({ weekday: "long" })}`;
    case "annually":
      return `Annually on ${format({ day: "numeric", month: "long" })}`;
    case "weekdays":
      return "Every weekday (Monday to Friday)";
    case "custom":
      return "Custom repeat";
  }
}

/** True when `value` is RRULE text ical.js can expand. */
export function isRepeatRule(value: unknown): value is RepeatRule {
  if (typeof value !== "string" || !/^(RRULE:)?FREQ=/i.test(value.trim())) {
    return false;
  }
  try {
    ICAL.Recur.fromString(value.trim().replace(/^RRULE:/i, ""));
    return true;
  } catch {
    return false;
  }
}

/** Stops a rule that never ends from running forever: about 55 years of a daily Event. */
const MAX_OCCURRENCES = 20_000;

/**
 * The days a rule repeats on from `first`, its first occurrence, that fall
 * within `from` to `to` (both included), in order. `first` itself counts
 * when it is in range, as iCalendar's DTSTART does.
 */
export function repeatDays(rule: RepeatRule, first: LocalDate, from: LocalDate, to: LocalDate): LocalDate[] {
  const recur = ICAL.Recur.fromString(rule.replace(/^RRULE:/i, ""));
  const [year, month, day] = first.split("-").map(Number);
  const iterator = recur.iterator(ICAL.Time.fromData({ year, month, day, isDate: true }));
  const days: LocalDate[] = [];
  for (let count = 0, next = iterator.next(); next && count < MAX_OCCURRENCES; next = iterator.next(), count++) {
    const found = next.toString().slice(0, 10);
    if (found > to) {
      break;
    }
    if (found >= from) {
      days.push(found);
    }
  }
  return days;
}

/** When an occurrence happens: its day and a span within it. */
export type OccurrenceTimes = { day: LocalDate; start: WallClockTime; end: WallClockTime };

/**
 * How one occurrence of a repeating nexo Event differs from the rest, keyed by
 * the day it would have fallen on: cancelled, or with its own title or times.
 */
export type Exception = {
  day: LocalDate;
  cancelled?: true;
  title?: string;
  times?: OccurrenceTimes;
};

/** A repeating Event as nexo stores it: its first occurrence, its rule and its exceptions. */
export type Series = OccurrenceTimes & { title: string; rule: RepeatRule; exceptions: Exception[] };

/** One occurrence of a series, with the day it falls on by the rule. */
export type Occurrence = OccurrenceTimes & { title: string; originalDay: LocalDate };

/**
 * The occurrences of a series on the days from `from` to `to` (both
 * included): cancelled ones left out, changed ones with their own title and
 * times, and ones moved into the range from outside it brought in.
 */
export function occurrences(series: Series, from: LocalDate, to: LocalDate): Occurrence[] {
  const changed = new Map(series.exceptions.map((exception) => [exception.day, exception]));
  const plain = (day: LocalDate): Occurrence => ({
    title: series.title,
    day,
    start: series.start,
    end: series.end,
    originalDay: day,
  });
  const apply = (occurrence: Occurrence): Occurrence | null => {
    const exception = changed.get(occurrence.originalDay);
    if (exception === undefined) {
      return occurrence;
    }
    if (exception.cancelled) {
      return null;
    }
    return { ...occurrence, ...exception.times, title: exception.title ?? occurrence.title };
  };
  const inRange = (occurrence: Occurrence) => occurrence.day >= from && occurrence.day <= to;

  const found = repeatDays(series.rule, series.day, from, to)
    .map((day) => apply(plain(day)))
    .filter((occurrence): occurrence is Occurrence => occurrence !== null && inRange(occurrence));
  // An occurrence moved here from a day outside the range.
  for (const exception of series.exceptions) {
    const outside = exception.day < from || exception.day > to;
    if (outside && !exception.cancelled && exception.times !== undefined && isOccurrence(series, exception.day)) {
      const moved = apply(plain(exception.day));
      if (moved !== null && inRange(moved)) {
        found.push(moved);
      }
    }
  }
  return found.sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
}

/** True when the series' rule falls on `day`. */
export function isOccurrence(series: Pick<Series, "rule" | "day">, day: LocalDate): boolean {
  return repeatDays(series.rule, series.day, day, day).length === 1;
}

/**
 * The rule after a series' first day moves from `from` to `to`: a preset
 * follows its day (weekly on Tuesday becomes weekly on Wednesday); any other
 * rule stays as it is.
 */
export function ruleAfterMove(rule: RepeatRule, from: LocalDate, to: LocalDate): RepeatRule {
  const repeat = repeatOf(rule, from);
  return repeat === "custom" || repeat === "none" ? rule : (ruleFor(repeat, to) ?? rule);
}

/** How many days `to` is after `from` (negative when before). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / (24 * 60 * 60_000));
}

/** The exceptions of a series whose first day moved by `days`: each keeps to its occurrence. */
export function shiftExceptions(exceptions: Exception[], days: number): Exception[] {
  return exceptions.map((exception) => ({ ...exception, day: addDays(exception.day, days) }));
}
