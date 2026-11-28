"use client";

import { useEffect, useState } from "react";
import { cn } from "cn";
import type { TodayListing } from "@/tasks/tasks";
import { useLocalDate } from "./clock";
import { completeTask, loadToday, reopenTask } from "./today-actions";

/** How many Tasks the Today Panel lists before it stops. */
const PANEL_TASK_LIMIT = 6;

/**
 * Today as a Panel (ADR-0001): its Tasks at a glance, open ones first, each
 * tickable in place. Today is either the Focus or a Panel, never both, so
 * this loads its own Tasks and the Focus loads fresh ones when it opens.
 */
export function TodaySummary() {
  const day = useLocalDate();
  const [tasks, setTasks] = useState<TodayListing[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (day === null) {
      return;
    }
    let current = true;
    loadToday(day).then(
      (loaded) => current && (setTasks(loaded), setFailed(false)),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [day]);

  if (failed) {
    return (
      <p className="font-serif text-sm text-muted-foreground italic">
        Couldn&apos;t load Today.
      </p>
    );
  }
  if (day === null || tasks === null) {
    return null;
  }

  const open = tasks.filter((task) => task.completedDay === null);
  const done = tasks.filter((task) => task.completedDay !== null);

  const setDone = (task: TodayListing, isDone: boolean) => {
    const showDone = (completedDay: string | null) =>
      setTasks(
        (shown) =>
          shown?.map((t) => (t.id === task.id ? { ...t, completedDay } : t)) ??
          null,
      );
    showDone(isDone ? day : null);
    (isDone ? completeTask(task.id, day) : reopenTask(task.id)).catch(() =>
      showDone(task.completedDay),
    );
  };

  if (tasks.length === 0) {
    return (
      <p className="font-serif text-sm text-muted-foreground italic">
        Nothing written for today yet.
      </p>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-1.5 text-sm">
        {[...open, ...done].slice(0, PANEL_TASK_LIMIT).map((task) => {
          const isDone = task.completedDay !== null;
          return (
            <li key={task.id} className="flex min-w-0 items-center gap-2.5">
              <input
                type="checkbox"
                checked={isDone}
                aria-label={`${isDone ? "Reopen" : "Complete"} Task: ${task.title}`}
                className="size-[11px] shrink-0 cursor-pointer appearance-none rounded-full border-[1.25px] border-mark checked:border-foreground checked:bg-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onChange={(event) => setDone(task, event.target.checked)}
              />
              <span className={cn("truncate", isDone && "text-faint")}>
                <span className={cn(isDone && "ink-strike")}>{task.title}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 font-serif text-[13px] text-muted-foreground italic">
        {open.length} open · {done.length} done
      </p>
    </>
  );
}
