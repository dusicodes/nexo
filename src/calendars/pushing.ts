import * as events from "@/events/events";
import * as tasks from "@/tasks/tasks";
import { toGoogleTimes } from "@/calendar/push";
import * as accounts from "./accounts";
import * as google from "./google";
import * as links from "./links";

/**
 * Pushing nexo's own Events to Google, changing them there and deleting them
 * (GLOSSARY.md, Pushed). Google is written first: when it refuses, nothing
 * changes in nexo. Nothing is retried in the background (architecture.md,
 * section 10). Google never emails anyone: nexo only writes the owner's own
 * Events, with no guests.
 */

/** Thrown when an item is already linked to a Google Event. */
export class AlreadyPushedError extends Error {
  constructor(id: string) {
    super(`${id} is already pushed to Google.`);
    this.name = "AlreadyPushedError";
  }
}

/**
 * Writes an Event to one of the owner's Google Calendars, in the owner's time
 * zone, and links the two. `calendarId` is nexo's id for the Calendar.
 */
export async function pushEvent(input: { eventId: string; calendarId: string; zone: string }): Promise<void> {
  const event = await events.get(input.eventId);
  if (await links.find("event", event.id)) {
    throw new AlreadyPushedError(event.id);
  }
  const target = await accounts.writer(input.calendarId);
  let created: google.GoogleEvent;
  try {
    created = await google.insertEvent(target.bearer, target.googleId, {
      summary: event.title,
      ...toGoogleTimes(event, input.zone),
    });
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  await links.add({
    kind: "event",
    itemId: event.id,
    calendarId: input.calendarId,
    googleEventId: created.id,
    zone: input.zone,
  });
}

/**
 * Changes an Event's title or times. A Pushed Event is changed in Google
 * first, in the owner's zone, and in nexo only once Google has taken it. If
 * Google no longer has it, the Event is changed in nexo and is local only.
 */
export async function changeEvent(input: {
  eventId: string;
  title?: string;
  times?: events.EventTimes;
  zone: string;
}): Promise<events.CalendarEvent> {
  const event = await events.get(input.eventId);
  const title = input.title === undefined ? event.title : events.cleanTitle(input.title);
  const times = events.checkTimes(input.times ?? event);
  const link = await links.find("event", event.id);
  if (link !== undefined) {
    const target = await accounts.writer(link.calendarId);
    try {
      await google.patchEvent(target.bearer, target.googleId, link.googleEventId, {
        summary: title,
        ...toGoogleTimes(times, input.zone),
      });
      await links.setZone("event", event.id, input.zone);
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
      await links.remove("event", event.id);
    }
  }
  if (title !== event.title) {
    await events.rename(event.id, title);
  }
  if (times.day !== event.day || times.start !== event.start || times.end !== event.end) {
    await events.reschedule(event.id, times);
  }
  return events.get(event.id);
}

/**
 * Deletes an Event in nexo, and in Google too when `alsoInGoogle` says so
 * (Google first, so a refusal leaves both). Without it a Pushed Event's Google
 * copy stays as an ordinary Google Event. Returns the snapshot Undo needs, which
 * brings the Event back in nexo only.
 */
export async function removeEvent(input: { eventId: string; alsoInGoogle: boolean }): Promise<events.EventSnapshot> {
  const link = await links.find("event", input.eventId);
  if (link !== undefined && input.alsoInGoogle) {
    const target = await accounts.writer(link.calendarId);
    try {
      await google.deleteEvent(target.bearer, target.googleId, link.googleEventId);
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
    }
  }
  const snapshot = await events.delete(input.eventId);
  await links.remove("event", input.eventId);
  return snapshot;
}

/** Thrown when a Task without a Planned time is pushed: only a timed Task has a place in the Calendar's hours. */
export class TaskNotTimedError extends Error {
  constructor(id: string) {
    super(`The Task ${id} has no Planned time.`);
    this.name = "TaskNotTimedError";
  }
}

/** Thrown when a change would reach Google but the owner has not confirmed it there. */
export class ConfirmationNeededError extends Error {
  constructor(id: string) {
    super(`Changing ${id} changes Google, which needs the owner's confirmation.`);
    this.name = "ConfirmationNeededError";
  }
}

/** A Task's Planned day and time as an Event's day, start and end. */
function taskTimes(task: tasks.TodayTask, plan: tasks.TaskPlan = task): events.EventTimes | null {
  return plan.plannedTime === null ? null : { day: plan.plannedDay, ...plan.plannedTime };
}

/** Writes a timed Task to a Google Calendar, in the owner's zone, and links the two. */
export async function pushTask(input: { taskId: string; calendarId: string; zone: string }): Promise<void> {
  const task = await tasks.get(input.taskId);
  const times = taskTimes(task);
  if (times === null) {
    throw new TaskNotTimedError(task.id);
  }
  if (await links.find("task", task.id)) {
    throw new AlreadyPushedError(task.id);
  }
  const target = await accounts.writer(input.calendarId);
  let created: google.GoogleEvent;
  try {
    created = await google.insertEvent(target.bearer, target.googleId, {
      summary: task.title,
      ...toGoogleTimes(times, input.zone),
    });
  } catch (error) {
    throw new accounts.GoogleWriteError({ cause: error });
  }
  await links.add({
    kind: "task",
    itemId: task.id,
    calendarId: input.calendarId,
    googleEventId: created.id,
    zone: input.zone,
  });
}

/**
 * Gives a Task a new Planned day and time. A Pushed Task's Google Event moves
 * first; Google refusing leaves the Task where it was. Clearing the time takes
 * the Task out of the Calendar's hours, so its Google Event is deleted when
 * `alsoInGoogle` says so, and otherwise stays as an ordinary Google Event.
 * A Pushed Task is only changed when `confirmed`: the owner confirmed it in
 * Google (principle 6), which only the Calendar asks for.
 */
export async function planTask(input: {
  taskId: string;
  plan: tasks.TaskPlan;
  zone: string;
  confirmed?: boolean;
  alsoInGoogle?: boolean;
}): Promise<tasks.TodayTask> {
  const task = await tasks.get(input.taskId);
  const link = await links.find("task", task.id);
  if (link !== undefined && !input.confirmed) {
    throw new ConfirmationNeededError(task.id);
  }
  if (link !== undefined) {
    const times = taskTimes(task, input.plan);
    const target = await accounts.writer(link.calendarId);
    try {
      if (times === null) {
        if (input.alsoInGoogle) {
          await google.deleteEvent(target.bearer, target.googleId, link.googleEventId);
        }
        await links.remove("task", task.id);
      } else {
        await google.patchEvent(target.bearer, target.googleId, link.googleEventId, {
          summary: task.title,
          ...toGoogleTimes(times, input.zone),
        });
        await links.setZone("task", task.id, input.zone);
      }
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
      await links.remove("task", task.id);
    }
  }
  return tasks.plan(task.id, input.plan);
}

/** Deletes a Task, and its Google Event too when `alsoInGoogle` says so (Google first). Returns the snapshot Undo needs. */
export async function removeTask(input: { taskId: string; alsoInGoogle: boolean }): Promise<tasks.TaskSnapshot> {
  const link = await links.find("task", input.taskId);
  if (link !== undefined && input.alsoInGoogle) {
    const target = await accounts.writer(link.calendarId);
    try {
      await google.deleteEvent(target.bearer, target.googleId, link.googleEventId);
    } catch (error) {
      if (!google.isGone(error)) {
        throw new accounts.GoogleWriteError({ cause: error });
      }
    }
  }
  const snapshot = await tasks.delete(input.taskId);
  await links.remove("task", input.taskId);
  return snapshot;
}

/** Every Pushed item, with the Calendar it was pushed to. */
export const pushed = links.all;
