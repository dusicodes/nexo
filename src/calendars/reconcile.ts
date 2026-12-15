import * as events from "@/events/events";
import * as tasks from "@/tasks/tasks";
import { nexoTimesFromGoogle } from "@/calendar/google-events";
import { wallClockAt } from "@/calendar/zones";
import type { GoogleEvent } from "./google";
import * as links from "./links";

/**
 * After a Calendar's Events are fetched, Pushed items follow Google (GLOSSARY.md,
 * Pushed): a change made in Google wins. A Pushed Event takes Google's title
 * and times, a Pushed Task only its time. What nexo cannot hold (made all-day,
 * or past midnight), or what Google deleted, leaves the nexo item as it was and
 * no longer pushed. Nothing is deleted in nexo.
 */
export async function reconcileEvents(calendarId: string, fetched: GoogleEvent[], from: Date, to: Date): Promise<void> {
  for (const link of await links.forCalendar(calendarId)) {
    if (link.kind === "task") {
      await reconcileTask(link, fetched, from, to);
      continue;
    }
    let mine: events.CalendarEvent;
    try {
      mine = await events.get(link.itemId);
    } catch (error) {
      if (error instanceof events.EventNotFoundError) {
        await links.remove("event", link.itemId);
        continue;
      }
      throw error;
    }
    const theirs = fetched.find((event) => event.id === link.googleEventId && event.status !== "cancelled");
    if (theirs === undefined) {
      // Only an Event within the days that were fetched can be called deleted.
      const first = wallClockAt(from.getTime(), link.zone).day;
      const last = wallClockAt(to.getTime(), link.zone).day;
      if (mine.day > first && mine.day < last) {
        await links.remove("event", link.itemId);
      }
      continue;
    }
    const read = nexoTimesFromGoogle(theirs, link.zone);
    if (read === null) {
      await links.remove("event", link.itemId);
      continue;
    }
    if (read.title !== null && read.title !== mine.title) {
      await events.rename(mine.id, read.title);
    }
    if (read.day !== mine.day || read.start !== mine.start || read.end !== mine.end) {
      await events.reschedule(mine.id, read);
    }
    const zone = theirs.start?.timeZone;
    if (zone !== undefined && zone !== link.zone) {
      await links.setZone("event", link.itemId, zone);
    }
  }
}

/** Only an item within the days that were fetched can be called deleted in Google. */
const withinFetched = (day: string, from: Date, to: Date, zone: string) =>
  day > wallClockAt(from.getTime(), zone).day && day < wallClockAt(to.getTime(), zone).day;

async function reconcileTask(link: links.Link, fetched: GoogleEvent[], from: Date, to: Date): Promise<void> {
  let mine: tasks.TodayTask;
  try {
    mine = await tasks.get(link.itemId);
  } catch (error) {
    if (error instanceof tasks.TaskNotFoundError) {
      await links.remove("task", link.itemId);
      return;
    }
    throw error;
  }
  const theirs = fetched.find((event) => event.id === link.googleEventId && event.status !== "cancelled");
  if (theirs === undefined) {
    if (withinFetched(mine.plannedDay, from, to, link.zone)) {
      await links.remove("task", link.itemId);
    }
    return;
  }
  const read = nexoTimesFromGoogle(theirs, link.zone);
  if (read === null) {
    await links.remove("task", link.itemId);
    return;
  }
  const same = mine.plannedDay === read.day && mine.plannedTime?.start === read.start && mine.plannedTime?.end === read.end;
  if (!same) {
    await tasks.plan(mine.id, { plannedDay: read.day, plannedTime: { start: read.start, end: read.end } });
  }
  const zone = theirs.start?.timeZone;
  if (zone !== undefined && zone !== link.zone) {
    await links.setZone("task", link.itemId, zone);
  }
}
