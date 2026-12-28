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
import { nextUp, sideBySide, toMinutes } from "@/calendar/times";
import { customOf, repeatOf, ruleOfChoice, type RepeatChoice } from "@/calendar/repeat";
import { wallClockAt } from "@/calendar/zones";
import type { CalendarEvent, EventTimes, Scope } from "@/events/events";
import type { ExternalEvent } from "@/calendars/calendars";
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
import { loadCalendars, loadExternalEvents } from "./calendars-actions";
import {
  AllDayEvents,
  CalendarList,
  OutsideDayEvents,
  outsideSpansOfDay,
} from "./calendar-subscriptions";
import { isVisible } from "@/calendar/visibility";
import { googleTargets } from "@/calendar/targets";
import type { NexoCalendar } from "@/calendars/calendars";
import { CalendarPicker, type PickableCalendar } from "./calendar-picker";
import { RepeatPicker } from "./repeat-picker";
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
  const calendarEvents = useEvents(days?.[0] ?? null, days?.[days.length - 1] ?? null);
  const calendars = useCalendars(days?.[0] ?? null, days?.[days.length - 1] ?? null);
  const nexoShown = calendars.isShown(NEXO_CALENDAR_ID);
  // A new Event is drawn only where it will show once saved: nexo's own while on, or the Default calendar in Google.
  const canDraw = nexoShown || calendars.defaultTarget.id !== NEXO_CALENDAR_ID;
  const nexoColour =
    calendars.calendars?.find((calendar) => calendar.id === NEXO_CALENDAR_ID)?.colour ?? NEXO_COLOUR;
  const calendarTasks = useCalendarTasks(days?.[0] ?? null, days?.[days.length - 1] ?? null);
  // An Event of nexo's own, or a Google Event the owner organises, by where it is now.
  type Movable = { kind: "nexo"; event: CalendarEvent } | { kind: "google"; event: ExternalEvent };
  const calendarOf = (item: Movable) => (item.kind === "nexo" ? NEXO_CALENDAR_ID : item.event.calendarId);
  // The Event whose new Calendar is being chosen.
  const [moving, setMoving] = useState<Movable | null>(null);
  // The Event whose Repeat menu is open (issue #53).
  const [repeating, setRepeating] = useState<Movable | null>(null);
  // A change to an occurrence of a repeating Event, waiting for "This event" or "All events".
  const [scoping, setScoping] = useState<{
    item: Movable;
    change: { kind: "move"; times: EventTimes } | { kind: "rename"; title: string } | { kind: "delete" };
  } | null>(null);
  // A change that cannot be undone, waiting for the owner to confirm it (ADR-0006, principle 6).
  const [pending, setPending] = useState<
    | { kind: "google-delete"; event: ExternalEvent }
    | { kind: "calendar-move"; item: Movable; to: string }
    | { kind: "stop-repeat"; item: Movable }
    | null
  >(null);
  // How an Event repeats, as the Repeat menu says it (issue #53).
  const seriesOf = (item: Movable): { rule: string | null; firstDay: LocalDate | null } | null =>
    item.kind === "nexo" ? (item.event.series ?? null) : item.event.allDay ? null : (item.event.series ?? null);
  const dayOf = ({ kind, event }: Movable): LocalDate =>
    kind === "nexo" ? event.day : event.allDay ? event.day : wallClockAt(Date.parse(event.start), ownZone()).day;
  // The presets' words are for the day an Event first happens on.
  const repeatDay = (item: Movable) => seriesOf(item)?.firstDay ?? dayOf(item);
  const repeatNow = (item: Movable): "none" | "preset" | "custom" | "unknown" => {
    const series = seriesOf(item);
    if (series === null) {
      return "none";
    }
    if (series.rule === null) {
      return "unknown";
    }
    const preset = repeatOf(series.rule, repeatDay(item));
    return preset !== "custom" ? "preset" : customOf(series.rule, repeatDay(item)) === null ? "unknown" : "custom";
  };
  const chooseRepeat = (item: Movable, repeat: RepeatChoice) => {
    setRepeating(null);
    if (ruleOfChoice(repeat, repeatDay(item)) === (seriesOf(item)?.rule ?? null)) {
      return;
    }
    if (repeat === "none") {
      // Stopping a repeat keeps only the first occurrence.
      setPending({ kind: "stop-repeat", item });
    } else if (item.kind === "nexo") {
      calendarEvents.setRepeat(item.event.id, repeat);
    } else {
      calendars.setGoogleRepeat(item.event, repeat, false);
    }
  };
  const applyScope = (scope: Scope) => {
    if (scoping === null) {
      return;
    }
    const { item, change } = scoping;
    if (item.kind === "nexo") {
      if (change.kind === "move") {
        calendarEvents.reschedule(item.event.id, change.times, scope);
      } else if (change.kind === "rename") {
        calendarEvents.rename(item.event.id, change.title, scope);
      } else {
        calendarEvents.remove(item.event.id, scope);
      }
    } else if (change.kind === "move") {
      calendars.moveGoogleEvent(item.event, change.times, scope);
    } else if (change.kind === "rename") {
      calendars.renameGoogleEvent(item.event, change.title, scope);
    } else {
      calendars.deleteGoogleEvent(item.event, scope);
    }
    setScoping(null);
  };
  const scopeMessage = ({ item, change }: NonNullable<typeof scoping>) =>
    change.kind === "move"
      ? `Move “${item.event.title}”:`
      : change.kind === "rename"
        ? `Rename “${item.event.title}” to “${change.title.trim()}”:`
        : item.kind === "google"
          ? `Delete “${item.event.title}” from Google · ${nameOf(item.event.calendarId)}:`
          : `Delete “${item.event.title}”:`;
  // A rule nexo cannot read cannot be worked out again for other days, so all of its occurrences only change time.
  const onlyThis = (change: NonNullable<typeof scoping>) =>
    change.change.kind === "move" && change.change.times.day !== dayOf(change.item) && repeatNow(change.item) === "unknown";
  const nameOf = (calendarId: string) =>
    calendars.calendars?.find((calendar) => calendar.id === calendarId)?.name ?? "Google";
  const placeOf = (calendarId: string) =>
    calendarId === NEXO_CALENDAR_ID ? "nexo" : `Google · ${nameOf(calendarId)}`;
  const longDay = (day: LocalDate) => format(day, { weekday: "long", day: "numeric", month: "long" });
  const pendingMessage = (change: NonNullable<typeof pending>) =>
    change.kind === "google-delete"
      ? `Delete “${change.event.title}” from Google · ${nameOf(change.event.calendarId)}?`
      : change.kind === "stop-repeat"
        ? `Stop “${change.item.event.title}” repeating? Only its first occurrence, on ${longDay(repeatDay(change.item))}, stays.`
        : `Move “${change.item.event.title}”${seriesOf(change.item) === null ? "" : " and all its occurrences"} from ${placeOf(calendarOf(change.item))} to ${placeOf(change.to)}?`;
  const confirmPending = () => {
    if (pending?.kind === "google-delete") {
      calendars.deleteGoogleEvent(pending.event);
    } else if (pending?.kind === "stop-repeat") {
      const { item } = pending;
      if (item.kind === "nexo") {
        calendarEvents.setRepeat(item.event.id, "none");
      } else {
        calendars.setGoogleRepeat(item.event, "none", true);
      }
    } else if (pending?.kind === "calendar-move") {
      const { item, to } = pending;
      calendars.moveToCalendar(item.event, to).then((moved) => {
        if (moved !== null && item.kind === "nexo") {
          calendarEvents.forget(item.event.id);
        }
        if (moved?.kind === "nexo") {
          // A repeating Event's other occurrences come with the next read.
          if (moved.event.series === undefined) {
            calendarEvents.adopt(moved.event);
          } else {
            calendarEvents.reload();
          }
        }
      });
    }
    setPending(null);
  };
  useEffect(() => {
    if (pending === null && scoping === null && repeating === null) {
      return;
    }
    const cancel = (key: KeyboardEvent) => {
      if (key.key === "Escape") {
        setPending(null);
        setScoping(null);
        setRepeating(null);
      }
    };
    document.addEventListener("keydown", cancel);
    return () => document.removeEventListener("keydown", cancel);
  }, [pending, scoping, repeating]);
  // A new Event drawn on the grid, waiting for its title before it is saved.
  const [draft, setDraft] = useState<(EventTimes & { title: string }) | null>(null);
  // The Calendar the new Event goes to: the Default calendar unless the owner picks another for it.
  const [draftCalendar, setDraftCalendar] = useState<string>(NEXO_CALENDAR_ID);
  // How the new Event repeats.
  const [draftRepeat, setDraftRepeat] = useState<RepeatChoice>("none");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const { drag, pressHours, pressEvent, pressTask } = useEventDrag({
    onDraw: (times) => {
      setDraft({ title: "", ...times });
      setDraftCalendar(calendars.defaultTarget.id);
      setDraftRepeat("none");
      setRenamingId(DRAFT_ID);
    },
    // The new Event, moved before it is named, is not saved until it is.
    onReschedule: (id, times) => {
      if (id === DRAFT_ID) {
        setDraft((current) => current && { ...current, ...times });
        return;
      }
      const own = calendarEvents.events.find((other) => other.id === id);
      // Not one of nexo's: a Google Event the owner organises, which Google must be told about.
      const outside = own === undefined ? calendars.events.find((other) => other.id === id && !other.allDay) : undefined;
      const item: Movable | null =
        own !== undefined ? { kind: "nexo", event: own } : outside !== undefined ? { kind: "google", event: outside } : null;
      if (item === null) {
        return;
      }
      if (seriesOf(item) !== null) {
        // An occurrence of a repeating Event: this one, or all of them?
        setScoping({ item, change: { kind: "move", times } });
      } else if (item.kind === "nexo") {
        calendarEvents.reschedule(id, times);
      } else {
        calendars.moveGoogleEvent(item.event, times);
      }
    },
    onPlanTask: calendarTasks.plan,
  });

  const stopRenaming = () => {
    setDraft(null);
    setRenamingId(null);
  };
  const saveTitle = (event: CalendarEvent, title: string) => {
    if (event.id === DRAFT_ID) {
      const times = { day: event.day, start: event.start, end: event.end };
      if (draftTargets.some((calendar) => calendar.id === draftCalendar && calendar.kind === "account")) {
        calendars.addGoogleEvent(draftCalendar, title, times, draftRepeat);
      } else {
        calendarEvents.add(title, times, draftRepeat);
      }
    } else if (title.trim() !== event.title && title.trim() !== "") {
      if (event.series !== undefined) {
        setScoping({ item: { kind: "nexo", event }, change: { kind: "rename", title } });
      } else {
        calendarEvents.rename(event.id, title);
      }
    }
    stopRenaming();
  };
  // Where a new Event can go: nexo's own, then the Google calendars that can take it.
  const draftTargets: PickableCalendar[] = [
    // nexo's own only while it is switched on, or the new Event would vanish once saved.
    ...(calendars.calendars ?? []).filter(
      (calendar): calendar is NexoCalendar => calendar.kind === "nexo" && nexoShown,
    ),
    ...googleTargets(calendars.calendars ?? []),
  ];
  // Where an Event can be moved: nexo's own (even while switched off), then the Google calendars that can take it.
  const moveTargets: PickableCalendar[] = [
    ...(calendars.calendars ?? []).filter((calendar): calendar is NexoCalendar => calendar.kind === "nexo"),
    ...googleTargets(calendars.calendars ?? []),
  ];
  const outsideEvent = (id: string) => calendars.events.find((other) => other.id === id && !other.allDay);
  const draftColour =
    draftTargets.find((calendar) => calendar.id === draftCalendar)?.colour ?? nexoColour;
  const isPast = ({ day, end }: { day: LocalDate; end: string }) =>
    today !== null &&
    now !== null &&
    (day < today || (day === today && toMinutes(end) <= now));
  const held = heldTaskPlan(drag);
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
    heldTimes(drag);
  // An occurrence moved and waiting for "This event" or "All events" shows where it would land.
  const scopedMove =
    scoping?.change.kind === "move" ? { id: scoping.item.event.id, times: scoping.change.times } : null;
  const outsideSpans = days
    .flatMap((day) => outsideSpansOfDay(day, calendars.events, calendars.isShown, zone))
    .map((span) => (heldSpan?.id === span.id ? { ...span, ...heldSpan.times } : span))
    .map((span) => (scopedMove?.id === span.id ? { ...span, ...scopedMove.times } : span));
  const ownEvents = calendarEvents.events.map((event) =>
    scopedMove?.id === event.id ? { ...event, ...scopedMove.times } : event,
  );
  // The Event whose change waits for the owner's choice or confirmation, drawn pencilled in.
  const pendingId =
    scoping !== null
      ? scoping.item.event.id
      : pending?.kind === "google-delete"
        ? pending.event.id
        : pending !== null
          ? pending.item.event.id
          : null;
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

      {draft !== null && renamingId === DRAFT_ID && (
        <div
          role="group"
          aria-label="Where the new Event goes and how it repeats"
          className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          {draftTargets.length > 1 ? (
            <>
              <span>Enter adds it to</span>
              <CalendarPicker
                label="Calendar of the new Event"
                value={draftCalendar}
                options={draftTargets}
                keepsTitle
                onChoose={(id) => {
                  setDraftCalendar(id);
                  // Back to the title, so Enter saves it there.
                  document.querySelector<HTMLInputElement>("[data-event-title]")?.focus();
                }}
              />
              {draftCalendar !== NEXO_CALENDAR_ID && <span>in Google</span>}
            </>
          ) : (
            <span>Enter adds it</span>
          )}
          <span aria-hidden="true">·</span>
          <RepeatPicker
            label="How the new Event repeats"
            rule={ruleOfChoice(draftRepeat, draft.day)}
            day={draft.day}
            keepsTitle
            onChoose={(repeat) => {
              setDraftRepeat(repeat);
              document.querySelector<HTMLInputElement>("[data-event-title]")?.focus();
            }}
          />
        </div>
      )}

      {scoping !== null && pending === null && (
        <div
          role="group"
          aria-label="Change this event or all of its occurrences"
          className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          <span>{scopeMessage(scoping)}</span>
          <button
            type="button"
            autoFocus
            className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => applyScope("this")}
          >
            This event
          </button>
          {onlyThis(scoping) ? (
            <span>Its repeat came from Google and keeps its days, so only this one can move to another day.</span>
          ) : (
            <button
              type="button"
              className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => applyScope("all")}
            >
              All events
            </button>
          )}
          <button
            type="button"
            className="rounded italic hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setScoping(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {repeating !== null && pending === null && scoping === null && (
        <div
          role="group"
          aria-label="How an Event repeats"
          className="relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          <span>“{repeating.event.title}”</span>
          <RepeatPicker
            label="How it repeats"
            rule={seriesOf(repeating)?.rule ?? null}
            repeats={seriesOf(repeating) !== null}
            day={repeatDay(repeating)}
            onChoose={(repeat) => chooseRepeat(repeating, repeat)}
          />
          {seriesOf(repeating) !== null && <span>for all its occurrences</span>}
          <button
            type="button"
            className="rounded italic hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setRepeating(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {pending !== null && (
        <div
          role="group"
          aria-label="Confirm the change"
          className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          <span>{pendingMessage(pending)}</span>
          <button
            type="button"
            autoFocus
            className="rounded text-link italic hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={confirmPending}
          >
            {pending.kind === "google-delete" ? "Delete in Google" : pending.kind === "stop-repeat" ? "Stop repeating" : "Move it"}
          </button>
          <button
            type="button"
            className="rounded italic hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setPending(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {moving !== null && pending === null && (
        <div
          role="group"
          aria-label="Move an Event to another calendar"
          className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-sm text-muted-foreground italic"
        >
          <span>
            Move “{moving.event.title}”{seriesOf(moving) !== null && " and all its occurrences"} to
          </span>
          <CalendarPicker
            label="New calendar"
            value={calendarOf(moving)}
            options={moveTargets}
            onChoose={(id) => {
              if (id !== calendarOf(moving)) {
                setPending({ kind: "calendar-move", item: moving, to: id });
              }
              setMoving(null);
            }}
          />
          <button
            type="button"
            className="rounded italic hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setMoving(null)}
          >
            Cancel
          </button>
        </div>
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
                  tasks={tasksOfDay(day, calendarTasks.tasks, held).strip}
                  leaving={leavingStrip(day, calendarTasks.tasks, held)}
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
                const own = eventsOfDay(day, nexoShown ? ownEvents : [], drag, draft);
                const outside = outsideSpans.filter((span) => span.day === day);
                const timedTasks = tasksOfDay(day, calendarTasks.tasks, held).hours;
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
                      canDraw && "cursor-crosshair",
                    )}
                    onPointerDown={(pointer) => {
                      // Only a press on the empty hours draws; Events handle their own.
                      // A new Event goes where it can be seen: with nexo's own switched off, only to Google.
                      if (canDraw && pointer.target === pointer.currentTarget) {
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
                      pendingId={pendingId}
                      onPress={pressEvent}
                      onDelete={(span) => {
                        const outside = outsideEvent(span.id);
                        if (outside === undefined) {
                          return;
                        }
                        // For a repeating Event, choosing this one or all of them is the confirmation.
                        if (!outside.allDay && outside.series !== undefined) {
                          setScoping({ item: { kind: "google", event: outside }, change: { kind: "delete" } });
                        } else {
                          setPending({ kind: "google-delete", event: outside });
                        }
                      }}
                      onRepeat={(span) => {
                        const outside = outsideEvent(span.id);
                        if (outside !== undefined) {
                          setRepeating({ kind: "google", event: outside });
                        }
                      }}
                      onMove={
                        moveTargets.length > 1
                          ? (span) => {
                              const outside = outsideEvent(span.id);
                              if (outside !== undefined) {
                                setMoving({ kind: "google", event: outside });
                              }
                            }
                          : undefined
                      }
                      renamingId={renamingId}
                      onRename={(span) => setRenamingId(span.id)}
                      onStopRenaming={stopRenaming}
                      onTitle={(span, title) => {
                        const outside = outsideEvent(span.id);
                        if (outside !== undefined && !outside.allDay && outside.series !== undefined) {
                          if (title.trim() !== "" && title.trim() !== outside.title) {
                            setScoping({ item: { kind: "google", event: outside }, change: { kind: "rename", title } });
                          }
                        } else if (outside !== undefined) {
                          calendars.renameGoogleEvent(outside, title);
                        }
                        stopRenaming();
                      }}
                    />
                    <DayEvents
                      events={own}
                      colour={nexoColour}
                      draftColour={draftColour}
                      placed={placed}
                      hourPx={HOUR_PX}
                      heldId={heldId(drag)}
                      pendingId={pendingId}
                      renamingId={renamingId}
                      isPast={isPast}
                      onPress={pressEvent}
                      onRename={(event) => setRenamingId(event.id)}
                      onStopRenaming={stopRenaming}
                      onTitle={saveTitle}
                      onMove={
                        moveTargets.length > 1 ? (event) => setMoving({ kind: "nexo", event }) : undefined
                      }
                      onDraftTyped={(title) =>
                        setDraft((current) => current && { ...current, title })
                      }
                      onDelete={(event) =>
                        event.series !== undefined
                          ? setScoping({ item: { kind: "nexo", event }, change: { kind: "delete" } })
                          : calendarEvents.remove(event.id)
                      }
                      onRepeat={(event) => setRepeating({ kind: "nexo", event })}
                    />
                    <DayTasks
                      tasks={timedTasks}
                      placed={placed}
                      hourPx={HOUR_PX}
                      isPast={(task) => isPast({ day: task.plannedDay, end: task.plannedTime.end })}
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
    ]).then(([own, calendars, outside]) => {
      if (!current) {
        return;
      }
      const isShown = (id: string) => {
        const calendar = calendars.find((other) => other.id === id);
        return calendar === undefined ? id === NEXO_CALENDAR_ID : isVisible(calendar);
      };
      setShown({
        day: today,
        agenda: dayAgenda(today, own, outside, isShown, ownZone()),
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
