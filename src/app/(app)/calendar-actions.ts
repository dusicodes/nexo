"use server";

import type { RepeatChoice } from "@/calendar/repeat";
import * as events from "@/events/events";
import { requireSession } from "./require-session";

/**
 * Server Functions behind the Calendar. Each one checks the signed-in session
 * itself (require-session.ts). They only check inputs and the session; every Event rule
 * lives in the Events module.
 */

// The Events module checks the times themselves; these only check the shapes.
function checkTimes(times: events.EventTimes): events.EventTimes {
  if (typeof times !== "object" || times === null) {
    throw new Error("An Event needs a day, a start and an end.");
  }
  return { day: times.day, start: times.start, end: times.end };
}

function checkScope(scope: events.Scope): events.Scope {
  if (scope !== "this" && scope !== "all") {
    throw new Error("A change is for this Event or all of its occurrences.");
  }
  return scope;
}

function checkText(value: string, what: string): void {
  if (typeof value !== "string") {
    throw new Error(`An Event ${what} must be text.`);
  }
}

export async function loadEvents(from: string, to: string): Promise<events.CalendarEvent[]> {
  await requireSession();
  return events.between(from, to);
}

export async function addEvent(
  title: string,
  times: events.EventTimes,
  repeat: RepeatChoice = "none",
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(title, "title");
  return events.add({ title, ...checkTimes(times), repeat });
}

/** `scope` says, for an occurrence of a repeating Event, whether only it or every occurrence changes. */
export async function renameEvent(id: string, title: string, scope: events.Scope): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  checkText(title, "title");
  return events.rename(id, title, checkScope(scope));
}

export async function rescheduleEvent(
  id: string,
  times: events.EventTimes,
  scope: events.Scope,
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  return events.reschedule(id, checkTimes(times), checkScope(scope));
}

export async function deleteEvent(id: string, scope: events.Scope): Promise<events.EventSnapshot> {
  await requireSession();
  checkText(id, "id");
  return events.delete(id, checkScope(scope));
}

/** Makes an Event, all of its occurrences, repeat as the Repeat menu chose, or stop repeating. */
export async function setEventRepeat(id: string, repeat: RepeatChoice): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  return events.setRepeat(id, repeat);
}

export async function restoreEvent(snapshot: events.EventSnapshot): Promise<void> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not an Event snapshot.");
  }
  return events.restore(snapshot);
}
