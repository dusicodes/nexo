import { and, asc, eq, gte, isNotNull, isNull, lte, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { events } from "@/db/schema";
import { addDays } from "@/calendar/days";
import {
  daysBetween,
  isOccurrence,
  occurrences,
  REPEATS,
  ruleAfterMove,
  isRepeatRule,
  repeatOf,
  ruleFor,
  shiftExceptions,
  type Exception,
  type Repeat,
  type RepeatRule,
} from "@/calendar/repeat";
import { isSameDaySpan, type WallClockTime } from "@/calendar/times";
import { isLocalDate, type LocalDate } from "@/tasks/local-date";

/**
 * The Events module: the only code that reads or writes Events made in nexo
 * (GLOSSARY.md, Event). The Calendar and, later, the Assistant's tools both
 * go through it. An Event's day, start and end are the owner's wall-clock
 * time (D12, ADR-0002), and it starts and ends on the same day. A repeating
 * Event (issue #53) is stored once, with its RRULE; it is listed as one
 * Event per occurrence, and a change to an occurrence is for that one or for
 * every one (Scope).
 */

/** An Event as the Calendar shows it: one that does not repeat, or one occurrence of one that does. */
export type CalendarEvent = {
  /** The Event's id, or for an occurrence of a repeating Event, `<Event id>/<day it falls on by the rule>`. */
  id: string;
  title: string;
  day: LocalDate;
  start: WallClockTime;
  /** After start; "24:00" when the Event runs until midnight. */
  end: WallClockTime;
  /** Set on an occurrence of a repeating Event (issue #53). */
  series?: SeriesInfo;
};

/** What an occurrence knows of the repeating Event it belongs to. */
export type SeriesInfo = {
  /** The repeating Event's own id. */
  id: string;
  rule: RepeatRule;
  /** The day of its first occurrence, which the Repeat menu's words are for. */
  firstDay: LocalDate;
  /** The day this occurrence falls on by the rule, before any change to it. */
  originalDay: LocalDate;
};

/** When an Event happens: its day and its start and end on that day. */
export type EventTimes = Pick<CalendarEvent, "day" | "start" | "end">;

/**
 * Which occurrences of a repeating Event a change is for: only the one it was
 * made on, or every one (issue #53). An Event that does not repeat has only one.
 */
export type Scope = "this" | "all";

/** Thrown when an Event would be saved without a title. */
export class BlankEventTitleError extends Error {
  constructor() {
    super("An Event needs a title.");
    this.name = "BlankEventTitleError";
  }
}

/** Thrown when an Event's times are not a day and a span of time within it. */
export class InvalidEventTimeError extends Error {
  constructor({ day, start, end }: EventTimes) {
    super(`Not a same-day span of wall-clock times: ${String(day)} ${String(start)}-${String(end)}.`);
    this.name = "InvalidEventTimeError";
  }
}

/** Thrown when an id names no stored Event. */
export class EventNotFoundError extends Error {
  constructor(id: string) {
    super(`No Event with id ${id}.`);
    this.name = "EventNotFoundError";
  }
}

function assertLocalDate(value: unknown): asserts value is LocalDate {
  if (!isLocalDate(value)) {
    throw new Error(`Not a local date (YYYY-MM-DD): ${String(value)}`);
  }
}

function cleanTitle(title: string): string {
  const trimmed = typeof title === "string" ? title.trim() : "";
  if (trimmed === "") {
    throw new BlankEventTitleError();
  }
  return trimmed;
}

function checkTimes(times: EventTimes): EventTimes {
  const { day, start, end } = times;
  if (!isLocalDate(day) || !isSameDaySpan(start, end)) {
    throw new InvalidEventTimeError(times);
  }
  return { day, start, end };
}

type EventRow = typeof events.$inferSelect;

/**
 * Thrown when every occurrence of an Event with a custom repeat (one made in
 * Google, every two weeks, say) would move to another day: its rule cannot
 * be worked out again for the new days. Its start and end can still change.
 */
export class CannotMoveSeriesError extends Error {
  constructor(id: string) {
    super(`The repeating Event ${id} cannot move to other days.`);
    this.name = "CannotMoveSeriesError";
  }
}

/** Thrown when a repeat is not one of the Repeat menu's presets. */
export class UnknownRepeatError extends Error {
  constructor(repeat: unknown) {
    super(`Not a repeat nexo offers: ${String(repeat)}`);
    this.name = "UnknownRepeatError";
  }
}

function checkRepeat(repeat: unknown): Repeat {
  if (!REPEATS.includes(repeat as Repeat)) {
    throw new UnknownRepeatError(repeat);
  }
  return repeat as Repeat;
}

const exceptionsOf = (row: EventRow): Exception[] => JSON.parse(row.exceptions) as Exception[];

function toCalendarEvent(row: EventRow): CalendarEvent {
  return { id: row.id, title: row.title, day: row.day, start: row.start, end: row.end };
}

/** The Event's occurrences on the days from `from` to `to`; just the Event when it does not repeat. */
function shown(row: EventRow, from: LocalDate, to: LocalDate): CalendarEvent[] {
  if (row.rule === null) {
    return row.day >= from && row.day <= to ? [toCalendarEvent(row)] : [];
  }
  const rule = row.rule;
  return occurrences({ ...row, rule, exceptions: exceptionsOf(row) }, from, to).map(
    ({ originalDay, ...occurrence }) => ({
      id: `${row.id}/${originalDay}`,
      ...occurrence,
      series: { id: row.id, rule, firstDay: row.day, originalDay },
    }),
  );
}

/** An id the Calendar gives: an Event's own, or one occurrence's (`<Event id>/<day>`). */
function parseId(id: string): { eventId: string; originalDay: LocalDate | null } {
  if (typeof id !== "string") {
    throw new EventNotFoundError(String(id));
  }
  const [eventId, originalDay, ...rest] = id.split("/");
  if (rest.length > 0 || (originalDay !== undefined && !isLocalDate(originalDay))) {
    throw new EventNotFoundError(id);
  }
  return { eventId, originalDay: originalDay ?? null };
}

async function row(eventId: string): Promise<EventRow> {
  const [found] = await getDb().select().from(events).where(eq(events.id, eventId));
  if (found === undefined) {
    throw new EventNotFoundError(eventId);
  }
  return found;
}

/**
 * The stored Event behind an id and, when the id names one occurrence of a
 * repeating Event, which one. An occurrence the rule does not fall on is not found.
 */
async function target(id: string): Promise<{ row: EventRow; originalDay: LocalDate | null }> {
  const { eventId, originalDay } = parseId(id);
  const found = await row(eventId);
  if (originalDay === null || found.rule === null) {
    return { row: found, originalDay: null };
  }
  if (!isOccurrence({ rule: found.rule, day: found.day }, originalDay)) {
    throw new EventNotFoundError(id);
  }
  return { row: found, originalDay };
}

/** Adds an Event, repeating by one of the Repeat menu's presets (none by default). */
export async function add(event: Omit<CalendarEvent, "id" | "series"> & { repeat?: Repeat }): Promise<CalendarEvent> {
  const times = checkTimes(event);
  const values = { title: cleanTitle(event.title), ...times, rule: ruleFor(checkRepeat(event.repeat ?? "none"), times.day) };
  const [created] = await getDb().insert(events).values(values).returning();
  return shown(created, created.day, created.day)[0] ?? toCalendarEvent(created);
}

/** One Event by id: one that does not repeat, or a repeating one as its first occurrence. */
export async function get(id: string): Promise<CalendarEvent> {
  return toCalendarEvent(await row(parseId(id).eventId));
}

/** Everything about the Event an id belongs to, repeating or not, as moving it to another Calendar needs. */
export type StoredEvent = EventTimes & { id: string; title: string; rule: RepeatRule | null; exceptions: Exception[] };

/** The Event an id belongs to; for an occurrence, its whole repeating Event. */
export async function stored(id: string): Promise<StoredEvent> {
  const found = await row(parseId(id).eventId);
  return { ...toCalendarEvent(found), rule: found.rule, exceptions: exceptionsOf(found) };
}

/** Adds an Event from everything stored about one elsewhere, as moving it to nexo's own Calendar does. */
export async function addStored(event: Omit<StoredEvent, "id">): Promise<CalendarEvent> {
  const times = checkTimes(event);
  if (event.rule !== null && !isRepeatRule(event.rule)) {
    throw new UnknownRepeatError(event.rule);
  }
  const [created] = await getDb()
    .insert(events)
    .values({
      title: cleanTitle(event.title),
      ...times,
      rule: event.rule,
      exceptions: JSON.stringify(event.rule === null ? [] : event.exceptions),
    })
    .returning();
  return shown(created, created.day, created.day)[0] ?? toCalendarEvent(created);
}

/**
 * The Events on the days from `from` to `to`, both included, by day and then
 * start: each repeating Event as its occurrences on those days.
 */
export async function between(from: LocalDate, to: LocalDate): Promise<CalendarEvent[]> {
  assertLocalDate(from);
  assertLocalDate(to);
  const rows = await getDb()
    .select()
    .from(events)
    .where(
      or(
        and(isNull(events.rule), gte(events.day, from), lte(events.day, to)),
        // A repeating Event may have occurrences on any day after its first.
        and(isNotNull(events.rule), lte(events.day, to)),
      ),
    );
  return rows
    .flatMap((found) => shown(found, from, to))
    .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
}

async function update(id: string, values: Partial<EventRow>): Promise<void> {
  const [updated] = await getDb()
    .update(events)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(events.id, id))
    .returning();
  if (updated === undefined) {
    throw new EventNotFoundError(id);
  }
}

/**
 * The Event an id names as the Calendar now shows it. An occurrence is looked
 * for on the day it was moved to, or `near`, where the change put it.
 */
async function reread(id: string, near: LocalDate): Promise<CalendarEvent> {
  const { eventId, originalDay } = parseId(id);
  const found = await row(eventId);
  if (found.rule === null) {
    return toCalendarEvent(found);
  }
  const day = originalDay ?? found.day;
  // Changed times may take an occurrence to another day; it is still its rule's day's occurrence.
  const exception = exceptionsOf(found).find((other) => other.day === day);
  const on = exception?.times?.day ?? near;
  const occurrence = shown(found, on, on).find((other) => other.series?.originalDay === day);
  if (occurrence === undefined) {
    throw new EventNotFoundError(id);
  }
  return occurrence;
}

/** The series' exceptions with one occurrence's changed; an exception left with no change is dropped. */
function withException(found: EventRow, day: LocalDate, change: (exception: Exception) => Exception): string {
  const others = exceptionsOf(found).filter((exception) => exception.day !== day);
  const changed = change(exceptionsOf(found).find((exception) => exception.day === day) ?? { day });
  const plainTimes =
    changed.times !== undefined &&
    changed.times.day === day &&
    changed.times.start === found.start &&
    changed.times.end === found.end;
  const kept: Exception = {
    day,
    ...(changed.cancelled ? { cancelled: true as const } : {}),
    ...(changed.title !== undefined && changed.title !== found.title ? { title: changed.title } : {}),
    ...(changed.times !== undefined && !plainTimes ? { times: changed.times } : {}),
  };
  return JSON.stringify(Object.keys(kept).length > 1 ? [...others, kept] : others);
}

/**
 * Gives an Event a new title. For an occurrence of a repeating Event,
 * `scope` says whether only it or every occurrence is renamed.
 */
export async function rename(id: string, title: string, scope: Scope = "all"): Promise<CalendarEvent> {
  const cleaned = cleanTitle(title);
  const { row: found, originalDay } = await target(id);
  if (originalDay !== null && scope === "this") {
    await update(found.id, { exceptions: withException(found, originalDay, (exception) => ({ ...exception, title: cleaned })) });
  } else {
    await update(found.id, { title: cleaned });
  }
  return reread(id, originalDay ?? found.day);
}

/**
 * Gives an Event a new day, start and end: moving it keeps its length,
 * resizing it changes one end. Either way it stays within one day. For an
 * occurrence of a repeating Event, `scope` says whether only it moves, or the
 * whole series: every occurrence takes the new start and end, and moves by
 * as many days as this one did (a weekly Event moved from Tuesday to
 * Wednesday then repeats on Wednesdays).
 */
export async function reschedule(id: string, times: EventTimes, scope: Scope = "all"): Promise<CalendarEvent> {
  const checked = checkTimes(times);
  const { row: found, originalDay } = await target(id);
  if (originalDay === null) {
    await update(found.id, checked);
    return reread(id, checked.day);
  }
  if (scope === "this") {
    await update(found.id, { exceptions: withException(found, originalDay, (exception) => ({ ...exception, times: checked })) });
    return reread(id, checked.day);
  }
  if (moved(found, originalDay, checked) && repeatOf(found.rule, found.day) === "custom") {
    // A custom rule's days cannot be worked out again for another first day.
    throw new CannotMoveSeriesError(id);
  }
  const shownDay = exceptionsOf(found).find((exception) => exception.day === originalDay)?.times?.day ?? originalDay;
  const days = daysBetween(shownDay, checked.day);
  const firstDay = addDays(found.day, days);
  await update(found.id, {
    day: firstDay,
    start: checked.start,
    end: checked.end,
    rule: ruleAfterMove(found.rule!, found.day, firstDay),
    exceptions: JSON.stringify(shiftExceptions(exceptionsOf(found), days)),
  });
  return reread(`${found.id}/${addDays(originalDay, days)}`, checked.day);
}

/** True when moving an occurrence to `times` takes it to another day than the one it is shown on. */
function moved(found: EventRow, originalDay: LocalDate, times: EventTimes): boolean {
  const shownDay = exceptionsOf(found).find((exception) => exception.day === originalDay)?.times?.day ?? originalDay;
  return shownDay !== times.day;
}

/**
 * Makes an Event repeat by one of the Repeat menu's presets, or stop
 * repeating ("none"), for the whole series. The rule is worked out from the
 * series' first day. An Event that stops repeating keeps only its first
 * occurrence; one whose rule changes loses its changed occurrences, which
 * may no longer fall on its days.
 */
export async function setRepeat(id: string, repeat: Repeat): Promise<CalendarEvent> {
  const found = await row(parseId(id).eventId);
  const rule = ruleFor(checkRepeat(repeat), found.day);
  if (rule !== found.rule) {
    await update(found.id, { rule, exceptions: "[]" });
  }
  const [first] = rule === null ? [toCalendarEvent(found)] : (await between(found.day, found.day)).filter((event) => event.series?.id === found.id);
  return first ?? (await get(found.id));
}

/**
 * Everything stored about an Event, as `delete` returns it. Handing it to
 * `restore` puts the Event back exactly as it was.
 */
export type EventSnapshot = EventRow;

/**
 * Deletes an Event and returns its snapshot, so the delete can be undone. For
 * an occurrence of a repeating Event, `scope` says whether only it is
 * deleted (the rest stay) or every occurrence; either way the snapshot is the
 * whole repeating Event as it was.
 */
async function deleteEvent(id: string, scope: Scope = "all"): Promise<EventSnapshot> {
  const { row: found, originalDay } = await target(id);
  if (originalDay !== null && scope === "this") {
    await update(found.id, {
      exceptions: withException(found, originalDay, () => ({ day: originalDay, cancelled: true })),
    });
    return found;
  }
  const [deleted] = await getDb().delete(events).where(eq(events.id, found.id)).returning();
  if (deleted === undefined) {
    throw new EventNotFoundError(id);
  }
  return deleted;
}

// `delete` is a reserved word, so it cannot name a function declaration.
export { deleteEvent as delete };

/**
 * Puts a deleted Event back from its snapshot, or a repeating Event back as it
 * was before one of its occurrences was deleted. The snapshot may have
 * travelled through the browser, so it is checked like any other input.
 */
export async function restore(snapshot: EventSnapshot): Promise<void> {
  const checked = checkSnapshot(snapshot);
  await getDb()
    .insert(events)
    .values(checked)
    .onConflictDoUpdate({ target: events.id, set: { ...checked, id: undefined } });
}

function checkSnapshot(snapshot: EventSnapshot): EventSnapshot {
  const { id, title, rule, exceptions, createdAt, updatedAt } = snapshot;
  if (typeof id !== "string" || !(createdAt instanceof Date) || !(updatedAt instanceof Date)) {
    throw new Error("Not an Event snapshot.");
  }
  if (rule !== null && rule !== undefined && !isRepeatRule(rule)) {
    throw new Error("Not an Event snapshot.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(typeof exceptions === "string" ? exceptions : "[]");
  } catch {
    throw new Error("Not an Event snapshot.");
  }
  if (!Array.isArray(parsed) || !parsed.every((exception) => isLocalDate(exception?.day))) {
    throw new Error("Not an Event snapshot.");
  }
  return {
    id,
    title: cleanTitle(title),
    ...checkTimes(snapshot),
    rule: rule ?? null,
    exceptions: JSON.stringify(parsed),
    createdAt,
    updatedAt,
  };
}
