"use client";

import { useEffect, useState } from "react";
import { addDays } from "@/calendar/days";
import type { CalendarColour } from "@/calendar/colours";
import type { OwnerCalendar, SubscriptionEvent } from "@/calendars/calendars";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import {
  addSubscription,
  loadCalendars,
  loadSubscriptionEvents,
  recolourCalendar,
  refreshSubscriptions,
  removeSubscription,
  renameCalendar,
  showCalendar,
  type SubscribeFailure,
} from "./calendars-actions";

/** Why a link was not added: the server's reason, or "failed" when the call itself failed. */
export type SubscribeProblem = SubscribeFailure | "failed";

/** While the Calendar is open, Subscriptions are fetched again this often. */
const REFRESH_MS = 15 * 60_000;

/** The browser's own IANA time zone, which outside Events are shown in. */
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The owner's Calendars and the Subscriptions' Events on the days from `from`
 * to `to`, and the changes the Calendar list makes. Opening the Calendar
 * fetches Subscriptions not fetched lately, and it fetches them again on a
 * timer while it stays open. Changes show at once and are then saved; when a
 * save fails the list is reloaded from the server.
 */
export function useCalendars(from: LocalDate | null, to: LocalDate | null) {
  const [calendars, setCalendars] = useState<OwnerCalendar[] | null>(null);
  const [events, setEvents] = useState<SubscriptionEvent[]>([]);
  const [fetches, setFetches] = useState(0);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // The list itself, then the Subscriptions fetched again, now and on a timer.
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

  useEffect(() => {
    let current = true;
    const refresh = () =>
      refreshSubscriptions().then(
        (refreshed) => {
          if (current) {
            // Only what the fetch changed: a switch, name or colour still being saved stays as shown.
            setCalendars((shown) =>
              shown === null
                ? refreshed
                : shown.map((calendar) => {
                    const fetched = refreshed.find((other) => other.id === calendar.id);
                    return calendar.kind === "subscription" && fetched?.kind === "subscription"
                      ? { ...calendar, fetchedAt: fetched.fetchedAt, failing: fetched.failing }
                      : calendar;
                  }),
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
    loadSubscriptionEvents(start, end, ownZone()).then(
      (loaded) => current && setEvents(loaded),
      () => current && setError("Couldn't read your Subscriptions' Events."),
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

  return {
    calendars,
    events,
    error,
    /** Whether a Calendar's entries are shown; true until the list has loaded, so nexo's Events don't flash away. */
    isShown: (id: string) => calendars?.find((calendar) => calendar.id === id)?.shown ?? calendars === null,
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
