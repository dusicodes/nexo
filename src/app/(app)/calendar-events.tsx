"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import {
  fromMinutes,
  MINUTES_PER_DAY,
  SNAP_MINUTES,
  snap,
  toMinutes,
  type Placement,
} from "@/calendar/times";
import type { CalendarColour } from "@/calendar/colours";
import { moveTask, resizeTask, type Drop } from "@/calendar/task-times";
import type { CalendarEvent, EventTimes } from "@/events/events";
import type { LocalDate } from "@/tasks/local-date";
import type { TaskPlan, TodayTask } from "@/tasks/tasks";
import { isSaving } from "./use-events";

/**
 * nexo's own Events in the Calendar's hours (issue #41): click or drag across
 * empty hours to make one and name it, drag it to move it (to another day
 * too), drag its bottom edge to change its length, double-click or Enter to
 * rename it, and × or Delete to delete it with Undo. Everything snaps to a
 * quarter hour. The same drag carries Tasks (issue #42, calendar-tasks.tsx):
 * between a day's strip and its hours, across days, and by their bottom edge.
 */

/** Marks a day's hours, so a drag can tell which day the pointer is over. */
export const DAY_HOURS = "data-day-hours";

/** Marks a day's top strip, where a Task dragged in loses its time. */
export const DAY_STRIP = "data-day-strip";

/** A pointer must travel this far before a press becomes a drag. */
const DRAG_PX = 4;

/** A new Event made with a click lasts an hour. */
const CLICKED_MINUTES = 60;

/** The id the Event being drawn has until it is named and saved. */
export const DRAFT_ID = "draft";

type Drag =
  | { kind: "create"; day: LocalDate; from: number; times: EventTimes }
  | { kind: "move"; event: CalendarEvent; grab: number; times: EventTimes }
  | { kind: "resize"; event: CalendarEvent; times: EventTimes }
  | { kind: "move-task"; task: TodayTask; grab: number; plan: TaskPlan }
  | { kind: "resize-task"; task: TodayTask; plan: TaskPlan };

type EventDrag = Extract<Drag, { kind: "create" | "move" | "resize" }>;

const isTaskDrag = (drag: Drag): drag is Extract<Drag, { task: TodayTask }> =>
  drag.kind === "move-task" || drag.kind === "resize-task";

const samePlan = (a: TaskPlan, b: TaskPlan) =>
  a.plannedDay === b.plannedDay &&
  a.plannedTime?.start === b.plannedTime?.start &&
  a.plannedTime?.end === b.plannedTime?.end;

const sameTimes = (a: EventTimes, b: EventTimes) =>
  a.day === b.day && a.start === b.start && a.end === b.end;

/** The id of the Event or Task a drag is holding, which floats above the rest. */
export const heldId = (drag: Drag | null): string | null =>
  drag === null
    ? null
    : drag.kind === "create"
      ? DRAFT_ID
      : isTaskDrag(drag)
        ? drag.task.id
        : drag.event.id;

/** Where a drag of an Event (or an outside Event nexo may change) has taken it, by id. */
export const heldTimes = (drag: Drag | null): { id: string; times: EventTimes } | null =>
  drag !== null && (drag.kind === "move" || drag.kind === "resize") ? { id: drag.event.id, times: drag.times } : null;

/** Where a drag has taken each Task it holds, keyed by id, for the grid to draw. */
export const heldTaskPlan = (drag: Drag | null): { id: string; plan: TaskPlan } | null =>
  drag !== null && isTaskDrag(drag) ? { id: drag.task.id, plan: drag.plan } : null;

type Pressed = { drag: Drag; x: number; y: number; moved: boolean };

/**
 * The day under the pointer: in its hours, how many minutes into the day it
 * is; on its top strip, minutes is null.
 */
function pointAt(x: number, y: number): Drop | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const strip = element.getAttribute(DAY_STRIP);
    if (strip !== null) {
      return { day: strip, minutes: null };
    }
    const day = element.getAttribute(DAY_HOURS);
    if (day !== null) {
      const top = element.getBoundingClientRect().top;
      return { day, minutes: ((y - top) / element.clientHeight) * MINUTES_PER_DAY };
    }
  }
  return null;
}

const floorToSnap = (minutes: number) =>
  Math.min(Math.floor(minutes / SNAP_MINUTES) * SNAP_MINUTES, MINUTES_PER_DAY - SNAP_MINUTES);

/** The new Event a click at `from` makes on `day`. */
const clicked = (day: LocalDate, from: number): EventTimes => ({
  day,
  start: fromMinutes(from),
  end: fromMinutes(Math.min(from + CLICKED_MINUTES, MINUTES_PER_DAY)),
});

/** Where a drag has taken an Event, or the new one being drawn. */
function dragTo(drag: EventDrag, at: { day: LocalDate; minutes: number }): EventTimes {
  if (drag.kind === "create") {
    // Drawn downwards from the press, or upwards above it.
    const pointed = snap(at.minutes);
    if (pointed === drag.from) {
      // Back where it started, or a wobbly click: an hour, as a click makes.
      return clicked(drag.day, drag.from);
    }
    const [start, end] =
      pointed > drag.from ? [drag.from, pointed] : [pointed, drag.from + SNAP_MINUTES];
    return {
      day: drag.day,
      start: fromMinutes(Math.max(start, 0)),
      end: fromMinutes(Math.min(end, MINUTES_PER_DAY)),
    };
  }
  const start = toMinutes(drag.event.start);
  const end = toMinutes(drag.event.end);
  if (drag.kind === "resize") {
    const newEnd = Math.min(Math.max(snap(at.minutes), start + SNAP_MINUTES), MINUTES_PER_DAY);
    return { day: drag.event.day, start: drag.event.start, end: fromMinutes(newEnd) };
  }
  const length = end - start;
  const newStart = Math.min(Math.max(snap(at.minutes - drag.grab), 0), MINUTES_PER_DAY - length);
  return { day: at.day, start: fromMinutes(newStart), end: fromMinutes(newStart + length) };
}

/**
 * The drag with the pointer at `at`. Events and the one being drawn stay in
 * the hours, so a strip leaves them where they were; a Task follows the
 * pointer anywhere (moveTask), and resizing one changes only its end.
 */
function follow(drag: Drag, at: Drop): Drag {
  if (drag.kind === "move-task") {
    return { ...drag, plan: moveTask(drag.task, drag.grab, at) };
  }
  if (at.minutes === null) {
    return drag;
  }
  if (drag.kind === "resize-task") {
    const time = drag.task.plannedTime;
    return time === null
      ? drag
      : { ...drag, plan: { plannedDay: drag.task.plannedDay, plannedTime: resizeTask(time, at.minutes) } };
  }
  return { ...drag, times: dragTo(drag, { day: at.day, minutes: at.minutes }) };
}

/**
 * The pointer side of drawing, moving and resizing Events. Presses start on
 * the hours or on an Event; the drag follows the pointer anywhere over the
 * shown days, and lands when the pointer is let go.
 */
export function useEventDrag({
  onDraw,
  onReschedule,
  onPlanTask,
}: {
  /** A new Event has been drawn (or clicked) and needs a name. */
  onDraw: (times: EventTimes) => void;
  onReschedule: (id: string, times: EventTimes) => void;
  /** A Task has been dragged to a new Planned day or time. */
  onPlanTask: (id: string, plan: TaskPlan) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const pressed = useRef<Pressed | null>(null);
  const handlers = useRef({ onDraw, onReschedule, onPlanTask });
  useEffect(() => {
    handlers.current = { onDraw, onReschedule, onPlanTask };
  });

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const press = pressed.current;
      if (press === null) {
        return;
      }
      if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_PX) {
        return;
      }
      press.moved = true;
      const at = pointAt(event.clientX, event.clientY);
      if (at !== null) {
        press.drag = follow(press.drag, at);
      }
      setDrag(press.drag);
    };
    const release = () => {
      const press = pressed.current;
      pressed.current = null;
      setDrag(null);
      if (press === null) {
        return;
      }
      const { drag: done, moved } = press;
      if (done.kind === "create") {
        handlers.current.onDraw(done.times);
      } else if (isTaskDrag(done)) {
        if (moved && !samePlan(done.plan, done.task)) {
          handlers.current.onPlanTask(done.task.id, done.plan);
        }
      } else if (moved && !sameTimes(done.times, done.event)) {
        handlers.current.onReschedule(done.event.id, done.times);
      }
    };
    // A touch that turns into a scroll is not a drag.
    const cancel = () => {
      pressed.current = null;
      setDrag(null);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", cancel);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", cancel);
    };
  }, []);

  const press = (event: React.PointerEvent, start: (at: { day: LocalDate; minutes: number }) => Drag) => {
    const point = pointAt(event.clientX, event.clientY);
    if (event.button !== 0 || point === null) {
      return;
    }
    // A press on a strip counts as the top of the day, which only a Task
    // taken from the strip starts from (and it ignores where).
    const at = { day: point.day, minutes: point.minutes ?? 0 };
    pressed.current = { drag: start(at), x: event.clientX, y: event.clientY, moved: false };
  };

  return {
    drag,
    /** A press on a day's empty hours, which draws a new Event. */
    pressHours: (event: React.PointerEvent) =>
      press(event, (at) => {
        const from = floorToSnap(at.minutes);
        return { kind: "create", day: at.day, from, times: clicked(at.day, from) };
      }),
    /** A press on an Event: its bottom edge resizes it, anywhere else moves it. */
    pressEvent: (event: React.PointerEvent, calendarEvent: CalendarEvent, edge: boolean) => {
      // Keeps the press from selecting text or, on touch, scrolling.
      event.preventDefault();
      event.stopPropagation();
      press(event, (at) =>
        edge
          ? { kind: "resize", event: calendarEvent, times: calendarEvent }
          : {
              kind: "move",
              event: calendarEvent,
              grab: at.minutes - toMinutes(calendarEvent.start),
              times: calendarEvent,
            },
      );
    },
    /**
     * A press on a Task, in the hours or on a strip: its bottom edge resizes
     * it, anywhere else moves it. One from the strip is held by its top.
     */
    pressTask: (event: React.PointerEvent, task: TodayTask, edge: boolean) => {
      event.preventDefault();
      event.stopPropagation();
      const plan = { plannedDay: task.plannedDay, plannedTime: task.plannedTime };
      press(event, (at) =>
        edge
          ? { kind: "resize-task", task, plan }
          : {
              kind: "move-task",
              task,
              grab: task.plannedTime === null ? 0 : at.minutes - toMinutes(task.plannedTime.start),
              plan,
            },
      );
    },
  };
}

/** The Events of one day as the grid shows them, with any drag or new Event drawn in. */
export function eventsOfDay(
  day: LocalDate,
  events: CalendarEvent[],
  drag: Drag | null,
  draft: (EventTimes & { title: string }) | null,
): CalendarEvent[] {
  const held = (event: CalendarEvent) =>
    drag !== null && (drag.kind === "move" || drag.kind === "resize") && drag.event.id === event.id
      ? drag.times
      : event;
  // The new Event, while it is drawn, or waiting for its name (and maybe being moved).
  const drawing: CalendarEvent | null =
    drag?.kind === "create"
      ? { id: DRAFT_ID, title: "", ...drag.times }
      : draft && { id: DRAFT_ID, ...draft };
  return [...events, ...(drawing === null ? [] : [drawing])].flatMap((event) => {
    const times = held(event);
    return times.day === day ? [{ ...event, ...times }] : [];
  });
}

/** One day's Events, placed in its hours and side by side where they overlap. */
export function DayEvents({
  events,
  colour,
  draftColour,
  placed,
  hourPx,
  heldId,
  pendingId,
  renamingId,
  isPast,
  onPress,
  onRename,
  onStopRenaming,
  onTitle,
  onDraftTyped,
  onDelete,
  onMove,
  onRepeat,
}: {
  events: CalendarEvent[];
  /** nexo's own Calendar's colour, washed under its Events. */
  colour: CalendarColour;
  /** The colour of the Calendar the new Event being named will go to. */
  draftColour: CalendarColour;
  /** Where each sits across the day, worked out with the day's other entries, timed Tasks included (sideBySide). */
  placed: Map<string, Placement>;
  hourPx: number;
  /** The Event being dragged, which floats above the rest. */
  heldId: string | null;
  /** The Event whose change waits for the owner's choice; drawn pencilled in. */
  pendingId: string | null;
  /** The Event whose title is being typed, the new one's included. */
  renamingId: string | null;
  isPast: (event: CalendarEvent) => boolean;
  onPress: (event: React.PointerEvent, calendarEvent: CalendarEvent, edge: boolean) => void;
  onRename: (calendarEvent: CalendarEvent) => void;
  onStopRenaming: () => void;
  onTitle: (calendarEvent: CalendarEvent, title: string) => void;
  /** The new Event's title as it is typed, so moving it to another day keeps it. */
  onDraftTyped: (title: string) => void;
  onDelete: (calendarEvent: CalendarEvent) => void;
  /** Starts moving an Event to another Calendar; absent when there is nowhere else for it to go. */
  onMove?: (calendarEvent: CalendarEvent) => void;
  /** Opens the Repeat menu for an Event. */
  onRepeat: (calendarEvent: CalendarEvent) => void;
}) {
  return events.map((event) => {
    const { column, columns } = placed.get(event.id) ?? { column: 0, columns: 1 };
    const top = (toMinutes(event.start) / 60) * hourPx;
    const height = Math.max(((toMinutes(event.end) - toMinutes(event.start)) / 60) * hourPx, 18) - 2;
    const saving = isSaving(event);
    const renaming = renamingId === event.id;
    const isDraft = event.id === DRAFT_ID;
    // The new Event moves and resizes while its name is still being typed.
    const draggable = !saving && (!renaming || isDraft);
    const time = `${event.start}–${event.end}`;
    const repeats = event.series !== undefined;
    return (
      <div
        key={event.id}
        role="group"
        aria-label={`${event.title || "New Event"}, ${time}${repeats ? ", repeats" : ""}`}
        tabIndex={saving || renaming ? undefined : 0}
        data-calendar-colour={isDraft ? draftColour : colour}
        className={cn(
          "group/event calendar-wash absolute touch-none overflow-hidden rounded-lg px-[7px] py-[3px] text-[12.5px] leading-[1.3] text-foreground select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          saving ? "pointer-events-none" : "cursor-grab",
          heldId === event.id && "z-20 cursor-grabbing shadow-[0_10px_26px_var(--panel-shadow)]",
          heldId !== event.id && isPast(event) && "opacity-55",
          pendingId === event.id && "opacity-70 outline-1 outline-dashed outline-foreground",
        )}
        style={{
          top,
          height,
          left: `calc(${column} * 100% / ${columns} + 2px)`,
          width: `calc(100% / ${columns} - 4px)`,
        }}
        onPointerDown={(pointer) => {
          if (draggable && !(pointer.target as HTMLElement).closest("button")) {
            onPress(pointer, event, false);
          }
        }}
        // A press beside the title being typed would take its focus, which
        // names (or drops) the new Event before it can be dragged.
        onMouseDown={(mouse) => {
          if (renaming && mouse.target !== mouse.currentTarget.querySelector("input")) {
            mouse.preventDefault();
          }
        }}
        onDoubleClick={() => onRename(event)}
        onKeyDown={(key) => {
          if (key.target !== key.currentTarget) {
            return;
          }
          if (key.key === "Enter") {
            key.preventDefault();
            onRename(event);
          } else if (key.key === "Delete" || key.key === "Backspace") {
            key.preventDefault();
            onDelete(event);
          }
        }}
      >
        {renaming ? (
          <TitleInput
            title={event.title}
            onDone={(title) => onTitle(event, title)}
            onCancel={onStopRenaming}
            onTyped={isDraft ? onDraftTyped : undefined}
            selectOnFocus={!isDraft}
          />
        ) : (
          <span className="block truncate">{event.title}</span>
        )}
        {height > 34 && (
          <span className="block truncate font-serif text-[11.5px] italic tabular-nums">
            {time}
            {repeats && <RepeatMark />}
          </span>
        )}
        {!saving && !renaming && !isDraft && onMove !== undefined && (
          <MoveButton title={event.title} onClick={() => onMove(event)} />
        )}
        {!saving && !renaming && !isDraft && (
          <RepeatButton title={event.title} beside={onMove !== undefined} onClick={() => onRepeat(event)} />
        )}
        {!saving && !renaming && !isDraft && (
          <button
            type="button"
            aria-label={`Delete ${event.title}`}
            className="absolute top-px right-[5px] text-sm text-foreground opacity-0 transition-opacity group-hover/event:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:outline-none"
            onClick={() => onDelete(event)}
          >
            ×
          </button>
        )}
        {draggable && (
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[7px] cursor-ns-resize after:absolute after:bottom-0.5 after:left-1/2 after:-ml-2 after:h-0.5 after:w-4 after:rounded-sm after:bg-current after:opacity-0 group-hover/event:after:opacity-35"
            onPointerDown={(pointer) => onPress(pointer, event, true)}
          />
        )}
      </div>
    );
  });
}

/** The button on an Event that starts moving it to another Calendar. */
export function MoveButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Move ${title} to another calendar`}
      title="Move to another calendar"
      className="absolute top-px right-[19px] text-sm text-foreground opacity-0 transition-opacity group-hover/event:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:outline-none"
      onClick={onClick}
    >
      ⇄
    </button>
  );
}

/** The button on an Event that opens its Repeat menu; `beside` when the move button is there too. */
export function RepeatButton({ title, beside, onClick }: { title: string; beside: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Repeat ${title}`}
      title="Repeat"
      className={cn(
        "absolute top-px text-sm text-foreground opacity-0 transition-opacity group-hover/event:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:outline-none",
        beside ? "right-[33px]" : "right-[19px]",
      )}
      onClick={onClick}
    >
      ↻
    </button>
  );
}

/** The quiet mark after an occurrence's time that says it repeats. */
export function RepeatMark() {
  return (
    <span aria-hidden="true" title="Repeats" className="ml-1 not-italic">
      ↻
    </span>
  );
}

/**
 * Where an Event's title is typed. Enter or leaving keeps it; Escape, or
 * leaving it blank, keeps the old title (and drops a new Event).
 */
export function TitleInput({
  title,
  onDone,
  onCancel,
  onTyped,
  selectOnFocus,
}: {
  title: string;
  onDone: (title: string) => void;
  onCancel: () => void;
  onTyped?: (title: string) => void;
  /** Renaming selects the old title; a new Event's half-typed one is kept. */
  selectOnFocus: boolean;
}) {
  const finished = useRef(false);
  const finish = (done: () => void) => {
    if (!finished.current) {
      finished.current = true;
      done();
    }
  };
  return (
    // The placeholder is nexo's voice (serif italic) but in foreground, not
    // muted-foreground, which falls below 4.5:1 on the Event wash.
    <input
      autoFocus
      defaultValue={title}
      aria-label="Event title"
      data-event-title=""
      placeholder="Name this Event"
      className="w-full bg-transparent p-0 text-[12.5px] outline-none placeholder:font-serif placeholder:text-foreground placeholder:italic"
      onFocus={(focus) => {
        if (selectOnFocus) {
          focus.currentTarget.select();
        }
      }}
      onChange={(change) => onTyped?.(change.currentTarget.value)}
      onPointerDown={(pointer) => pointer.stopPropagation()}
      onKeyDown={(key) => {
        if (key.key === "Enter") {
          finish(() => onDone(key.currentTarget.value));
        } else if (key.key === "Escape") {
          finish(onCancel);
        }
      }}
      onBlur={(blur) => {
        // Choosing the new Event's Calendar beside it does not end the title (calendar-picker.tsx).
        if (blur.relatedTarget instanceof Element && blur.relatedTarget.closest("[data-keeps-title]") !== null) {
          return;
        }
        const value = blur.currentTarget.value;
        finish(() => onDone(value));
      }}
    />
  );
}
