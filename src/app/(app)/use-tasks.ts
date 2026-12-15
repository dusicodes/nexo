"use client";

import { useEffect, useRef, useState } from "react";
import type { LocalDate } from "@/tasks/local-date";
import type { TaskPlan, TodayTask } from "@/tasks/tasks";
import { planTaskInGoogle, pushTaskToGoogle } from "./calendars-actions";
import { completeTask, loadTasksBetween, reopenTask } from "./today-actions";
import { ownZone } from "./use-calendars";

/**
 * The Tasks planned for the days from `from` to `to`, as the Calendar shows
 * them, and the changes the Calendar makes to them: moving them (a new
 * Planned day and time) and ticking them done or open. Each change shows at
 * once and is then saved, in order per Task; a load never undoes a change
 * still being saved, and a failed save reloads, as for Events (use-events.ts).
 */
export function useCalendarTasks(
  from: LocalDate | null,
  to: LocalDate | null,
  /** Called when a Task has been written to a Google Calendar (nexo's id for it). */
  onPushed: (taskId: string, calendarId: string) => void = () => undefined,
) {
  const [tasks, setTasks] = useState<TodayTask[]>([]);
  const [reloads, setReloads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const queues = useRef(new Map<string, Promise<unknown>>());
  // How many saves are in flight per Task id; a load keeps the page's version of those.
  const saving = useRef(new Map<string, number>());

  useEffect(() => {
    if (from === null || to === null) {
      return;
    }
    let current = true;
    loadTasksBetween(from, to).then(
      (loaded) => {
        if (current) {
          const inFlight = (id: string) => saving.current.has(id);
          setTasks((shown) => [
            ...loaded.filter((task) => !inFlight(task.id)),
            ...shown.filter((task) => inFlight(task.id)),
          ]);
        }
      },
      () => {
        if (current) {
          setError("Couldn't load your Tasks. Reload to try again.");
        }
      },
    );
    return () => {
      current = false;
    };
  }, [from, to, reloads]);

  const enqueue = (id: string, save: () => Promise<unknown>, failure: string) => {
    saving.current.set(id, (saving.current.get(id) ?? 0) + 1);
    const queued = (queues.current.get(id) ?? Promise.resolve()).then(save, save);
    queues.current.set(id, queued);
    const settle = () => {
      const left = (saving.current.get(id) ?? 1) - 1;
      if (left === 0) {
        saving.current.delete(id);
      } else {
        saving.current.set(id, left);
      }
    };
    queued.then(settle, () => {
      settle();
      setError(failure);
      setReloads((count) => count + 1);
    });
  };

  const change = (id: string, changed: Partial<TodayTask>) =>
    setTasks((shown) => shown.map((task) => (task.id === id ? { ...task, ...changed } : task)));

  /** Gives a Task a new Planned day and time; a Task moved off the shown days stays until reload. */
  const plan = (id: string, { plannedDay, plannedTime }: TaskPlan, alsoInGoogle = false) => {
    setError(null);
    change(id, { plannedDay, plannedTime });
    enqueue(id, () => planTaskInGoogle(id, { plannedDay, plannedTime }, ownZone(), alsoInGoogle), "Couldn't move that Task.");
  };

  /** Writes a timed Task to a Google Calendar the owner confirmed. */
  const push = (task: TodayTask, calendarId: string) => {
    setError(null);
    pushTaskToGoogle(task.id, calendarId, ownZone()).then(
      (result) =>
        result.ok
          ? onPushed(task.id, calendarId)
          : setError(`Kept "${task.title}" in nexo, but Google did not take it. Add it to Google again to retry.`),
      () => setError(`Kept "${task.title}" in nexo, but Google did not take it. Add it to Google again to retry.`),
    );
  };

  /** Gives a Task its first time, then writes it to a Google Calendar the owner confirmed. */
  const planAndPush = (task: TodayTask, newPlan: TaskPlan, calendarId: string) => {
    plan(task.id, newPlan);
    enqueue(
      task.id,
      async () => {
        const result = await pushTaskToGoogle(task.id, calendarId, ownZone());
        if (result.ok) {
          onPushed(task.id, calendarId);
        } else {
          setError(`Kept "${task.title}" in nexo, but Google did not take it. Add it to Google again to retry.`);
        }
      },
      "Couldn't add that Task to Google.",
    );
  };

  /** Ticks a Task done on `today`, or reopens it. */
  const setDone = (id: string, done: boolean, today: LocalDate) => {
    setError(null);
    change(id, { completedDay: done ? today : null });
    enqueue(
      id,
      () => (done ? completeTask(id, today) : reopenTask(id)),
      `Couldn't ${done ? "complete" : "reopen"} that Task.`,
    );
  };

  return { tasks, error, plan, push, planAndPush, setDone };
}
