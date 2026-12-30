"use client";

import { useEffect, useRef, useState } from "react";
import type { CalendarEvent, EventSnapshot, EventTimes } from "@/events/events";
import type { LocalDate } from "@/tasks/local-date";
import {
  addEvent,
  deleteEvent,
  loadEvents,
  renameEvent,
  rescheduleEvent,
  restoreEvent,
} from "./calendar-actions";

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
export function useEvents(from: LocalDate | null, to: LocalDate | null) {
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

  const add = (title: string, { day, start, end }: EventTimes) => {
    if (title.trim() === "") {
      return;
    }
    const times = { day, start, end };
    const placeholderId = `${SAVING}${crypto.randomUUID()}`;
    setError(null);
    setEvents((shown) => [...shown, { id: placeholderId, title: title.trim(), ...times }]);
    track(placeholderId, addEvent(title, times)).then(
      (saved) =>
        // A load may already have brought the saved Event; keep one copy.
        setEvents((shown) =>
          shown.flatMap((event) =>
            event.id === placeholderId ? [saved] : event.id === saved.id ? [] : [event],
          ),
        ),
      () => {
        setEvents((shown) => shown.filter((event) => event.id !== placeholderId));
        setError("Couldn't save that Event. Try again.");
      },
    );
  };

  const rename = (id: string, title: string) => {
    if (title.trim() === "") {
      return;
    }
    setError(null);
    change(id, { title: title.trim() });
    enqueue(id, () => renameEvent(id, title)).catch(failed("Couldn't rename that Event."));
  };

  const reschedule = (id: string, times: EventTimes) => {
    setError(null);
    change(id, times);
    enqueue(id, () => rescheduleEvent(id, times)).catch(failed("Couldn't move that Event."));
  };

  const remove = (id: string) => {
    setError(null);
    setEvents((shown) => shown.filter((event) => event.id !== id));
    const snapshot = enqueue(id, () => deleteEvent(id));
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

  /** Shows an Event saved elsewhere, such as one moved into nexo's own Calendar. */
  const adopt = (event: CalendarEvent) =>
    setEvents((shown) => [...shown.filter((other) => other.id !== event.id), event]);

  /** Stops showing an Event taken out of nexo elsewhere, such as one moved to Google. */
  const forget = (id: string) => setEvents((shown) => shown.filter((event) => event.id !== id));

  return { events, error, undoable, add, rename, reschedule, remove, undo, adopt, forget };
}
