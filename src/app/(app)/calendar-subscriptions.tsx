"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { NEXO_COLOUR, nextColour, type CalendarColour } from "@/calendar/colours";
import { isVisible } from "@/calendar/visibility";
import { toMinutes, type Placement, type WallClockTime } from "@/calendar/times";
import { spansOnDays, wallClockAt } from "@/calendar/zones";
import type { CalendarEvent } from "@/events/events";
import type { AccountCalendar, OwnerCalendar, SubscriptionCalendar, ExternalEvent } from "@/calendars/calendars";
import type { LocalDate } from "@/tasks/local-date";
import { AccountChip, CONNECT_URL, OUTCOME } from "./calendar-accounts";
import { DefaultCalendarChoice } from "./calendar-default";
import { MoveButton, RepeatButton, RepeatMark, TitleInput } from "./calendar-events";
import { Swatches } from "./swatches";
import type { SubscribeProblem, useCalendars } from "./use-calendars";
import { useConnectOutcome } from "./use-connect-outcome";

/**
 * Calendars from outside nexo (issues #43, #44): the Calendar list that
 * switches Calendars on or off, recolours them, and edits Subscriptions
 * (Google accounts have their own chips, calendar-accounts.tsx), and their Events, which are read-only:
 * all-day ones in the day's top strip, timed ones in the hours at the owner's
 * local time.
 */

type Calendars = ReturnType<typeof useCalendars>;

/** A timed outside Event's part on one day, as the hours show it. */
export type OutsideSpan = {
  id: string;
  title: string;
  location: string | null;
  calendarId: string;
  day: LocalDate;
  start: WallClockTime;
  end: WallClockTime;
  /** True when nexo may move or delete the Event in Google (GLOSSARY.md, Event) and this span is all of it. */
  editable: boolean;
  /** True for an occurrence of a repeating Event. */
  repeats: boolean;
};

/** The shown outside Calendars' timed Events on `day`, in `zone`'s wall-clock time. */
export function outsideSpansOfDay(
  day: LocalDate,
  events: ExternalEvent[],
  isShown: (calendarId: string) => boolean,
  zone: string,
): OutsideSpan[] {
  return events.flatMap((event) =>
    event.allDay || !isShown(event.calendarId)
      ? []
      : spansOnDays(event.start, event.end, [day], zone).map((span) => ({
          id: event.id,
          title: event.title,
          location: event.location,
          calendarId: event.calendarId,
          ...span,
          // Only an Event that starts and ends on one day can be moved as a whole.
          editable:
            event.editable === true &&
            wallClockAt(Date.parse(event.start), zone).day === wallClockAt(Date.parse(event.end), zone).day,
          repeats: event.series !== undefined,
        })),
  );
}

const SOURCE: Record<OwnerCalendar["kind"], string> = {
  nexo: "your own",
  account: "Google",
  subscription: "calendar link",
};

const calendarOf = (calendars: OwnerCalendar[] | null, id: string) =>
  calendars?.find((calendar) => calendar.id === id);

const colourOf = (calendars: OwnerCalendar[] | null, id: string): CalendarColour =>
  calendarOf(calendars, id)?.colour ?? NEXO_COLOUR;

const nameOf = (calendars: OwnerCalendar[] | null, id: string) => calendarOf(calendars, id)?.name ?? "";

/** What hovering an outside Event says: its Calendar, where it is from, and whether nexo can change it. */
function aboutEvent(calendars: OwnerCalendar[] | null, id: string, editable = false): string {
  const calendar = calendarOf(calendars, id);
  const from = calendar?.kind === "account" ? `from ${calendar.account}` : "from a calendar link";
  return `${calendar?.name ?? ""} · ${from}, ${editable ? "drag to move it, double-click to rename it" : "read-only"}`;
}

/** The shown outside Calendars' all-day Events on `day`, for its top strip. */
export function AllDayEvents({
  day,
  calendars,
}: {
  day: LocalDate;
  calendars: Calendars;
}) {
  const events = calendars.events.filter(
    (event) =>
      event.allDay && calendars.isShown(event.calendarId) && event.day <= day && day <= event.lastDay,
  );
  if (events.length === 0) {
    return null;
  }
  return (
    <ul className="flex flex-col gap-[3px] p-[3px]">
      {events.map((event) => (
        <li
          key={event.id}
          data-calendar-colour={colourOf(calendars.calendars, event.calendarId)}
          title={aboutEvent(calendars.calendars, event.calendarId)}
          className="calendar-wash truncate rounded-[7px] px-[7px] py-[3px] text-[12.5px] text-foreground"
        >
          {event.title}
        </li>
      ))}
    </ul>
  );
}

/** One day's timed outside Events in its hours, placed beside nexo's own. Read-only. */
export function OutsideDayEvents({
  spans,
  placed,
  hourPx,
  calendars,
  isPast,
  heldId,
  pendingId,
  onPress,
  onDelete,
  onMove,
  onRepeat,
  renamingId,
  onRename,
  onTitle,
  onStopRenaming,
}: {
  spans: OutsideSpan[];
  placed: Map<string, Placement>;
  hourPx: number;
  calendars: OwnerCalendar[] | null;
  isPast: (span: OutsideSpan) => boolean;
  /** The Event being dragged, which floats above the rest. */
  heldId: string | null;
  /** The Event whose change waits for the owner to confirm it in Google; drawn pencilled in. */
  pendingId: string | null;
  /** A press on an Event nexo may change: its bottom edge resizes it, anywhere else moves it. */
  onPress: (event: React.PointerEvent, calendarEvent: CalendarEvent, edge: boolean) => void;
  onDelete: (span: OutsideSpan) => void;
  /** Starts moving an Event to another Calendar; absent when there is nowhere else for it to go. */
  onMove?: (span: OutsideSpan) => void;
  /** Opens the Repeat menu for an Event nexo may change. */
  onRepeat: (span: OutsideSpan) => void;
  /** The Event whose title is being changed. */
  renamingId: string | null;
  onRename: (span: OutsideSpan) => void;
  onTitle: (span: OutsideSpan, title: string) => void;
  onStopRenaming: () => void;
}) {
  return spans.map((span) => {
    const { column, columns } = placed.get(span.id) ?? { column: 0, columns: 1 };
    const top = (toMinutes(span.start) / 60) * hourPx;
    const height = Math.max(((toMinutes(span.end) - toMinutes(span.start)) / 60) * hourPx, 18) - 2;
    const time = `${span.start}–${span.end}`;
    const name = nameOf(calendars, span.calendarId);
    const asEvent: CalendarEvent = { id: span.id, title: span.title, day: span.day, start: span.start, end: span.end };
    return (
      <div
        key={span.id}
        role="group"
        aria-label={`${span.title}, ${time}${span.repeats ? ", repeats" : ""}, from ${name}`}
        title={aboutEvent(calendars, span.calendarId, span.editable === true)}
        data-calendar-colour={colourOf(calendars, span.calendarId)}
        tabIndex={span.editable ? 0 : undefined}
        className={cn(
          "group/event calendar-wash absolute overflow-hidden rounded-lg px-[7px] py-[3px] text-[12.5px] leading-[1.3] text-foreground",
          span.editable && "cursor-grab touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          heldId === span.id && "z-20 cursor-grabbing shadow-[0_10px_26px_var(--panel-shadow)]",
          heldId !== span.id && isPast(span) && "opacity-55",
          pendingId === span.id && "opacity-70 outline-1 outline-dashed outline-foreground",
        )}
        onPointerDown={(pointer) => {
          if (span.editable && !(pointer.target as HTMLElement).closest("button, input")) {
            onPress(pointer, asEvent, false);
          }
        }}
        onDoubleClick={() => span.editable && onRename(span)}
        onKeyDown={(key) => {
          if (!span.editable || key.target !== key.currentTarget) {
            return;
          }
          if (key.key === "Enter") {
            key.preventDefault();
            onRename(span);
          } else if (key.key === "Delete" || key.key === "Backspace") {
            key.preventDefault();
            onDelete(span);
          }
        }}
        style={{
          top,
          height,
          left: `calc(${column} * 100% / ${columns} + 2px)`,
          width: `calc(100% / ${columns} - 4px)`,
        }}
      >
        {renamingId === span.id ? (
          <TitleInput
            title={span.title}
            onDone={(title) => onTitle(span, title)}
            onCancel={onStopRenaming}
            selectOnFocus
          />
        ) : (
          <span className="block truncate">{span.title}</span>
        )}
        {height > 34 && (
          <span className="block truncate font-serif text-[11.5px] italic tabular-nums">
            {time}
            {span.repeats && <RepeatMark />}
            {span.location !== null && ` · ${span.location}`}
          </span>
        )}
        {span.editable && renamingId !== span.id && (
          <>
            {onMove !== undefined && <MoveButton title={span.title} onClick={() => onMove(span)} />}
            <RepeatButton title={span.title} beside={onMove !== undefined} onClick={() => onRepeat(span)} />
            <button
              type="button"
              aria-label={`Delete ${span.title} from Google`}
              className="absolute top-px right-[5px] text-sm text-foreground opacity-0 transition-opacity group-hover/event:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:outline-none"
              onClick={() => onDelete(span)}
            >
              ×
            </button>
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-[7px] cursor-ns-resize"
              onPointerDown={(pointer) => onPress(pointer, asEvent, true)}
            />
          </>
        )}
      </div>
    );
  });
}

/**
 * The Calendar list: a chip each for nexo's own Calendar and every
 * Subscription, whose name switches it on or off and whose dot opens its colour
 * swatches, and one chip per Google account; a quiet note for any shown
 * Calendar that could not be fetched, the way to add a Google account, and the
 * Subscriptions editor behind its own button.
 */
export function CalendarList({ calendars }: { calendars: Calendars }) {
  const outcome = useConnectOutcome();
  const [editing, setEditing] = useState(false);
  /** The Calendar whose swatches, or the account whose menu, is open. */
  const [picking, setPicking] = useState<string | null>(null);
  const pickerChip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picking === null) {
      return;
    }
    // A press anywhere else, or Escape, closes the swatches.
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !pickerChip.current?.contains(event.target as Node)) {
        setPicking(null);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [picking]);
  if (calendars.calendars === null) {
    return <div className="mt-5 min-h-[27px]" />;
  }
  const subscriptions = calendars.calendars.filter(
    (calendar): calendar is SubscriptionCalendar => calendar.kind === "subscription",
  );
  const accountCalendars = calendars.calendars.filter(
    (calendar): calendar is AccountCalendar => calendar.kind === "account",
  );
  const notes = [
    // One note for an account that needs connecting again, however many Calendars it has.
    ...new Set(
      accountCalendars
        .filter((calendar) => calendar.reconnect && isVisible(calendar))
        .map((calendar) => `Google stopped letting nexo into ${calendar.account}; connect it again.`),
    ),
    ...accountCalendars
      .filter((calendar) => calendar.failing && !calendar.reconnect && isVisible(calendar))
      .map(staleNote),
    ...subscriptions.filter((calendar) => calendar.failing && calendar.shown).map(staleNote),
  ];
  const accountIds = [...new Set(accountCalendars.map((calendar) => calendar.accountId))];
  const chip = (calendar: OwnerCalendar) => (
    <div
      key={calendar.id}
      ref={picking === calendar.id ? pickerChip : undefined}
      data-calendar-colour={calendar.colour}
      className="relative inline-flex items-center"
    >
      <button
        type="button"
        aria-label={`Colour of ${calendar.name}`}
        aria-expanded={picking === calendar.id}
        title="Change colour"
        className="group/dot -mr-1 rounded-full p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setPicking((open) => (open === calendar.id ? null : calendar.id))}
      >
        <span
          aria-hidden="true"
          className={cn(
            "block size-2 rounded-full border-[1.5px] border-(--calendar) transition-transform group-hover/dot:scale-150",
            (calendar.shown || picking === calendar.id) && "bg-(--calendar)",
            picking === calendar.id && "scale-150",
          )}
        />
      </button>
      <button
        type="button"
        aria-pressed={calendar.shown}
        className={cn(
          "inline-flex items-center gap-[7px] rounded-full py-1 pr-2 pl-1 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          calendar.shown ? "text-foreground" : "text-faint",
        )}
        onClick={() => calendars.setShown(calendar.id, !calendar.shown)}
      >
        {calendar.name}
        <span className="font-serif text-xs text-faint italic">{SOURCE[calendar.kind]}</span>
      </button>
      {picking === calendar.id && (
        <div className="absolute top-full left-0 z-30 mt-1 rounded-full border border-border bg-background px-2.5 py-2 shadow-[0_10px_26px_var(--panel-shadow)]">
          <Swatches
            label={`Colour of ${calendar.name}`}
            chosen={calendar.colour}
            onChoose={(colour) => {
              calendars.recolour(calendar.id, colour);
              setPicking(null);
            }}
          />
        </div>
      )}
    </div>
  );
  return (
    <div className="relative mt-5">
      <div role="group" aria-label="Calendars" className="flex flex-wrap items-center gap-2">
        {calendars.calendars.filter((calendar) => calendar.kind === "nexo").map(chip)}
        {accountIds.map((accountId) => (
          <AccountChip
            key={accountId}
            calendars={accountCalendars.filter((calendar) => calendar.accountId === accountId)}
            actions={calendars}
            open={picking === accountId}
            menuRef={picking === accountId ? pickerChip : undefined}
            onToggleMenu={() => setPicking((open) => (open === accountId ? null : accountId))}
          />
        ))}
        {subscriptions.map(chip)}
        <button
          type="button"
          aria-expanded={editing}
          className="px-1.5 font-serif text-sm text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setEditing((open) => !open)}
        >
          {editing ? "Done" : subscriptions.length === 0 ? "Add a calendar link" : "Calendar links"}
        </button>
        <a
          href={CONNECT_URL}
          title="nexo reads its calendars, and adds Events to them if you allow it"
          className="px-1.5 font-serif text-sm text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Add a Google account
        </a>
      </div>
      <DefaultCalendarChoice calendars={calendars} />
      {notes.length > 0 && <p className="mt-2 font-serif text-[13px] text-faint italic">{notes.join(" ")}</p>}
      {outcome !== null && (
        <p role="status" className="mt-2 font-serif text-sm text-muted-foreground italic">
          {OUTCOME[outcome]}
        </p>
      )}
      {editing && (
        <Subscriptions
          subscriptions={subscriptions}
          taken={calendars.calendars.map((calendar) => calendar.colour)}
          calendars={calendars}
        />
      )}
    </div>
  );
}

function staleNote(calendar: SubscriptionCalendar | AccountCalendar): string {
  if (calendar.fetchedAt === null) {
    return `Couldn't reach ${calendar.name}.`;
  }
  const when = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(calendar.fetchedAt));
  return `Couldn't reach ${calendar.name}; showing it as it was at ${when}.`;
}

const FAILURE: Record<SubscribeProblem, string> = {
  "not-a-link": "That isn't a web link. Paste one starting with https:// or webcal://.",
  unreachable: "Couldn't reach that link. Check it, or try again in a moment.",
  "not-a-calendar": "That link doesn't give a calendar. Look for an iCal or .ics link.",
  failed: "Couldn't add that calendar. Try again.",
};

const fieldClass =
  "min-w-0 border-b border-border bg-transparent py-1 text-sm outline-none placeholder:font-serif placeholder:text-muted-foreground placeholder:italic focus-visible:border-foreground";

/** Rename, recolour and remove each Subscription, and add one from a pasted link. */
function Subscriptions({
  subscriptions,
  taken,
  calendars,
}: {
  subscriptions: SubscriptionCalendar[];
  taken: CalendarColour[];
  calendars: Calendars;
}) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [colour, setColour] = useState<CalendarColour | null>(null);
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const newColour = colour ?? nextColour(taken);

  const add = async (submit: React.FormEvent) => {
    submit.preventDefault();
    if (url.trim() === "" || adding) {
      return;
    }
    setAdding(true);
    setFailure(null);
    const failed = await calendars.subscribe({ url, name, colour: newColour });
    setAdding(false);
    if (failed === null) {
      setUrl("");
      setName("");
      setColour(null);
    } else {
      setFailure(FAILURE[failed]);
    }
  };

  return (
    <section aria-label="Calendar links" className="mt-4 flex max-w-[640px] flex-col gap-3">
      {subscriptions.map((subscription) => (
        <div key={subscription.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Swatches
            label={`Colour of ${subscription.name}`}
            chosen={subscription.colour}
            onChoose={(chosen) => calendars.recolour(subscription.id, chosen)}
          />
          <input
            // Remounts with the name the list now holds, after a rename or a reload.
            key={subscription.name}
            aria-label={`Name of ${subscription.name}`}
            defaultValue={subscription.name}
            className={cn(fieldClass, "w-44")}
            onBlur={(blur) => calendars.rename(subscription.id, blur.currentTarget.value)}
            onKeyDown={(key) => key.key === "Enter" && key.currentTarget.blur()}
          />
          <span className="min-w-0 flex-1 truncate text-xs text-faint" title={subscription.url}>
            {subscription.url}
          </span>
          <button
            type="button"
            className="font-serif text-sm text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => calendars.remove(subscription.id)}
          >
            Remove
          </button>
        </div>
      ))}
      <form onSubmit={add} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Swatches label="Colour of the new calendar" chosen={newColour} onChoose={setColour} />
        <input
          aria-label="Calendar link"
          placeholder="Paste an iCal link"
          value={url}
          className={cn(fieldClass, "min-w-56 flex-1")}
          onChange={(change) => setUrl(change.currentTarget.value)}
        />
        <input
          aria-label="Name"
          placeholder="Name it"
          value={name}
          className={cn(fieldClass, "w-36")}
          onChange={(change) => setName(change.currentTarget.value)}
        />
        <button
          type="submit"
          disabled={url.trim() === "" || adding}
          className="font-serif text-sm text-link italic transition-colors hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground"
        >
          {adding ? "Reading it…" : "Subscribe"}
        </button>
      </form>
      {failure !== null && (
        <p role="alert" className="font-serif text-sm text-muted-foreground italic">
          {failure}
        </p>
      )}
    </section>
  );
}
