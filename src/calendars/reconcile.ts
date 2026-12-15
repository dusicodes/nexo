import * as events from "@/events/events";
import { nexoTimesFromGoogle } from "@/calendar/google-events";
import { wallClockAt } from "@/calendar/zones";
import type { GoogleEvent } from "./google";
import * as links from "./links";

/**
 * After a Calendar's Events are fetched, Pushed Events follow Google (GLOSSARY.md,
 * Pushed): a change made in Google wins, so nexo's copy takes its title and
 * times. What nexo cannot hold (made all-day, or past midnight), or what Google
 * deleted, leaves the nexo Event as it was and no longer pushed. Nothing is
 * deleted in nexo.
 */
export async function reconcileEvents(calendarId: string, fetched: GoogleEvent[], from: Date, to: Date): Promise<void> {
  for (const link of await links.forCalendar(calendarId)) {
    if (link.kind !== "event") {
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
