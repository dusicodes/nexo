/**
 * One day's timed Events across every Calendar that is switched on, as the
 * Calendar Panel lists them: nexo's own (wall-clock, D12) and the
 * Subscriptions' (instants, placed at the owner's local time). Free of the
 * database so the browser can import it.
 */
import { NEXO_CALENDAR_ID } from "./colours";
import { shownOnce } from "./duplicates";
import type { OutsideEvent } from "./ics";
import { toMinutes, type WallClockTime } from "./times";
import { spansOnDays } from "./zones";
import type { LocalDate } from "@/tasks/local-date";

/** An Event on the day, from whichever Calendar it belongs to. */
export type AgendaEntry = {
  id: string;
  title: string;
  calendarId: string;
  start: WallClockTime;
  end: WallClockTime;
};

type OwnEvent = {
  id: string;
  title: string;
  day: LocalDate;
  start: WallClockTime;
  end: WallClockTime;
  /** The Google Calendar a Pushed Event belongs to; nexo's own when absent. */
  calendarId?: string;
};

/**
 * The timed Events on `day` from the Calendars `isShown` lets through, by
 * start. Subscription Events are placed in `zone`; one running past midnight
 * counts with its part on `day`. All-day Events have no time, so they are left out.
 */
export function dayAgenda(
  day: LocalDate,
  own: OwnEvent[],
  outside: (OutsideEvent & { calendarId: string })[],
  isShown: (calendarId: string) => boolean,
  zone: string,
): AgendaEntry[] {
  const ownEntries = own
    .filter((event) => event.day === day)
    .map(({ id, title, start, end, calendarId }) => ({ id, title, start, end, calendarId: calendarId ?? NEXO_CALENDAR_ID }))
    .filter((entry) => isShown(entry.calendarId));
  const outsideEntries = shownOnce(outside, isShown).flatMap((event) =>
    event.allDay
      ? []
      : spansOnDays(event.start, event.end, [day], zone).map(({ start, end }) => ({
          id: event.id,
          title: event.title,
          calendarId: event.calendarId,
          start,
          end,
        })),
  );
  return [...ownEntries, ...outsideEntries].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
}
