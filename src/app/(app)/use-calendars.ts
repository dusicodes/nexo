"use client";

import { useEffect, useRef, useState } from "react";
import { addDays } from "@/calendar/days";
import { instantAt } from "@/calendar/zones";
import type { EventTimes, Scope } from "@/events/events";
import type { RepeatChoice } from "@/calendar/repeat";
import type { CalendarColour } from "@/calendar/colours";
import { isVisible } from "@/calendar/visibility";
import { shownOnce } from "@/calendar/duplicates";
import type { OwnerCalendar, ExternalEvent, EventSource, MovedEvent } from "@/calendars/calendars";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import { defaultTarget, type DefaultFallback } from "@/calendar/targets";
import { NEXO_CALENDAR_ID } from "@/calendar/colours";
import {
  addEventToGoogle,
  addSubscription,
  changeOwnedGoogleEvent,
  chooseDefaultCalendar,
  moveEventToCalendar,
  loadDefaultCalendar,
  deleteOwnedGoogleEvent,
  loadCalendars,
  removeCalendarAccount,
  loadExternalEvents,
  recolourCalendar,
  refreshCalendars,
  removeSubscription,
  renameCalendar,
  setGoogleEventRepeat,
  showCalendar,
  showCalendarAccount,
  type SubscribeFailure,
} from "./calendars-actions";

/** Why a link was not added: the server's reason, or "failed" when the call itself failed. */
export type SubscribeProblem = SubscribeFailure | "failed";

/** While the Calendar is open, Subscriptions and Calendar accounts are fetched again this often. */
const REFRESH_MS = 15 * 60_000;

/** The browser's own IANA time zone, which outside Events are shown in. */
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The list after a refresh. Google decides which Calendars an account has and
 * what they are called; a switch, name or colour still being saved stays as shown.
 */
function merge(shown: OwnerCalendar[], refreshed: OwnerCalendar[], disconnected: Set<string>): OwnerCalendar[] {
  const before = new Map(shown.map((calendar) => [calendar.id, calendar]));
  const accounts = refreshed.flatMap((calendar) => {
    if (calendar.kind !== "account" || disconnected.has(calendar.accountId)) {
      return [];
    }
    const old = before.get(calendar.id);
    return [
      old?.kind === "account"
        ? { ...calendar, shown: old.shown, accountShown: old.accountShown, colour: old.colour }
        : calendar,
    ];
  });
  const others = shown
    .filter((calendar) => calendar.kind !== "account")
    .map((calendar) => {
      const fetched = refreshed.find((other) => other.id === calendar.id);
      return calendar.kind === "subscription" && fetched?.kind === "subscription"
        ? { ...calendar, fetchedAt: fetched.fetchedAt, failing: fetched.failing }
        : calendar;
    });
  return [
    ...others.filter((calendar) => calendar.kind === "nexo"),
    ...accounts,
    ...others.filter((calendar) => calendar.kind === "subscription"),
  ];
}

/**
 * The owner's Calendars and the outside Events on the days from `from` to
 * `to`, and the changes the Calendar list makes. Opening the Calendar fetches
 * Subscriptions and Calendar accounts not fetched lately, and it fetches them again on a
 * timer while it stays open. Changes show at once and are then saved; when a
 * save fails the list is reloaded from the server.
 */
export function useCalendars(from: LocalDate | null, to: LocalDate | null) {
  const [calendars, setCalendars] = useState<OwnerCalendar[] | null>(null);
  const [events, setEvents] = useState<ExternalEvent[]>([]);
  const [fetches, setFetches] = useState(0);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The Calendar the owner chose for new Events (GLOSSARY.md, Default calendar).
  const [chosenDefault, setChosenDefault] = useState<string>(NEXO_CALENDAR_ID);

  /** Accounts disconnected here, so a refresh already on its way cannot bring them back. */
  const disconnected = useRef(new Set<string>());

  // The list itself, then the outside Calendars fetched again, now and on a timer.
  useEffect(() => {
    let current = true;
    loadCalendars().then(
      (loaded) => current && setCalendars(loaded),
      () => current && setError("Couldn't load your Calendars. Reload to try again."),
    );
    loadDefaultCalendar().then(
      (loaded) => current && setChosenDefault(loaded),
      // nexo's own until the choice can be read.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [reloads]);

  useEffect(() => {
    let current = true;
    const refresh = () =>
      refreshCalendars().then(
        (refreshed) => {
          if (current) {
            // Only what the fetch changed: a switch, name or colour still being saved stays as shown.
            setCalendars((shown) =>
              shown === null ? refreshed : merge(shown, refreshed, disconnected.current),
            );
            setFetches((count) => count + 1);
          }
        },
        // The cached copies stay up; the next try may work.
        () => undefined,
      );
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (from === null || to === null) {
      return;
    }
    let current = true;
    const start = startOfLocalDate(from).toISOString();
    const end = startOfLocalDate(addDays(to, 1)).toISOString();
    loadExternalEvents(start, end, ownZone()).then(
      (loaded) => current && setEvents(loaded),
      () => current && setError("Couldn't read your outside Calendars' Events."),
    );
    return () => {
      current = false;
    };
  }, [from, to, fetches]);

  const change = (id: string, changed: Partial<OwnerCalendar>) =>
    setCalendars((shown) =>
      shown && shown.map((calendar) => (calendar.id === id ? ({ ...calendar, ...changed } as OwnerCalendar) : calendar)),
    );

  const failed = (message: string) => () => {
    setError(message);
    setReloads((count) => count + 1);
  };

  /** Whether a Calendar's entries are shown; true until the list has loaded, so nexo's Events don't flash away. */
  const isShown = (id: string) => {
    const calendar = calendars?.find((other) => other.id === id);
    return calendar === undefined ? calendars === null : isVisible(calendar);
  };

  /** Google's id for an outside Event, which nexo's id for it carries after the Calendar's. */
  const googleIdOf = (event: ExternalEvent) => event.id.slice(event.calendarId.length + 1);

  const googleFailed = (message: string) => () => {
    setError(message);
    // What Google holds is not known now: read the Events again.
    setFetches((count) => count + 1);
  };

  /** Reads the outside Events again from nexo's copy, which a write to Google has just brought up to date. */
  const reread = () => setFetches((count) => count + 1);

  /** The Events a change with `scope` reaches: the one, or every shown occurrence of its repeating Event. */
  const reached = (event: ExternalEvent, scope: Scope) => {
    const series = !event.allDay && scope === "all" ? event.series?.id : undefined;
    return (other: ExternalEvent) =>
      other.id === event.id ||
      (series !== undefined && other.calendarId === event.calendarId && !other.allDay && other.series?.id === series);
  };

  /** Saves a change to Google; one for every occurrence moved the others too, so the Events are read again. */
  const settle = (scope: Scope, save: Promise<unknown>, message: string) =>
    save.then(() => scope === "all" && reread(), googleFailed(message));

  // Where new Events go: the Default calendar while it can take them, otherwise nexo's own.
  const target: { id: string; fallback: DefaultFallback | null } =
    calendars === null ? { id: NEXO_CALENDAR_ID, fallback: null } : defaultTarget(calendars, chosenDefault);

  return {
    calendars,
    /** The Calendar the owner chose for new Events, which may since have stopped taking them. */
    chosenDefault,
    /** Where a new Event goes unless the owner picks another for it, and why that is not their Default calendar. */
    defaultTarget: target,
    /** Makes a Calendar the Default calendar. */
    chooseDefault: (id: string) => {
      const before = chosenDefault;
      setError(null);
      setChosenDefault(id);
      chooseDefaultCalendar(id).catch(() => {
        setChosenDefault(before);
        failed("Couldn't change where new Events go.")();
      });
    },
    /** Makes a new Event in a Google calendar: it shows at once, then Google is told. */
    addGoogleEvent: (calendarId: string, title: string, times: EventTimes, repeat: RepeatChoice = "none") => {
      if (title.trim() === "") {
        return;
      }
      setError(null);
      const zone = ownZone();
      const placeholder: ExternalEvent = {
        id: `${calendarId}:saving-${crypto.randomUUID()}`,
        calendarId,
        title: title.trim(),
        location: null,
        allDay: false,
        start: instantAt(times.day, times.start, zone),
        end: instantAt(times.day, times.end, zone),
      };
      setEvents((shown) => [...shown, placeholder]);
      addEventToGoogle(calendarId, title, times, zone, repeat).then(
        (made) => {
          // A fetch may already have brought it; keep one copy.
          setEvents((shown) =>
            shown.flatMap((event) => (event.id === placeholder.id ? [made] : event.id === made.id ? [] : [event])),
          );
          // A repeating Event's other occurrences are in the cache by now.
          if (repeat !== "none") {
            reread();
          }
        },
        () => {
          setEvents((shown) => shown.filter((event) => event.id !== placeholder.id));
          setError(`Couldn't add “${title.trim()}” to Google. Nothing was saved.`);
        },
      );
    },
    /** Moves a Google Event the owner organises, once confirmed: it shows moved at once, then Google is told. */
    moveGoogleEvent: (event: ExternalEvent, times: EventTimes, scope: Scope = "this") => {
      setError(null);
      const zone = ownZone();
      setEvents((shown) =>
        shown.map((other) =>
          other.id === event.id && !other.allDay
            ? { ...other, start: instantAt(times.day, times.start, zone), end: instantAt(times.day, times.end, zone) }
            : other,
        ),
      );
      settle(
        scope,
        changeOwnedGoogleEvent(event.calendarId, googleIdOf(event), { times }, zone, scope),
        "Couldn't move that Event in Google.",
      );
    },
    /** Renames a Google Event the owner organises: it shows renamed at once, then Google is told. */
    renameGoogleEvent: (event: ExternalEvent, title: string, scope: Scope = "this") => {
      if (title.trim() === "" || title.trim() === event.title) {
        return;
      }
      setError(null);
      const isReached = reached(event, scope);
      setEvents((shown) => shown.map((other) => (isReached(other) ? { ...other, title: title.trim() } : other)));
      settle(
        scope,
        changeOwnedGoogleEvent(event.calendarId, googleIdOf(event), { title }, ownZone(), scope),
        "Couldn't rename that Event in Google.",
      );
    },
    /**
     * Makes a Google Event, all of its occurrences, repeat by a preset or stop
     * repeating; `confirmed` says the owner confirmed stopping it. The
     * occurrences show once Google has worked them out.
     */
    setGoogleRepeat: (event: ExternalEvent, repeat: RepeatChoice, confirmed: boolean) => {
      setError(null);
      setGoogleEventRepeat(event.calendarId, googleIdOf(event), repeat, ownZone(), confirmed).then(
        reread,
        googleFailed("Couldn't change how that Event repeats in Google."),
      );
    },
    /**
     * Moves an Event to another Calendar, once confirmed. A Google Event leaves
     * at once; one that arrives in Google shows when it is made. Resolves to
     * the Event in its new place, or null when the move failed.
     */
    moveToCalendar: async (from: ExternalEvent | { id: string }, to: string): Promise<MovedEvent | null> => {
      setError(null);
      const source: EventSource =
        "calendarId" in from
          ? { kind: "google", calendarId: from.calendarId, googleEventId: googleIdOf(from) }
          : { kind: "nexo", eventId: from.id };
      if (source.kind === "google") {
        // A repeating Event moves whole.
        const isReached = reached(from as ExternalEvent, "all");
        setEvents((shown) => shown.filter((other) => !isReached(other)));
      }
      try {
        const moved = await moveEventToCalendar(source, to, ownZone(), true);
        if (moved.kind === "google") {
          setEvents((shown) => [...shown.filter((other) => other.id !== moved.event.id), moved.event]);
          // A repeating Event's other occurrences are in nexo's copy by now.
          if (!moved.event.allDay && moved.event.series !== undefined) {
            reread();
          }
        }
        return moved;
      } catch {
        googleFailed("Couldn't move that Event. Check both calendars.")();
        return null;
      }
    },
    /** Deletes a Google Event the owner organises, once confirmed. */
    deleteGoogleEvent: (event: ExternalEvent, scope: Scope = "this") => {
      setError(null);
      const isReached = reached(event, scope);
      setEvents((shown) => shown.filter((other) => !isReached(other)));
      deleteOwnedGoogleEvent(event.calendarId, googleIdOf(event), true, scope).catch(
        googleFailed("Couldn't delete that Event in Google."),
      );
    },
    /** Reads the outside Events again from nexo's copy. */
    reread,
    /** The outside Events of the Calendars shown, one copy of each. */
    events: shownOnce(events, isShown),
    error,
    isShown,
    /** Switches every Calendar of a Google account on or off at once. */
    setAccountShown: (accountId: string, shown: boolean) => {
      setError(null);
      setCalendars(
        (all) =>
          all &&
          all.map((calendar) =>
            calendar.kind === "account" && calendar.accountId === accountId
              ? { ...calendar, accountShown: shown }
              : calendar,
          ),
      );
      showCalendarAccount(accountId, shown).catch(failed("Couldn't switch that account."));
    },
    setShown: (id: string, shown: boolean) => {
      setError(null);
      change(id, { shown });
      showCalendar(id, shown).catch(failed("Couldn't switch that Calendar."));
    },
    rename: (id: string, name: string) => {
      if (name.trim() === "") {
        return;
      }
      setError(null);
      change(id, { name: name.trim() });
      renameCalendar(id, name).catch(failed("Couldn't rename that Calendar."));
    },
    recolour: (id: string, colour: CalendarColour) => {
      setError(null);
      change(id, { colour });
      recolourCalendar(id, colour).catch(failed("Couldn't recolour that Calendar."));
    },
    remove: (id: string) => {
      setError(null);
      setCalendars((shown) => shown && shown.filter((calendar) => calendar.id !== id));
      setEvents((shown) => shown.filter((event) => event.calendarId !== id));
      removeSubscription(id).catch(failed("Couldn't remove that Subscription."));
    },
    /** Disconnects a Google account, taking its Calendars and their Events away. */
    disconnect: (accountId: string) => {
      setError(null);
      disconnected.current.add(accountId);
      const gone = new Set(
        calendars?.flatMap((calendar) =>
          calendar.kind === "account" && calendar.accountId === accountId ? [calendar.id] : [],
        ),
      );
      setCalendars((shown) => shown && shown.filter((calendar) => !gone.has(calendar.id)));
      setEvents((shown) => shown.filter((event) => !gone.has(event.calendarId)));
      removeCalendarAccount(accountId).catch(() => {
        disconnected.current.delete(accountId);
        failed("Couldn't disconnect that account.")();
      });
    },
    /** Adds a Subscription; resolves to why it could not be added, or null once it is. */
    subscribe: async (input: {
      url: string;
      name: string;
      colour: CalendarColour;
    }): Promise<SubscribeProblem | null> => {
      setError(null);
      try {
        const result = await addSubscription(input);
        if (!result.ok) {
          return result.reason;
        }
        setCalendars((shown) => shown && [...shown, result.calendar]);
        setFetches((count) => count + 1);
        return null;
      } catch {
        return "failed";
      }
    },
  };
}
