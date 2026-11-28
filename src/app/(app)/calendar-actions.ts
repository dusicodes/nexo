"use server";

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
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(title, "title");
  return events.add({ title, ...checkTimes(times) });
}

export async function renameEvent(id: string, title: string): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  checkText(title, "title");
  return events.rename(id, title);
}

export async function rescheduleEvent(
  id: string,
  times: events.EventTimes,
): Promise<events.CalendarEvent> {
  await requireSession();
  checkText(id, "id");
  return events.reschedule(id, checkTimes(times));
}

export async function deleteEvent(id: string): Promise<events.EventSnapshot> {
  await requireSession();
  checkText(id, "id");
  return events.delete(id);
}

export async function restoreEvent(snapshot: events.EventSnapshot): Promise<events.CalendarEvent> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not an Event snapshot.");
  }
  return events.restore(snapshot);
}
