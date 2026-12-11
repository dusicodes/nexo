"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { CALENDAR_COLOURS, NEXO_COLOUR, nextColour, type CalendarColour } from "@/calendar/colours";
import { toMinutes, type Placement, type WallClockTime } from "@/calendar/times";
import { spansOnDays } from "@/calendar/zones";
import type { AccountCalendar, OwnerCalendar, SubscriptionCalendar, ExternalEvent } from "@/calendars/calendars";
import type { LocalDate } from "@/tasks/local-date";
import { CalendarAccounts, OUTCOME } from "./calendar-accounts";
import type { SubscribeProblem, useCalendars } from "./use-calendars";
import { useConnectOutcome } from "./use-connect-outcome";

/**
 * Calendars from outside nexo (issues #43, #44): the Calendar list that
 * switches each Calendar on or off, recolours it, and opens the editors for
 * Subscriptions and Google accounts, and their Events, which are read-only:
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

/** What hovering an outside Event says: its Calendar, where it is from, and that it can't be moved. */
function aboutEvent(calendars: OwnerCalendar[] | null, id: string): string {
  const calendar = calendarOf(calendars, id);
  const from = calendar?.kind === "account" ? `from ${calendar.account}` : "from a calendar link";
  return `${calendar?.name ?? ""} · ${from}, read-only`;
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
}: {
  spans: OutsideSpan[];
  placed: Map<string, Placement>;
  hourPx: number;
  calendars: OwnerCalendar[] | null;
  isPast: (span: OutsideSpan) => boolean;
}) {
  return spans.map((span) => {
    const { column, columns } = placed.get(span.id) ?? { column: 0, columns: 1 };
    const top = (toMinutes(span.start) / 60) * hourPx;
    const height = Math.max(((toMinutes(span.end) - toMinutes(span.start)) / 60) * hourPx, 18) - 2;
    const time = `${span.start}–${span.end}`;
    const name = nameOf(calendars, span.calendarId);
    return (
      <div
        key={span.id}
        role="group"
        aria-label={`${span.title}, ${time}, from ${name}`}
        title={aboutEvent(calendars, span.calendarId)}
        data-calendar-colour={colourOf(calendars, span.calendarId)}
        className={cn(
          "calendar-wash absolute overflow-hidden rounded-lg px-[7px] py-[3px] text-[12.5px] leading-[1.3] text-foreground",
          isPast(span) && "opacity-55",
        )}
        style={{
          top,
          height,
          left: `calc(${column} * 100% / ${columns} + 2px)`,
          width: `calc(100% / ${columns} - 4px)`,
        }}
      >
        <span className="block truncate">{span.title}</span>
        {height > 34 && (
          <span className="block truncate font-serif text-[11.5px] italic tabular-nums">
            {time}
            {span.location !== null && ` · ${span.location}`}
          </span>
        )}
      </div>
    );
  });
}

/**
 * The Calendar list: a chip per Calendar, nexo's own first, whose name
 * switches it on or off and whose dot opens its colour swatches, a quiet note
 * for any shown Calendar that could not be fetched, and the Subscriptions and
 * Google accounts editors behind their own buttons.
 */
export function CalendarList({ calendars }: { calendars: Calendars }) {
  const outcome = useConnectOutcome();
  const [chosen, setEditing] = useState<"links" | "accounts" | null | undefined>(undefined);
  // Coming back from Google, the accounts are open until the owner chooses otherwise.
  const editing = chosen === undefined ? (outcome === null ? null : "accounts") : chosen;
  /** The Calendar whose swatches are open. */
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
        .filter((calendar) => calendar.reconnect && calendar.shown)
        .map((calendar) => `Google stopped letting nexo into ${calendar.account}; connect it again.`),
    ),
    ...accountCalendars.filter((calendar) => calendar.failing && !calendar.reconnect && calendar.shown).map(staleNote),
    ...subscriptions.filter((calendar) => calendar.failing && calendar.shown).map(staleNote),
  ];
  return (
    <div className="mt-5">
      <div role="group" aria-label="Calendars" className="flex flex-wrap items-center gap-2">
        {calendars.calendars.map((calendar) => (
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
              title={calendar.kind === "account" ? calendar.account : undefined}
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
        ))}
        <EditorButton open={editing === "links"} onToggle={(open) => setEditing(open ? "links" : null)}>
          {subscriptions.length === 0 ? "Add a calendar link" : "Calendar links"}
        </EditorButton>
        <EditorButton open={editing === "accounts"} onToggle={(open) => setEditing(open ? "accounts" : null)}>
          {accountCalendars.length === 0 ? "Add a Google account" : "Google accounts"}
        </EditorButton>
      </div>
      {notes.length > 0 && <p className="mt-2 font-serif text-[13px] text-faint italic">{notes.join(" ")}</p>}
      {outcome !== null && (
        <p role="status" className="mt-2 font-serif text-sm text-muted-foreground italic">
          {OUTCOME[outcome]}
        </p>
      )}
      {editing === "accounts" && (
        <CalendarAccounts calendars={accountCalendars} onDisconnect={calendars.disconnect} />
      )}
      {editing === "links" && (
        <Subscriptions
          subscriptions={subscriptions}
          taken={calendars.calendars.map((calendar) => calendar.colour)}
          calendars={calendars}
        />
      )}
    </div>
  );
}

function EditorButton({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className="px-1.5 font-serif text-sm text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onToggle(!open)}
    >
      {open ? "Done" : children}
    </button>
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

function Swatches({
  label,
  chosen,
  onChoose,
}: {
  label: string;
  chosen: CalendarColour;
  onChoose: (colour: CalendarColour) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1.5">
      {CALENDAR_COLOURS.map((colour) => (
        <button
          key={colour}
          type="button"
          role="radio"
          aria-checked={chosen === colour}
          aria-label={colour}
          data-calendar-colour={colour}
          className={cn(
            "size-3.5 rounded-full bg-(--calendar) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            chosen === colour && "ring-[1.5px] ring-foreground ring-offset-2 ring-offset-background",
          )}
          onClick={() => onChoose(colour)}
        />
      ))}
    </div>
  );
}
