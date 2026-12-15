import { and, asc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tasks } from "@/db/schema";
import { isCarriedOver } from "./carry-over";
import { normaliseDetails, tickChecklistItem, type ChecklistItemRef } from "./details";
import { isLocalDate, type LocalDate } from "./local-date";
import { isPlannedTime, type PlannedTime, type TaskPlan } from "./planned-time";

export { NotAChecklistItemError, type ChecklistItemRef } from "./details";
export type { PlannedTime, TaskPlan } from "./planned-time";

/**
 * The Tasks module: the only code that reads or writes Tasks (GLOSSARY.md).
 * The Today page and, later, the assistant's tools both go through it, so the
 * rules for Today live here and nowhere else.
 *
 * "Today" is always passed in as the user's local calendar day (LocalDate),
 * sent by the browser, so the day changes at the user's own midnight and the
 * server never guesses a time zone.
 */

/** A Task as Today shows it. */
export type TodayTask = {
  id: string;
  title: string;
  /** Plain text under the title, exactly as typed; empty when there are none. */
  details: string;
  plannedDay: LocalDate;
  /** When on its Planned day the Task is meant to be done; null when it has no time. */
  plannedTime: PlannedTime | null;
  /** The local day the Task was completed; null while it is open. */
  completedDay: LocalDate | null;
  /** Where the Task stands: Today lists Tasks by ascending seq. */
  seq: number;
};

function toTodayTask(row: TaskSnapshot): TodayTask {
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    plannedDay: row.plannedDay,
    plannedTime:
      row.plannedStart === null || row.plannedEnd === null
        ? null
        : { start: row.plannedStart, end: row.plannedEnd },
    completedDay: row.completedDay,
    seq: row.seq,
  };
}

function assertLocalDate(value: unknown): asserts value is LocalDate {
  if (!isLocalDate(value)) {
    throw new Error(`Not a local date (YYYY-MM-DD): ${String(value)}`);
  }
}

/** Thrown when a Task would be saved without a title. */
export class BlankTaskTitleError extends Error {
  constructor() {
    super("A Task needs a title.");
    this.name = "BlankTaskTitleError";
  }
}

/** Thrown when a Planned time is not a start and a later end within one day. */
export class InvalidPlannedTimeError extends Error {
  constructor(time: unknown) {
    super(`Not a Planned time (a same-day span of HH:MM times): ${JSON.stringify(time)}.`);
    this.name = "InvalidPlannedTimeError";
  }
}

/** The Planned time as its two columns; both null when there is none. */
function plannedTimeColumns(time: PlannedTime | null): {
  plannedStart: string | null;
  plannedEnd: string | null;
} {
  if (time === null) {
    return { plannedStart: null, plannedEnd: null };
  }
  if (!isPlannedTime(time)) {
    throw new InvalidPlannedTimeError(time);
  }
  return { plannedStart: time.start, plannedEnd: time.end };
}

/** Thrown when an id names no stored Task. */
export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`No Task with id ${id}.`);
    this.name = "TaskNotFoundError";
  }
}

function cleanTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === "") {
    throw new BlankTaskTitleError();
  }
  return trimmed;
}

/** Adds an open Task planned for `localDate`, at `plannedTime` on it if given. */
export async function add(
  title: string,
  localDate: LocalDate,
  plannedTime: PlannedTime | null = null,
): Promise<TodayTask> {
  assertLocalDate(localDate);
  const [created] = await getDb()
    .insert(tasks)
    .values({
      title: cleanTitle(title),
      plannedDay: localDate,
      ...plannedTimeColumns(plannedTime),
    })
    .returning();
  return toTodayTask(created);
}

/** One Task by id. */
export async function get(id: string): Promise<TodayTask> {
  const [row] = await getDb().select().from(tasks).where(eq(tasks.id, id));
  if (row === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(row);
}

/** A Task as `today` lists it, flagged when it is a Carried-over Task. */
export type TodayListing = TodayTask & { carriedOver: boolean };

/**
 * What Today shows for `localDate`: the open Tasks planned for it or for an
 * earlier day (Carried-over Tasks), and the Tasks completed on it, oldest
 * (first added) first, so old unfinished Tasks rise to the top. A done Task
 * keeps its place; it leaves Today when the day ends but stays stored. Tasks
 * planned for a later day are not shown.
 */
export async function today(localDate: LocalDate): Promise<TodayListing[]> {
  assertLocalDate(localDate);
  const rows = await getDb()
    .select()
    .from(tasks)
    .where(
      or(
        // LocalDate text sorts as the days do, so "on or before" is lte.
        and(lte(tasks.plannedDay, localDate), isNull(tasks.completedDay)),
        eq(tasks.completedDay, localDate),
      ),
    )
    .orderBy(asc(tasks.seq));
  return rows.map((row) => ({
    ...toTodayTask(row),
    carriedOver: isCarriedOver(row, localDate),
  }));
}

/**
 * The Tasks planned for the days from `from` to `to`, both included, open and
 * done, by day and then in the order they were added: what the Calendar
 * shows. A Carried-over Task stays on its Planned day here.
 */
export async function between(from: LocalDate, to: LocalDate): Promise<TodayTask[]> {
  assertLocalDate(from);
  assertLocalDate(to);
  const rows = await getDb()
    .select()
    .from(tasks)
    .where(and(gte(tasks.plannedDay, from), lte(tasks.plannedDay, to)))
    .orderBy(asc(tasks.plannedDay), asc(tasks.seq));
  return rows.map(toTodayTask);
}


/**
 * Sets when a Task is meant to be done: its Planned day and its Planned time
 * on that day, or no time (null). The Calendar moves a Task with it, and
 * Today gives it a time or clears it.
 */
export async function plan(id: string, { plannedDay, plannedTime }: TaskPlan): Promise<TodayTask> {
  assertLocalDate(plannedDay);
  const [planned] = await getDb()
    .update(tasks)
    .set({ plannedDay, ...plannedTimeColumns(plannedTime), updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (planned === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(planned);
}

/** Gives a Task a new title. */
export async function rename(id: string, title: string): Promise<TodayTask> {
  const [renamed] = await getDb()
    .update(tasks)
    .set({ title: cleanTitle(title), updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (renamed === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(renamed);
}

/**
 * Replaces a Task's Details. They are kept exactly as typed, blank included,
 * except that a line starting with "[ ] " is saved as a "[] " Checklist item.
 */
export async function setDetails(id: string, details: string): Promise<TodayTask> {
  const [updated] = await getDb()
    .update(tasks)
    .set({ details: normaliseDetails(details), updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (updated === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(updated);
}

/** Marks a Task done on `localDate`. Its Details, Checklist items included, stay as they are. */
export async function complete(id: string, localDate: LocalDate): Promise<TodayTask> {
  assertLocalDate(localDate);
  const [completed] = await getDb()
    .update(tasks)
    .set({ completedDay: localDate, updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (completed === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(completed);
}

/** Reopens a done Task, putting it back among the open Tasks in its old place. */
export async function reopen(id: string): Promise<TodayTask> {
  const [reopened] = await getDb()
    .update(tasks)
    .set({ completedDay: null, updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (reopened === undefined) {
    throw new TaskNotFoundError(id);
  }
  return toTodayTask(reopened);
}

/**
 * Ticks or unticks one Checklist item in a Task's Details, named by its line
 * and its text, rewriting only that line's marker. It refuses a line that is
 * not that Checklist item (so a page with stale Details never ticks the wrong
 * one), and never completes or reopens the Task.
 */
export async function setChecklistItem(
  id: string,
  item: ChecklistItemRef,
  ticked: boolean,
): Promise<TodayTask> {
  // Read, then write only if the Details are still what was read, so a save
  // landing in between is never overwritten. Plain SQL, no row locks, so it
  // stays within the portable subset (architecture.md section 6).
  for (;;) {
    const [task] = await getDb().select().from(tasks).where(eq(tasks.id, id));
    if (task === undefined) {
      throw new TaskNotFoundError(id);
    }
    const [updated] = await getDb()
      .update(tasks)
      .set({ details: tickChecklistItem(task.details, item, ticked), updatedAt: new Date() })
      .where(and(eq(tasks.id, id), eq(tasks.details, task.details)))
      .returning();
    if (updated !== undefined) {
      return toTodayTask(updated);
    }
  }
}

/**
 * Everything stored about a Task, as `delete` returns it. Handing it to
 * `restore` puts the Task back exactly as it was: same id, fields and place.
 */
export type TaskSnapshot = typeof tasks.$inferSelect;

/** Deletes a Task and returns its snapshot, so the delete can be undone. */
async function deleteTask(id: string): Promise<TaskSnapshot> {
  const [deleted] = await getDb().delete(tasks).where(eq(tasks.id, id)).returning();
  if (deleted === undefined) {
    throw new TaskNotFoundError(id);
  }
  return deleted;
}

// `delete` is a reserved word, so it cannot name a function declaration.
export { deleteTask as delete };

/**
 * Puts a deleted Task back from its snapshot. The snapshot may have travelled
 * through the browser, so it is checked like any other input.
 */
export async function restore(snapshot: TaskSnapshot): Promise<TodayTask> {
  const [restored] = await getDb().insert(tasks).values(checkSnapshot(snapshot)).returning();
  return toTodayTask(restored);
}

function checkSnapshot(snapshot: TaskSnapshot): TaskSnapshot {
  const { id, seq, title, details, plannedDay, plannedStart, plannedEnd, completedDay, createdAt, updatedAt } =
    snapshot;
  if (
    typeof id !== "string" ||
    !Number.isSafeInteger(seq) ||
    typeof title !== "string" ||
    typeof details !== "string" ||
    !(createdAt instanceof Date) ||
    !(updatedAt instanceof Date)
  ) {
    throw new Error("Not a Task snapshot.");
  }
  assertLocalDate(plannedDay);
  if (completedDay !== null) {
    assertLocalDate(completedDay);
  }
  return {
    id,
    seq,
    title: cleanTitle(title),
    details,
    plannedDay,
    ...plannedTimeColumns(
      // A half-set pair is not a Planned time: "" fails the check.
      plannedStart === null && plannedEnd === null
        ? null
        : { start: plannedStart ?? "", end: plannedEnd ?? "" },
    ),
    completedDay,
    createdAt,
    updatedAt,
  };
}
