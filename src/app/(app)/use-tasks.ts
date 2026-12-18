"use client";

import { useEffect, useRef, useState } from "react";
import type { LocalDate } from "@/tasks/local-date";
import type { TaskPlan, TodayTask } from "@/tasks/tasks";
import { completeTask, loadTasksBetween, planTask, reopenTask } from "./today-actions";

/**
 * The Tasks planned for the days from `from` to `to`, as the Calendar shows
 * them, and the changes the Calendar makes to them: moving them (a new
 * Planned day and time) and ticking them done or open. Each change shows at
 * once and is then saved, in order per Task; a load never undoes a change
 * still being saved, and a failed save reloads, as for Events (use-events.ts).
 */
export function useCalendarTasks(from: LocalDate | null, to: LocalDate | null) {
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
  const plan = (id: string, { plannedDay, plannedTime }: TaskPlan) => {
    setError(null);
    change(id, { plannedDay, plannedTime });
    enqueue(id, () => planTask(id, { plannedDay, plannedTime }), "Couldn't move that Task.");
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

  return { tasks, error, plan, setDone };
}
