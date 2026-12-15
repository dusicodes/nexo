"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import {
  addDays,
  rangeTitle,
  shownDays,
  step,
  type CalendarView,
} from "@/calendar/days";
import { dayAgenda, type AgendaEntry } from "@/calendar/agenda";
import { NEXO_CALENDAR_ID, NEXO_COLOUR, type CalendarColour } from "@/calendar/colours";
import { pickTarget, pushTargets } from "@/calendar/push";
import { nextUp, sideBySide, toMinutes } from "@/calendar/times";
import type { CalendarEvent, EventTimes } from "@/events/events";
import type { ExternalEvent } from "@/calendars/calendars";
import type { TaskPlan, TodayTask } from "@/tasks/tasks";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import {
  DAY_HOURS,
  DAY_STRIP,
  DayEvents,
  DRAFT_ID,
  eventsOfDay,
  heldId,
  heldTaskPlan,
  heldTimes,
  useEventDrag,
} from "./calendar-events";
import { loadEvents } from "./calendar-actions";
import { loadCalendars, loadExternalEvents, loadPushed } from "./calendars-actions";
import {
  AllDayEvents,
  CalendarList,
  OutsideDayEvents,
  outsideSpansOfDay,
} from "./calendar-subscriptions";
import { isVisible } from "@/calendar/visibility";
import { DayTasks, leavingStrip, StripTasks, tasksOfDay } from "./calendar-tasks";
import { useLocalDate, useMinuteOfDay } from "./clock";
import { UndoToast } from "./undo-toast";
import { ownZone, useCalendars } from "./use-calendars";
import { useEvents } from "./use-events";
import { useCalendarTasks } from "./use-tasks";

/** Height of one hour in the grid. */
const HOUR_PX = 44;
/** The grid opens scrolled to this hour, or to an hour and a half before now if that is later. */
const OPENING_HOUR = 7;

const format = (day: LocalDate, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, options).format(startOfLocalDate(day));

/**
 * The Calendar as the Focus (GLOSSARY.md): Week or Day view of an hour grid,
 * with a strip on top of each day for what has no time, and nexo's own
 * Events (calendar-events.tsx) and Tasks (calendar-tasks.tsx) in the hours:
 * a Task with a Planned time in them, one without in the strip. The
 * Subscriptions' Events sit beside them (calendar-subscriptions.tsx), each
 * Calendar switched on or off in the Calendar list.
 */
export function Calendar() {
  const today = useLocalDate();
  const now = useMinuteOfDay();
  const [view, setView] = useState<CalendarView>("week");
  // The day the view is built around; null follows today, even past midnight.
  const [anchor, setAnchor] = useState<LocalDate | null>(null);
  const hourScroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  const days = today === null ? null : shownDays(view, anchor ?? today);
  const calendars = useCalendars(days?.[0] ?? null, days?.[days.length - 1] ?? null);
  const calendarEvents = useEvents(
    days?.[0] ?? null,
    days?.[days.length - 1] ?? null,
    (eventId, calendarId) => calendars.markPushed({ kind: "event", itemId: eventId, calendarId }),
  );
  const calendarTasks = useCalendarTasks(
    days?.[0] ?? null,
    days?.[days.length - 1] ?? null,
    (taskId, calendarId) => calendars.markPushed({ kind: "task", itemId: taskId, calendarId }),
  );
  const nexoShown = calendars.isShown(NEXO_CALENDAR_ID);
  const nexoColour =
    calendars.calendars?.find((calendar) => calendar.id === NEXO_CALENDAR_ID)?.colour ?? NEXO_COLOUR;
  // A Pushed Event belongs to the Google Calendar it was pushed to: that Calendar's colour and switch are its own.
  const calendarOfEvent = (event: CalendarEvent) => calendars.pushedTo("event", event.id) ?? NEXO_CALENDAR_ID;
  const colourOfEvent = (event: CalendarEvent) =>
    calendars.calendars?.find((calendar) => calendar.id === calendarOfEvent(event))?.colour ?? nexoColour;

  // A change to a Pushed Event that waits for the owner to confirm it in Google (principle 6).
  const [pending, setPending] = useState<
    | { kind: "move"; event: CalendarEvent; times: EventTimes }
    | { kind: "delete"; event: CalendarEvent }
    // A Google Event the owner organises, moved or deleted.
    | { kind: "google-move"; event: ExternalEvent; times: EventTimes }
    | { kind: "google-delete"; event: ExternalEvent }
    // A Task given its first time, which could go to Google too.
    | { kind: "task-add"; task: TodayTask; plan: TaskPlan; calendarId: string }
    // A Pushed Task moved, or taken out of the hours.
    | { kind: "task-move" | "task-untime"; task: TodayTask; plan: TaskPlan }
    | null
  >(null);
  const shownEvents = calendarEvents.events
    .filter((event) => calendars.isShown(calendarOfEvent(event)))
    // A move waiting to be confirmed shows where it would land.
    .map((event) => (pending?.kind === "move" && pending.event.id === event.id ? { ...event, ...pending.times } : event));
  const nameOf = (calendarId: string | undefined) =>
    calendars.calendars?.find((calendar) => calendar.id === calendarId)?.name ?? "Google";
  const deleteEvent = (event: CalendarEvent) =>
    calendars.pushedTo("event", event.id) === undefined ? calendarEvents.remove(event.id) : setPending({ kind: "delete", event });
  const slot = (day: LocalDate, time: { start: string; end: string } | null) =>
    `${format(day, { weekday: "short", day: "numeric", month: "short" })}${time === null ? "" : ` ${time.start}–${time.end}`}`;
  const pendingMessage = (change: NonNullable<typeof pending>) => {
    switch (change.kind) {
      case "move":
        return `Move “${change.event.title}” to ${slot(change.times.day, change.times)} in Google · ${nameOf(calendars.pushedTo("event", change.event.id))}?`;
      case "delete":
        return `Delete “${change.event.title}”? It is also in Google · ${nameOf(calendars.pushedTo("event", change.event.id))}.`;
      case "google-move":
        return `Move “${change.event.title}” to ${slot(change.times.day, change.times)} in Google · ${nameOf(change.event.calendarId)}?`;
      case "google-delete":
        return `Delete “${change.event.title}” from Google · ${nameOf(change.event.calendarId)}?`;
      case "task-add":
        return `Add “${change.task.title}” to Google · ${nameOf(change.calendarId)}, ${slot(change.plan.plannedDay, change.plan.plannedTime)}?`;
      case "task-move":
        return `Move “${change.task.title}” to ${slot(change.plan.plannedDay, change.plan.plannedTime)} in Google · ${nameOf(calendars.pushedTo("task", change.task.id))}?`;
      case "task-untime":
        return `“${change.task.title}” loses its time. Delete it from Google · ${nameOf(calendars.pushedTo("task", change.task.id))} too?`;
    }
  };
  const confirmPending = (alsoInGoogle = true) => {
    if (pending?.kind === "task-add") {
      if (alsoInGoogle) {
        calendarTasks.planAndPush(pending.task, pending.plan, pending.calendarId);
      } else {
        calendarTasks.plan(pending.task.id, pending.plan);
      }
    } else if (pending?.kind === "task-move") {
      calendarTasks.plan(pending.task.id, pending.plan);
    } else if (pending?.kind === "task-untime") {
      calendarTasks.plan(pending.task.id, pending.plan, alsoInGoogle);
      calendars.markUnpushed({ kind: "task", itemId: pending.task.id });
    } else if (pending?.kind === "google-move") {
      calendars.moveGoogleEvent(pending.event, pending.times);
    } else if (pending?.kind === "google-delete") {
      calendars.deleteGoogleEvent(pending.event);
    } else if (pending?.kind === "move") {
      calendarEvents.reschedule(pending.event.id, pending.times);
    } else if (pending?.kind === "delete") {
      calendarEvents.remove(pending.event.id, alsoInGoogle);
      calendars.markUnpushed({ kind: "event", itemId: pending.event.id });
    }
    setPending(null);
  };
  useEffect(() => {
    if (pending === null) {
      return;
    }
    const cancel = (key: KeyboardEvent) => key.key === "Escape" && setPending(null);
    document.addEventListener("keydown", cancel);
    return () => document.removeEventListener("keydown", cancel);
  }, [pending]);
  // A Pushed Task belongs to the Google Calendar it was pushed to, as a Pushed Event does.
  const shownTasks = calendarTasks.tasks.filter((task) => {
    const to = calendars.pushedTo("task", task.id);
    return to === undefined || calendars.isShown(to);
  });
  const colourOfTask = (task: TodayTask) =>
    calendars.calendars?.find((calendar) => calendar.id === calendars.pushedTo("task", task.id))?.colour ?? null;
  const targets = pushTargets(calendars.calendars ?? []);
  // Where the new Event being named would go: a Google Calendar the owner confirms with Enter, or nowhere (nexo only).
  const [draftPush, setDraftPush] = useState<string | null>(null);
  const draftTarget = targets.find((calendar) => calendar.id === draftPush) ?? null;
  // A new Event drawn on the grid, waiting for its title before it is saved.
  const [draft, setDraft] = useState<(EventTimes & { title: string }) | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const { drag, pressHours, pressEvent, pressTask } = useEventDrag({
    onDraw: (times) => {
      setDraft({ title: "", ...times });
      setDraftPush(pickTarget(calendars.calendars ?? [])?.id ?? null);
      setRenamingId(DRAFT_ID);
    },
    // The new Event, moved before it is named, is not saved until it is.
    onReschedule: (id, times) => {
      const event = calendarEvents.events.find((other) => other.id === id);
      if (id === DRAFT_ID) {
        setDraft((current) => current && { ...current, ...times });
      } else if (event !== undefined && calendars.pushedTo("event", id) !== undefined) {
        setPending({ kind: "move", event, times });
      } else if (event === undefined) {
        // Not one of nexo's: a Google Event the owner organises, which Google must be told about.
        const outside = calendars.events.find((other) => other.id === id && !other.allDay);
        if (outside !== undefined) {
          setPending({ kind: "google-move", event: outside, times });
        }
      } else {
        calendarEvents.reschedule(id, times);
      }
    },
    onPlanTask: (id, plan) => {
      const task = calendarTasks.tasks.find((other) => other.id === id);
      if (task === undefined) {
        return;
      }
      const target = pickTarget(calendars.calendars ?? []);
      if (calendars.pushedTo("task", id) !== undefined) {
        // A Pushed Task's Google Event moves with it, once the owner confirms.
        setPending({ kind: plan.plannedTime === null ? "task-untime" : "task-move", task, plan });
      } else if (task.plannedTime === null && plan.plannedTime !== null && target !== null) {
        setPending({ kind: "task-add", task, plan, calendarId: target.id });
      } else {
        calendarTasks.plan(id, plan);
      }
    },
  });

  const stopRenaming = () => {
    setDraft(null);
    setRenamingId(null);
  };
  const saveTitle = (event: CalendarEvent, title: string, confirmed: boolean) => {
    if (event.id === DRAFT_ID) {
      // Only Enter confirms a write to Google; leaving the field keeps the Event in nexo.
      calendarEvents.add(title, event, confirmed && draftTarget !== null ? draftTarget.id : undefined);
    } else if (title.trim() !== event.title && (confirmed || calendars.pushedTo("event", event.id) === undefined)) {
      // A Pushed Event is renamed in Google too, so only Enter does it; leaving the field changes nothing.
      calendarEvents.rename(event.id, title);
    }
    stopRenaming();
  };
  const isPast = ({ day, end }: { day: LocalDate; end: string }) =>
    today !== null &&
    now !== null &&
    (day < today || (day === today && toMinutes(end) <= now));
  const held =
    heldTaskPlan(drag) ??
    (pending !== null && "plan" in pending ? { id: pending.task.id, plan: pending.plan } : null);
  const taskProps = {
    heldId: heldId(drag),
    onPress: pressTask,
    // Ticked on the Calendar, a Task is done today, as on Today.
    onDone: (task: { id: string }, done: boolean) =>
      today !== null && calendarTasks.setDone(task.id, done, today),
  };

  useEffect(() => {
    if (scrolled.current || now === null || hourScroller.current === null) {
      return;
    }
    scrolled.current = true;
    hourScroller.current.scrollTop =
      (Math.max(OPENING_HOUR * 60, now - 90) / 60) * HOUR_PX;
  }, [now]);

  if (today === null || days === null) {
    return null;
  }

  const title = rangeTitle(days);
  const zone = ownZone();
  // A Google Event being dragged, or moved and waiting to be confirmed, shows where it would land.
  const heldSpan =
    heldTimes(drag) ?? (pending?.kind === "google-move" ? { id: pending.event.id, times: pending.times } : null);
  const outsideSpans = days
    .flatMap((day) => outsideSpansOfDay(day, calendars.events, calendars.isShown, zone))
    .map((span) => (heldSpan?.id === span.id ? { ...span, ...heldSpan.times } : span));
  const columns = {
    gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))`,
  };

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-6 pt-8 pb-8 sm:pt-[72px] xl:max-w-[min(1200px,calc(100vw-140px))]">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <p className="font-serif text-xl text-muted-foreground italic">
            Calendar
          </p>
          <h1 className="mt-1 text-[2.75rem] leading-[1.05] font-medium tracking-[-0.035em] sm:text-[56px]">
            {title}
          </h1>
        </div>
        <div className="flex items-center gap-5 pb-1.5">
          <div role="group" aria-label="Calendar view" className="flex gap-4">
            {(["week", "day"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                className={cn(
                  "border-b-[1.5px] pb-0.5 font-serif text-base italic transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  view === option
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setView(option)}
              >
                {option === "week" ? "Week" : "Day"}
              </button>
            ))}
          </div>
          <div className="flex items-center text-muted-foreground">
            <StepButton
              label={`Previous ${view}`}
              onClick={() =>
                setAnchor((shown) => step(view, shown ?? today, -1))
              }
            >
              ‹
            </StepButton>
            <StepButton label="Go to today" onClick={() => setAnchor(null)}>
              <span className="font-serif text-base italic">Today</span>
            </StepButton>
            <StepButton
              label={`Next ${view}`}
              onClick={() =>
                setAnchor((shown) => step(view, shown ?? today, 1))
              }
            >
              ›
            </StepButton>
          </div>
        </div>
      </div>

      <CalendarList calendars={calendars} />

      {pending !== null && (
        <div
          role="group"
          aria-label="Confirm the change in Google"
          className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          <span>{pendingMessage(pending)}</span>
          <button
            type="button"
            autoFocus
            className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => confirmPending(true)}
          >
            {
              {
                move: "Move in Google",
                "google-move": "Move in Google",
                "google-delete": "Delete in Google",
                delete: "Delete in both",
                "task-add": "Add to Google",
                "task-move": "Move in Google",
                "task-untime": "Delete in Google too",
              }[pending.kind]
            }
          </button>
          {(pending.kind === "delete" || pending.kind === "task-untime" || pending.kind === "task-add") && (
            <button
              type="button"
              className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => confirmPending(false)}
            >
              {pending.kind === "task-add" ? "Keep in nexo only" : pending.kind === "delete" ? "Delete here, keep in Google" : "Keep in Google"}
            </button>
          )}
          <button
            type="button"
            className="rounded italic hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setPending(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {renamingId !== null && renamingId !== DRAFT_ID && calendars.pushedTo("event", renamingId) !== undefined && (
        <p className="mt-3 font-serif text-sm text-muted-foreground italic">
          Enter renames it in Google too · {nameOf(calendars.pushedTo("event", renamingId))}
        </p>
      )}

      {draft !== null && targets.length > 0 && (
        <p className="mt-3 font-serif text-sm text-muted-foreground italic">
          {draftTarget === null ? "Enter keeps it in nexo only" : `Enter adds it to Google · ${draftTarget.name}`}
          {" · "}
          <button
            type="button"
            className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            // Keeps the title's focus: pressing here must not end it.
            onMouseDown={(mouse) => mouse.preventDefault()}
            onClick={() => {
              const at = targets.findIndex((calendar) => calendar.id === draftPush);
              // Through each Google Calendar that qualifies, then nexo only, then round again.
              setDraftPush(targets[at + 1]?.id ?? (draftPush === null ? targets[0].id : null));
            }}
          >
            {draftTarget === null ? "Add to Google instead" : targets.length > 1 ? "Change" : "Keep in nexo only"}
          </button>
        </p>
      )}

      <section aria-label={title} className="mt-7 overflow-x-auto pb-2">
        <div className={cn(view === "week" && "min-w-[600px]")}>
          <div className="grid" style={columns}>
            <div />
            {days.map((day) => (
              <button
                key={day}
                type="button"
                aria-label={`Open ${format(day, { weekday: "long", day: "numeric", month: "long" })}`}
                className="group flex items-baseline gap-1.5 px-1.5 pb-2 text-left text-[13px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setView("day");
                  setAnchor(day);
                }}
              >
                {format(day, { weekday: "short" })}
                <span
                  className={cn(
                    "text-xl font-medium tabular-nums group-hover:underline",
                    day === today ? "text-link" : "text-foreground",
                  )}
                >
                  {format(day, { day: "numeric" })}
                </span>
              </button>
            ))}
            <div className="pt-2 font-serif text-xs text-faint italic">
              no time
            </div>
            {days.map((day) => (
              // All-day Events from Subscriptions, then Tasks without a time.
              <div
                key={day}
                {...{ [DAY_STRIP]: day }}
                className={cn(
                  "flex min-h-[30px] min-w-0 gap-1 border-b border-l border-border px-1 py-1.5",
                  view === "week" ? "flex-col" : "flex-row flex-wrap",
                  held?.plan.plannedDay === day && held.plan.plannedTime === null && "bg-muted",
                )}
              >
                <AllDayEvents day={day} calendars={calendars} />
                <StripTasks
                  tasks={tasksOfDay(day, shownTasks, held).strip}
                  leaving={leavingStrip(day, shownTasks, held)}
                  {...taskProps}
                />
              </div>
            ))}
          </div>

          <div
            ref={hourScroller}
            className="max-h-[calc(100dvh-21rem)] min-h-80 overflow-y-auto select-none"
          >
            <div className="grid" style={{ ...columns, height: 24 * HOUR_PX }}>
              <div className="relative" aria-hidden="true">
                {Array.from({ length: 23 }, (_, index) => index + 1).map(
                  (hour) => (
                    <span
                      key={hour}
                      className="absolute right-2 -translate-y-1/2 text-[11.5px] text-faint tabular-nums"
                      style={{ top: hour * HOUR_PX }}
                    >
                      {String(hour).padStart(2, "0")}:00
                    </span>
                  ),
                )}
              </div>
              {days.map((day) => {
                const own = eventsOfDay(day, shownEvents, drag, nexoShown ? draft : null);
                const outside = outsideSpans.filter((span) => span.day === day);
                const timedTasks = tasksOfDay(day, shownTasks, held).hours;
                // Events, Subscription Events and timed Tasks share the day's width where they overlap.
                const placed = sideBySide([
                  ...own,
                  ...outside,
                  ...timedTasks.map((task) => ({ id: task.id, ...task.plannedTime })),
                ]);
                return (
                  <div
                    key={day}
                    {...{ [DAY_HOURS]: day }}
                    className={cn(
                      "relative border-l border-border",
                      nexoShown && "cursor-crosshair",
                    )}
                    onPointerDown={(pointer) => {
                      // Only a press on the empty hours draws; Events handle their own.
                      // With nexo's own Calendar switched off, a new Event would vanish, so none is drawn.
                      if (nexoShown && pointer.target === pointer.currentTarget) {
                        pressHours(pointer);
                      }
                    }}
                    style={{
                      backgroundImage:
                        "linear-gradient(var(--border) 1px, transparent 1px)",
                      backgroundSize: `100% ${HOUR_PX}px`,
                    }}
                  >
                    {day === today && now !== null && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 z-10 border-t-[1.5px] border-link"
                        style={{ top: (now / 60) * HOUR_PX }}
                      >
                        <span className="absolute -top-[4.5px] -left-1 size-[7px] rounded-full bg-link" />
                      </div>
                    )}
                    <OutsideDayEvents
                      spans={outside}
                      placed={placed}
                      hourPx={HOUR_PX}
                      calendars={calendars.calendars}
                      isPast={isPast}
                      heldId={heldId(drag)}
                      pendingId={pending?.kind === "google-move" ? pending.event.id : null}
                      onPress={pressEvent}
                      onDelete={(span) => {
                        const outside = calendars.events.find((other) => other.id === span.id && !other.allDay);
                        if (outside !== undefined) {
                          setPending({ kind: "google-delete", event: outside });
                        }
                      }}
                    />
                    <DayEvents
                      events={own}
                      colourOf={colourOfEvent}
                      pushTarget={(event) =>
                        calendars.pushedTo("event", event.id) === undefined
                          ? (pickTarget(calendars.calendars ?? []) ?? null)
                          : null
                      }
                      placed={placed}
                      hourPx={HOUR_PX}
                      heldId={heldId(drag)}
                      renamingId={renamingId}
                      isPast={isPast}
                      onPress={pressEvent}
                      onRename={(event) => setRenamingId(event.id)}
                      onStopRenaming={stopRenaming}
                      onTitle={saveTitle}
                      onDraftTyped={(title) =>
                        setDraft((current) => current && { ...current, title })
                      }
                      pendingId={pending?.kind === "move" ? pending.event.id : null}
                      onDelete={deleteEvent}
                      onPush={(event) => {
                        const target = pickTarget(calendars.calendars ?? []);
                        if (target !== null) {
                          calendarEvents.push(event, target.id);
                        }
                      }}
                    />
                    <DayTasks
                      tasks={timedTasks}
                      placed={placed}
                      hourPx={HOUR_PX}
                      isPast={(task) => isPast({ day: task.plannedDay, end: task.plannedTime.end })}
                      colourOf={colourOfTask}
                      pushTarget={(task) =>
                        calendars.pushedTo("task", task.id) === undefined && task.plannedTime !== null
                          ? (pickTarget(calendars.calendars ?? []) ?? null)
                          : null
                      }
                      pendingId={pending !== null && "plan" in pending ? pending.task.id : null}
                      onPush={(task) => {
                        const target = pickTarget(calendars.calendars ?? []);
                        if (target !== null) {
                          calendarTasks.push(task, target.id);
                        }
                      }}
                      {...taskProps}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {[calendarEvents.error, calendarTasks.error, calendars.error].map(
        (error, index) =>
          error !== null && (
            <p key={index} role="alert" className="mt-4 font-serif text-sm text-muted-foreground italic">
              {error}
            </p>
          ),
      )}

      <footer className="mt-auto flex flex-wrap justify-center gap-x-[22px] gap-y-1 pt-10 text-xs text-faint">
        <span>Click or drag across hours: new Event</span>
        <span>Drag: move · bottom edge: length</span>
        <span>Drag a Task into the hours: give it a time</span>
        <span>Double-click or Enter: rename</span>
        <span>Delete or Backspace: remove</span>
      </footer>

      <UndoToast
        label="Event deleted"
        shown={calendarEvents.undoable !== null}
        onUndo={() => calendarEvents.undoable !== null && calendarEvents.undo(calendarEvents.undoable)}
      />
    </main>
  );
}

function StepButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="rounded px-2 py-0.5 text-[15px] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The Calendar as a Panel: the Event on now or next today ("Next: Gym at
 * 10:00"), then the rest of today's, from every Calendar switched on, each
 * with its Calendar's colour. It shows what is cached; only the Calendar
 * itself fetches Subscriptions again.
 */
export function CalendarSummary() {
  const today = useLocalDate();
  const now = useMinuteOfDay();
  const [shown, setShown] = useState<{ day: LocalDate; agenda: AgendaEntry[]; colours: Map<string, CalendarColour> } | null>(null);

  useEffect(() => {
    if (today === null) {
      return;
    }
    let current = true;
    const start = startOfLocalDate(today).toISOString();
    const end = startOfLocalDate(addDays(today, 1)).toISOString();
    // A part that fails to load leaves the rest of the Panel standing.
    Promise.all([
      loadEvents(today, today).catch(() => []),
      loadCalendars().catch(() => []),
      loadExternalEvents(start, end, ownZone()).catch(() => []),
      loadPushed().catch(() => []),
    ]).then(([own, calendars, outside, pushed]) => {
      if (!current) {
        return;
      }
      const isShown = (id: string) => {
        const calendar = calendars.find((other) => other.id === id);
        return calendar === undefined ? id === NEXO_CALENDAR_ID : isVisible(calendar);
      };
      setShown({
        day: today,
        agenda: dayAgenda(
          today,
          own.map((event) => ({
            ...event,
            calendarId: pushed.find((item) => item.kind === "event" && item.itemId === event.id)?.calendarId,
          })),
          outside,
          isShown,
          ownZone(),
        ),
        colours: new Map(calendars.map((calendar) => [calendar.id, calendar.colour])),
      });
    });
    return () => {
      current = false;
    };
  }, [today]);

  if (today === null || now === null) {
    return null;
  }
  const events = shown?.day === today ? shown.agenda : [];
  const upNext = nextUp(events, now);
  // The rest of today's Events that are not over, by start.
  const later = events.filter(
    (event) => event !== upNext?.event && toMinutes(event.end) > now,
  );
  return (
    <>
      <p className="font-serif text-sm text-muted-foreground italic">
        {upNext === null
          ? events.length === 0
            ? "Nothing on your Calendar today"
            : "Nothing else on your Calendar today"
          : upNext.now
            ? `Now: ${upNext.event.title} until ${upNext.event.end}`
            : `Next: ${upNext.event.title} at ${upNext.event.start}`}
      </p>
      {later.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {later.slice(0, 4).map((event) => (
            <li key={event.id} className="flex items-center gap-2 truncate">
              <span className="text-muted-foreground tabular-nums">{event.start}</span>
              <span
                aria-hidden="true"
                data-calendar-colour={shown?.colours.get(event.calendarId) ?? NEXO_COLOUR}
                className="size-[7px] shrink-0 rounded-full bg-(--calendar)"
              />
              <span className="truncate">{event.title}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 font-serif text-[13px] text-faint italic">
        {format(today, { weekday: "long", day: "numeric", month: "long" })}
      </p>
    </>
  );
}
