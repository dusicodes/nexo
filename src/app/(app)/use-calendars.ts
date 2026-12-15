"use client";

import { useEffect, useRef, useState } from "react";
import { addDays } from "@/calendar/days";
import { instantAt } from "@/calendar/zones";
import type { EventTimes } from "@/events/events";
import type { CalendarColour } from "@/calendar/colours";
import { isVisible } from "@/calendar/visibility";
import { shownOnce } from "@/calendar/duplicates";
import type { OwnerCalendar, ExternalEvent, PushedItem } from "@/calendars/calendars";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import {
  addSubscription,
  changeOwnedGoogleEvent,
  deleteOwnedGoogleEvent,
  loadCalendars,
  loadPushed,
  removeCalendarAccount,
  loadExternalEvents,
  recolourCalendar,
  refreshCalendars,
  removeSubscription,
  renameCalendar,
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
  const [pushed, setPushed] = useState<PushedItem[]>([]);
  const [fetches, setFetches] = useState(0);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);

  /** Accounts disconnected here, so a refresh already on its way cannot bring them back. */
  const disconnected = useRef(new Set<string>());

  // The list itself, then the outside Calendars fetched again, now and on a timer.
  useEffect(() => {
    let current = true;
    loadCalendars().then(
      (loaded) => current && setCalendars(loaded),
      () => current && setError("Couldn't load your Calendars. Reload to try again."),
    );
    return () => {
      current = false;
    };
  }, [reloads]);

  // What was pushed to Google, again after each fetch, which may have found Google's side changed.
  useEffect(() => {
    let current = true;
    loadPushed().then(
      (loaded) => current && setPushed(loaded),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [reloads, fetches]);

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

  /** The Calendar an Event or Task was pushed to, or undefined when it is local only. */
  const pushedTo = (kind: PushedItem["kind"], itemId: string) =>
    pushed.find((item) => item.kind === kind && item.itemId === itemId)?.calendarId;

  return {
    calendars,
    pushedTo,
    /** Moves a Google Event the owner organises, once confirmed: it shows moved at once, then Google is told. */
    moveGoogleEvent: (event: ExternalEvent, times: EventTimes) => {
      setError(null);
      const zone = ownZone();
      setEvents((shown) =>
        shown.map((other) =>
          other.id === event.id && !other.allDay
            ? { ...other, start: instantAt(times.day, times.start, zone), end: instantAt(times.day, times.end, zone) }
            : other,
        ),
      );
      changeOwnedGoogleEvent(event.calendarId, googleIdOf(event), { times }, zone).catch(
        googleFailed("Couldn't move that Event in Google."),
      );
    },
    /** Deletes a Google Event the owner organises, once confirmed. */
    deleteGoogleEvent: (event: ExternalEvent) => {
      setError(null);
      setEvents((shown) => shown.filter((other) => other.id !== event.id));
      deleteOwnedGoogleEvent(event.calendarId, googleIdOf(event)).catch(
        googleFailed("Couldn't delete that Event in Google."),
      );
    },
    /** Notes that an item is local only again, before the next load says so. */
    markUnpushed: (item: Pick<PushedItem, "kind" | "itemId">) =>
      setPushed((shown) => shown.filter((other) => !(other.kind === item.kind && other.itemId === item.itemId))),
    /** Notes that an item was just pushed, before the next load says so. */
    markPushed: (item: PushedItem) =>
      setPushed((shown) => [...shown.filter((other) => !(other.kind === item.kind && other.itemId === item.itemId)), item]),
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
