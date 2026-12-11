/**
 * The same Event arriving from two Calendars (a calendar link that is also
 * added to a Google account, say) shows once. Only the view: every copy stays
 * cached. Free of the database so the browser can import it.
 */
import type { OutsideEvent } from "./ics";

/** What an Event with no title is called, as the readers of outside calendars name it. */
const UNTITLED = "Busy";

const timeOf = (event: OutsideEvent) =>
  event.allDay ? `days ${event.day} ${event.lastDay}` : `at ${event.start} ${event.end}`;

/**
 * The Events of the Calendars `isShown` lets through, without repeats: of
 * those with the same title and time the first is kept, and a "Busy" block is
 * left out when a named Event has exactly its time.
 */
export function shownOnce<E extends OutsideEvent & { calendarId: string }>(
  events: E[],
  isShown: (calendarId: string) => boolean,
): E[] {
  const shown = events.filter((event) => isShown(event.calendarId));
  const named = new Set(shown.filter((event) => event.title !== UNTITLED).map(timeOf));
  const seen = new Set<string>();
  return shown.filter((event) => {
    const time = timeOf(event);
    const same = JSON.stringify([time, event.title]);
    if (seen.has(same) || (event.title === UNTITLED && named.has(time))) {
      return false;
    }
    seen.add(same);
    return true;
  });
}
