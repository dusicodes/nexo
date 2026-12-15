"use client";

import { useEffect, useRef, useState } from "react";
import type { CalendarEvent, EventSnapshot, EventTimes } from "@/events/events";
import type { LocalDate } from "@/tasks/local-date";
import {
  addEvent,
  addEventAndPush,
  deleteEvent,
  loadEvents,
  renameEvent,
  rescheduleEvent,
  restoreEvent,
} from "./calendar-actions";
import { pushEventToGoogle, type PushResult } from "./calendars-actions";
import { ownZone } from "./use-calendars";

/** How long the "Event deleted · Undo" toast stays up. */
const UNDO_MS = 5_000;

/** Ids of Events still being saved start with this; they cannot be changed yet. */
const SAVING = "saving-";

export const isSaving = (event: CalendarEvent) => event.id.startsWith(SAVING);

/** A delete that can still be undone; the snapshot arrives once the server has deleted it. */
export type Undoable = { snapshot: Promise<EventSnapshot> };

/**
 * The Events on the days from `from` to `to`, and the changes the Calendar
 * makes to them. Each change shows at once and is then saved; changes to one
 * Event are saved in order, and a load never undoes a change still being
 * saved. When a save fails, the page cannot know what the
 * server holds, so it reloads the Events rather than rolling back by guesswork.
 */
export function useEvents(
  from: LocalDate | null,
  to: LocalDate | null,
  /** Called when an Event has been written to a Google Calendar (nexo's id for it). */
  onPushed: (eventId: string, calendarId: string) => void = () => undefined,
) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  const queues = useRef(new Map<string, Promise<unknown>>());
  // How many saves are in flight per Event id, placeholders included. A load
  // that lands meanwhile keeps the page's version of those Events, since the
  // server's is about to change.
  const saving = useRef(new Map<string, number>());

  const track = <T>(id: string, save: Promise<T>): Promise<T> => {
    saving.current.set(id, (saving.current.get(id) ?? 0) + 1);
    const settle = () => {
      const left = (saving.current.get(id) ?? 1) - 1;
      if (left === 0) {
        saving.current.delete(id);
      } else {
        saving.current.set(id, left);
      }
    };
    save.then(settle, settle);
    return save;
  };

  useEffect(() => {
    if (from === null || to === null) {
      return;
    }
    let current = true;
    loadEvents(from, to).then(
      (loadedEvents) => {
        if (current) {
          const inFlight = (id: string) => saving.current.has(id);
          setEvents((shown) => [
            ...loadedEvents.filter((event) => !inFlight(event.id)),
            ...shown.filter((event) => inFlight(event.id)),
          ]);
        }
      },
      () => {
        if (current) {
          setError("Couldn't load your Events. Reload to try again.");
        }
      },
    );
    return () => {
      current = false;
    };
  }, [from, to, reloads]);

  useEffect(() => {
    if (undoable === null) {
      return;
    }
    const timer = window.setTimeout(() => setUndoable(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undoable]);

  const enqueue = <T>(id: string, save: () => Promise<T>): Promise<T> => {
    const queued = (queues.current.get(id) ?? Promise.resolve()).then(save, save);
    queues.current.set(id, queued);
    return track(id, queued);
  };

  const failed = (message: string) => () => {
    setError(message);
    setReloads((count) => count + 1);
  };

  const change = (id: string, changed: Partial<CalendarEvent>) =>
    setEvents((shown) =>
      shown.map((event) => (event.id === id ? { ...event, ...changed } : event)),
    );

  const notPushed = (title: string) =>
    setError(`Saved "${title}" in nexo, but Google did not take it. Add it to Google again to retry.`);

  const add = (title: string, { day, start, end }: EventTimes, calendarId?: string) => {
    if (title.trim() === "") {
      return;
    }
    const times = { day, start, end };
    const placeholderId = `${SAVING}${crypto.randomUUID()}`;
    setError(null);
    setEvents((shown) => [...shown, { id: placeholderId, title: title.trim(), ...times }]);
    const save: Promise<{ event: CalendarEvent; push: PushResult | null }> =
      calendarId === undefined
        ? addEvent(title, times).then((event) => ({ event, push: null }))
        : addEventAndPush(title, times, calendarId, ownZone());
    track(placeholderId, save).then(
      ({ event: saved, push }) => {
        // A load may already have brought the saved Event; keep one copy.
        setEvents((shown) =>
          shown.flatMap((event) =>
            event.id === placeholderId ? [saved] : event.id === saved.id ? [] : [event],
          ),
        );
        if (push?.ok && calendarId !== undefined) {
          onPushed(saved.id, calendarId);
        } else if (push !== null && !push.ok) {
          notPushed(saved.title);
        }
      },
      () => {
        setEvents((shown) => shown.filter((event) => event.id !== placeholderId));
        setError("Couldn't save that Event. Try again.");
      },
    );
  };

  /** Writes an Event already in nexo to a Google Calendar the owner confirmed. */
  const push = (event: CalendarEvent, calendarId: string) => {
    setError(null);
    pushEventToGoogle(event.id, calendarId, ownZone()).then(
      (result) => (result.ok ? onPushed(event.id, calendarId) : notPushed(event.title)),
      () => notPushed(event.title),
    );
  };

  const rename = (id: string, title: string) => {
    if (title.trim() === "") {
      return;
    }
    setError(null);
    change(id, { title: title.trim() });
    enqueue(id, () => renameEvent(id, title, ownZone())).catch(failed("Couldn't rename that Event."));
  };

  const reschedule = (id: string, times: EventTimes) => {
    setError(null);
    change(id, times);
    enqueue(id, () => rescheduleEvent(id, times, ownZone())).catch(failed("Couldn't move that Event."));
  };

  /** Deletes an Event; `alsoInGoogle` takes a Pushed Event's Google copy with it. */
  const remove = (id: string, alsoInGoogle = false) => {
    setError(null);
    setEvents((shown) => shown.filter((event) => event.id !== id));
    const snapshot = enqueue(id, () => deleteEvent(id, alsoInGoogle));
    snapshot.catch(() => {
      setUndoable(null);
      failed("Couldn't delete that Event. Try again.")();
    });
    setUndoable({ snapshot });
  };

  const undo = ({ snapshot }: Undoable) => {
    setUndoable(null);
    snapshot.then(restoreEvent).then(
      (restored) => setEvents((shown) => [...shown, restored]),
      () => setError("Couldn't bring that Event back."),
    );
  };

  return { events, error, undoable, add, push, rename, reschedule, remove, undo };
}
