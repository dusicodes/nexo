import { and, asc, eq, gte, lte } from "drizzle-orm";
import { getDb } from "@/db/client";
import { events } from "@/db/schema";
import { isSameDaySpan, type WallClockTime } from "@/calendar/times";
import { isLocalDate, type LocalDate } from "@/tasks/local-date";

/**
 * The Events module: the only code that reads or writes Events made in nexo
 * (GLOSSARY.md, Event). The Calendar and, later, the Assistant's tools both
 * go through it. An Event's day, start and end are the owner's wall-clock
 * time (D12, ADR-0002), and it starts and ends on the same day.
 */

/** An Event as the Calendar shows it. */
export type CalendarEvent = {
  id: string;
  title: string;
  day: LocalDate;
  start: WallClockTime;
  /** After start; "24:00" when the Event runs until midnight. */
  end: WallClockTime;
};

/** When an Event happens: its day and its start and end on that day. */
export type EventTimes = Pick<CalendarEvent, "day" | "start" | "end">;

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

export function cleanTitle(title: string): string {
  const trimmed = typeof title === "string" ? title.trim() : "";
  if (trimmed === "") {
    throw new BlankEventTitleError();
  }
  return trimmed;
}

export function checkTimes(times: EventTimes): EventTimes {
  const { day, start, end } = times;
  if (!isLocalDate(day) || !isSameDaySpan(start, end)) {
    throw new InvalidEventTimeError(times);
  }
  return { day, start, end };
}

type EventRow = typeof events.$inferSelect;

function toCalendarEvent(row: EventRow): CalendarEvent {
  return { id: row.id, title: row.title, day: row.day, start: row.start, end: row.end };
}

/** Adds an Event. */
export async function add(event: Omit<CalendarEvent, "id">): Promise<CalendarEvent> {
  const values = { title: cleanTitle(event.title), ...checkTimes(event) };
  const [created] = await getDb().insert(events).values(values).returning();
  return toCalendarEvent(created);
}

/** One Event by id. */
export async function get(id: string): Promise<CalendarEvent> {
  const [row] = await getDb().select().from(events).where(eq(events.id, id));
  if (row === undefined) {
    throw new EventNotFoundError(id);
  }
  return toCalendarEvent(row);
}

/** The Events on the days from `from` to `to`, both included, by day and then start. */
export async function between(from: LocalDate, to: LocalDate): Promise<CalendarEvent[]> {
  assertLocalDate(from);
  assertLocalDate(to);
  const rows = await getDb()
    .select()
    .from(events)
    .where(and(gte(events.day, from), lte(events.day, to)))
    .orderBy(asc(events.day), asc(events.start));
  return rows.map(toCalendarEvent);
}

async function update(id: string, values: Partial<EventRow>): Promise<CalendarEvent> {
  const [updated] = await getDb()
    .update(events)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(events.id, id))
    .returning();
  if (updated === undefined) {
    throw new EventNotFoundError(id);
  }
  return toCalendarEvent(updated);
}

/** Gives an Event a new title. */
export async function rename(id: string, title: string): Promise<CalendarEvent> {
  return update(id, { title: cleanTitle(title) });
}

/**
 * Gives an Event a new day, start and end: moving it keeps its length,
 * resizing it changes one end. Either way it stays within one day.
 */
export async function reschedule(id: string, times: EventTimes): Promise<CalendarEvent> {
  return update(id, checkTimes(times));
}

/**
 * Everything stored about an Event, as `delete` returns it. Handing it to
 * `restore` puts the Event back exactly as it was.
 */
export type EventSnapshot = EventRow;

/** Deletes an Event and returns its snapshot, so the delete can be undone. */
async function deleteEvent(id: string): Promise<EventSnapshot> {
  const [deleted] = await getDb().delete(events).where(eq(events.id, id)).returning();
  if (deleted === undefined) {
    throw new EventNotFoundError(id);
  }
  return deleted;
}

// `delete` is a reserved word, so it cannot name a function declaration.
export { deleteEvent as delete };

/**
 * Puts a deleted Event back from its snapshot. The snapshot may have
 * travelled through the browser, so it is checked like any other input.
 */
export async function restore(snapshot: EventSnapshot): Promise<CalendarEvent> {
  const [restored] = await getDb().insert(events).values(checkSnapshot(snapshot)).returning();
  return toCalendarEvent(restored);
}

function checkSnapshot(snapshot: EventSnapshot): EventSnapshot {
  const { id, title, createdAt, updatedAt } = snapshot;
  if (typeof id !== "string" || !(createdAt instanceof Date) || !(updatedAt instanceof Date)) {
    throw new Error("Not an Event snapshot.");
  }
  return { id, title: cleanTitle(title), ...checkTimes(snapshot), createdAt, updatedAt };
}
