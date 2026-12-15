"use server";

import * as calendars from "@/calendars/calendars";
import * as tasks from "@/tasks/tasks";
import { requireSession } from "./require-session";

/**
 * Server Functions for Tasks, behind the Today page and the Calendar. Each
 * one checks the signed-in session itself (require-session.ts). They only
 * check inputs and the session; every Task rule lives in the Tasks module.
 */

// The Tasks module checks the day and time themselves; this only checks the shape.
function checkPlannedTime(time: tasks.PlannedTime | null): tasks.PlannedTime | null {
  if (time === null) {
    return null;
  }
  if (typeof time !== "object") {
    throw new Error("A Planned time needs a start and an end.");
  }
  return { start: time.start, end: time.end };
}

export async function loadToday(localDate: string): Promise<tasks.TodayListing[]> {
  await requireSession();
  return tasks.today(localDate);
}

export async function loadTasksBetween(from: string, to: string): Promise<tasks.TodayTask[]> {
  await requireSession();
  return tasks.between(from, to);
}

export async function addTask(
  title: string,
  localDate: string,
  plannedTime: tasks.PlannedTime | null = null,
): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof title !== "string") {
    throw new Error("A Task title must be text.");
  }
  return tasks.add(title, localDate, checkPlannedTime(plannedTime));
}

export async function planTask(id: string, plan: tasks.TaskPlan): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof id !== "string" || typeof plan !== "object" || plan === null) {
    throw new Error("A Task id and its Planned day and time are needed.");
  }
  // Today never writes to Google: a Pushed Task's time is changed on the Calendar, where it is confirmed.
  return calendars.planTask({
    taskId: id,
    plan: { plannedDay: plan.plannedDay, plannedTime: checkPlannedTime(plan.plannedTime) },
    zone: "UTC",
  });
}

export async function renameTask(id: string, title: string): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof id !== "string" || typeof title !== "string") {
    throw new Error("A Task id and title must be text.");
  }
  return tasks.rename(id, title);
}

export async function setTaskDetails(id: string, details: string): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof id !== "string" || typeof details !== "string") {
    throw new Error("A Task id and its Details must be text.");
  }
  return tasks.setDetails(id, details);
}

export async function completeTask(id: string, localDate: string): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof id !== "string") {
    throw new Error("A Task id must be text.");
  }
  return tasks.complete(id, localDate);
}

export async function reopenTask(id: string): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof id !== "string") {
    throw new Error("A Task id must be text.");
  }
  return tasks.reopen(id);
}

export async function setTaskChecklistItem(
  id: string,
  item: tasks.ChecklistItemRef,
  ticked: boolean,
): Promise<tasks.TodayTask> {
  await requireSession();
  if (
    typeof id !== "string" ||
    typeof item !== "object" ||
    item === null ||
    typeof item.lineIndex !== "number" ||
    typeof item.text !== "string" ||
    typeof ticked !== "boolean"
  ) {
    throw new Error("A Task id, a Checklist item and its ticked state are needed.");
  }
  return tasks.setChecklistItem(id, { lineIndex: item.lineIndex, text: item.text }, ticked);
}

export async function deleteTask(id: string): Promise<tasks.TaskSnapshot> {
  await requireSession();
  if (typeof id !== "string") {
    throw new Error("A Task id must be text.");
  }
  // A Pushed Task's Google Event stays as an ordinary Google Event; deleting it there is asked on the Calendar.
  return calendars.removeTask({ taskId: id, alsoInGoogle: false });
}

export async function restoreTask(snapshot: tasks.TaskSnapshot): Promise<tasks.TodayTask> {
  await requireSession();
  if (typeof snapshot !== "object" || snapshot === null) {
    throw new Error("Not a Task snapshot.");
  }
  return tasks.restore(snapshot);
}
