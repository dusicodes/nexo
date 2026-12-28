import ICAL from "ical.js";
import type { LocalDate } from "@/tasks/local-date";
import { addDays } from "./days";
import type { WallClockTime } from "./times";
import { instantAt, wallClockAt } from "./zones";

/**
 * Repeating Events (GLOSSARY.md, Repeating Event; issue #53). One rule format
 * for every Calendar: the RRULE text of iCalendar, as Google writes it on a
 * repeating Event and as nexo stores it on its own (without the "RRULE:"
 * prefix). The Repeat menu offers six presets and a custom repeat (every n
 * days, weeks, months or years, on chosen weekdays, ending on a day or after
 * n times: CustomRepeat). A rule nexo cannot read back into either (one made
 * in Google with BYSETPOS, say) is still shown and expanded, and kept as it is.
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

/** A weekday as RRULE writes it. */
export type Weekday = (typeof WEEKDAYS)[number];

/** The weekdays in the order the custom repeat shows them, Monday first. */
export const WEEK: readonly Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

const dateOf = (day: LocalDate) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date));
};

/** Which of its weekday in the month `day` is: 1 for the first, -1 for the last of five. */
function weekOfMonth(day: LocalDate): number {
  const week = Math.ceil(dateOf(day).getUTCDate() / 7);
  return week === 5 ? -1 : week;
}

/** The weekday `day` falls on. */
export const weekdayOf = (day: LocalDate): Weekday => WEEKDAYS[dateOf(day).getUTCDay()];

/** A custom repeat, as the Repeat menu's Custom form sets it. */
export type CustomRepeat = {
  kind: "custom";
  /** Repeat every this many units: 1 to 99. */
  every: number;
  unit: "day" | "week" | "month" | "year";
  /** For a weekly repeat, the days of the week it falls on; at least one. */
  weekdays: Weekday[];
  /** For a monthly repeat: on the first day's date ("day 29"), or its nth weekday ("the last Tuesday"). */
  monthly: "date" | "weekday";
  ends: { kind: "never" } | { kind: "on"; day: LocalDate } | { kind: "after"; times: number };
};

/** What the Repeat menu chooses: a preset, or a custom repeat. */
export type RepeatChoice = Repeat | CustomRepeat;

const FREQUENCIES = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" } as const;

const isWhole = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** True when `value` is a preset or a well-formed custom repeat for an Event first on `day`. */
export function isRepeatChoice(value: unknown, day: LocalDate): value is RepeatChoice {
  if (REPEATS.includes(value as Repeat)) {
    return true;
  }
  const custom = value as CustomRepeat;
  if (typeof custom !== "object" || custom === null || custom.kind !== "custom") {
    return false;
  }
  const ends = custom.ends as CustomRepeat["ends"] | undefined;
  return (
    isWhole(custom.every, 1, 99) &&
    Object.hasOwn(FREQUENCIES, custom.unit) &&
    Array.isArray(custom.weekdays) &&
    custom.weekdays.every((weekday) => WEEK.includes(weekday)) &&
    (custom.unit !== "week" || custom.weekdays.length > 0) &&
    (custom.monthly === "date" || custom.monthly === "weekday") &&
    typeof ends === "object" &&
    ends !== null &&
    (ends.kind === "never" ||
      (ends.kind === "on" && typeof ends.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ends.day) && ends.day >= day) ||
      (ends.kind === "after" && isWhole(ends.times, 1, 999)))
  );
}

/** The rule for a custom repeat of an Event first on `day`. */
export function customRule(custom: CustomRepeat, day: LocalDate): RepeatRule {
  const parts = [`FREQ=${FREQUENCIES[custom.unit]}`];
  if (custom.every > 1) {
    parts.push(`INTERVAL=${custom.every}`);
  }
  if (custom.unit === "week") {
    parts.push(`BYDAY=${WEEK.filter((weekday) => custom.weekdays.includes(weekday)).join(",")}`);
  } else if (custom.unit === "month") {
    parts.push(
      custom.monthly === "date"
        ? `BYMONTHDAY=${dateOf(day).getUTCDate()}`
        : `BYDAY=${weekOfMonth(day)}${weekdayOf(day)}`,
    );
  }
  if (custom.ends.kind === "on") {
    parts.push(`UNTIL=${custom.ends.day.replaceAll("-", "")}`);
  } else if (custom.ends.kind === "after") {
    parts.push(`COUNT=${custom.ends.times}`);
  }
  return parts.join(";");
}

/** The rule a choice of the Repeat menu makes for an Event first on `day`; null for "none". */
export function ruleOfChoice(choice: RepeatChoice, day: LocalDate): RepeatRule | null {
  return typeof choice === "string" ? ruleFor(choice, day) : customRule(choice, day);
}

/** A rule's UNTIL as a day: the date it gives, as nexo writes it, or the date of Google's instant. */
const untilDay = (until: string): LocalDate => `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;

/**
 * A rule read back as a custom repeat for an Event first on `day`, so the
 * Custom form can show it and a moved series can keep it; null for a rule
 * with parts nexo does not offer.
 */
export function customOf(rule: RepeatRule, day: LocalDate): CustomRepeat | null {
  const parts = new Map(
    rule
      .replace(/^RRULE:/i, "")
      .toUpperCase()
      .split(";")
      .filter((part) => part.includes("="))
      .map((part) => part.split("=") as [string, string]),
  );
  const known = ["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "UNTIL", "COUNT", "WKST"];
  if ([...parts.keys()].some((name) => !known.includes(name)) || (parts.has("WKST") && parts.get("WKST") !== "MO")) {
    return null;
  }
  const unit = (Object.keys(FREQUENCIES) as CustomRepeat["unit"][]).find(
    (name) => FREQUENCIES[name] === parts.get("FREQ"),
  );
  const every = Number(parts.get("INTERVAL") ?? 1);
  const count = Number(parts.get("COUNT"));
  if (
    unit === undefined ||
    !isWhole(every, 1, 99) ||
    (parts.has("UNTIL") && parts.has("COUNT")) ||
    (parts.has("COUNT") && !isWhole(count, 1, 999))
  ) {
    return null;
  }
  const byDay = parts.get("BYDAY");
  const byMonthDay = parts.get("BYMONTHDAY");
  let weekdays: Weekday[] = [weekdayOf(day)];
  let monthly: CustomRepeat["monthly"] = "date";
  if (unit === "week") {
    if (byMonthDay !== undefined) {
      return null;
    }
    if (byDay !== undefined) {
      const listed = byDay.split(",");
      if (!listed.every((weekday) => WEEK.includes(weekday as Weekday))) {
        return null;
      }
      weekdays = WEEK.filter((weekday) => listed.includes(weekday));
    }
  } else if (unit === "month") {
    if (byDay !== undefined && byMonthDay === undefined && byDay === `${weekOfMonth(day)}${weekdayOf(day)}`) {
      monthly = "weekday";
    } else if (byDay !== undefined || (byMonthDay !== undefined && Number(byMonthDay) !== dateOf(day).getUTCDate())) {
      return null;
    }
  } else if (byDay !== undefined || byMonthDay !== undefined) {
    return null;
  }
  const until = parts.get("UNTIL");
  const ends: CustomRepeat["ends"] =
    until !== undefined
      ? { kind: "on", day: untilDay(until) }
      : parts.has("COUNT")
        ? { kind: "after", times: count }
        : { kind: "never" };
  return { kind: "custom", every, unit, weekdays, monthly, ends };
}

/**
 * Words for a rule of an Event first on `day`: a preset's label, a custom
 * repeat described ("Every 2 weeks on Monday and Thursday, 10 times"), or
 * "Custom repeat" for a rule nexo cannot read.
 */
export function describeRule(rule: RepeatRule | null, day: LocalDate, locale?: string): string {
  const preset = repeatOf(rule, day);
  if (preset !== "custom" || rule === null) {
    return repeatLabel(preset, day, locale);
  }
  const custom = customOf(rule, day);
  if (custom === null) {
    return repeatLabel("custom", day, locale);
  }
  const format = (when: LocalDate, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(dateOf(when));
  const base =
    custom.every === 1
      ? { day: "Daily", week: "Weekly", month: "Monthly", year: "Annually" }[custom.unit]
      : `Every ${custom.every} ${custom.unit}s`;
  const names = custom.weekdays.map((weekday) => {
    const offset = (WEEKDAYS.indexOf(weekday) - dateOf(day).getUTCDay() + 7) % 7;
    return format(addDays(day, offset), { weekday: "long" });
  });
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  const on =
    custom.unit === "week"
      ? ` on ${list}`
      : custom.unit === "month"
        ? custom.monthly === "date"
          ? ` on day ${dateOf(day).getUTCDate()}`
          : ` on the ${ORDINALS.get(weekOfMonth(day))} ${format(day, { weekday: "long" })}`
        : custom.unit === "year"
          ? ` on ${format(day, { day: "numeric", month: "long" })}`
          : "";
  const ends =
    custom.ends.kind === "after"
      ? custom.ends.times === 1
        ? ", once"
        : `, ${custom.ends.times} times`
      : custom.ends.kind === "on"
        ? `, until ${format(custom.ends.day, { day: "numeric", month: "long", year: "numeric" })}`
        : "";
  return `${base}${on}${ends}`;
}

/**
 * A rule as Google takes it for an Event in `zone`: an UNTIL day becomes the
 * last instant of that day there, since Google compares UNTIL with timed
 * occurrences as UTC instants.
 */
export function toGoogleRule(rule: RepeatRule, zone: string): RepeatRule {
  return rule.replace(/UNTIL=(\d{8})(?=;|$)/i, (_, until: string) => {
    const last = new Date(Date.parse(instantAt(addDays(untilDay(until), 1), "00:00", zone)) - 1000);
    return `UNTIL=${last.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  });
}

/** A rule from Google as nexo stores it: an UNTIL instant becomes the day it falls on in `zone`. */
export function fromGoogleRule(rule: RepeatRule, zone: string): RepeatRule {
  return rule.replace(/UNTIL=(\d{8})T(\d{6})(Z?)(?=;|$)/i, (_, date: string, time: string, utc: string) => {
    if (utc === "") {
      return `UNTIL=${date}`;
    }
    const instant = Date.UTC(
      Number(date.slice(0, 4)),
      Number(date.slice(4, 6)) - 1,
      Number(date.slice(6, 8)),
      Number(time.slice(0, 2)),
      Number(time.slice(2, 4)),
      Number(time.slice(4, 6)),
    );
    return `UNTIL=${wallClockAt(instant, zone).day.replaceAll("-", "")}`;
  });
}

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
  // nexo repeats on days, so an UNTIL with a time (as Google writes it) counts by its day.
  const daily = rule.replace(/^RRULE:/i, "").replace(/UNTIL=(\d{8})T\d{6}Z?/i, "UNTIL=$1");
  const recur = ICAL.Recur.fromString(daily);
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
 * follows its day (weekly on Tuesday becomes weekly on Wednesday), and so does
 * a custom repeat, its weekdays moving by as many days. Null for a rule nexo
 * cannot read, whose days cannot be worked out again; unchanged when the day stays.
 */
export function ruleAfterMove(rule: RepeatRule, from: LocalDate, to: LocalDate): RepeatRule | null {
  if (from === to) {
    return rule;
  }
  const repeat = repeatOf(rule, from);
  if (repeat !== "custom" && repeat !== "none") {
    return ruleFor(repeat, to);
  }
  const custom = customOf(rule, from);
  if (custom === null) {
    return null;
  }
  const shift = ((daysBetween(from, to) % 7) + 7) % 7;
  const weekdays = custom.weekdays.map((weekday) => WEEKDAYS[(WEEKDAYS.indexOf(weekday) + shift) % 7]);
  return customRule({ ...custom, weekdays }, to);
}

/** How many days `to` is after `from` (negative when before). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / (24 * 60 * 60_000));
}

/** The exceptions of a series whose first day moved by `days`: each keeps to its occurrence. */
export function shiftExceptions(exceptions: Exception[], days: number): Exception[] {
  return exceptions.map((exception) => ({ ...exception, day: addDays(exception.day, days) }));
}
