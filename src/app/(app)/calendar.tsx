"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import {
  rangeTitle,
  shownDays,
  step,
  type CalendarView,
} from "@/calendar/days";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import { useLocalDate, useMinuteOfDay } from "./clock";

/** Height of one hour in the grid. */
const HOUR_PX = 44;
/** The grid opens scrolled to this hour, or to an hour and a half before now if that is later. */
const OPENING_HOUR = 7;

const format = (day: LocalDate, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, options).format(startOfLocalDate(day));

/**
 * The Calendar as the Focus (GLOSSARY.md): Week or Day view of an hour grid,
 * with a strip on top of each day for what has no time. Events and timed
 * Tasks arrive in later slices of spec #39; this slice draws the days, the
 * hours and the current time.
 */
export function Calendar() {
  const today = useLocalDate();
  const now = useMinuteOfDay();
  const [view, setView] = useState<CalendarView>("week");
  // The day the view is built around; null follows today, even past midnight.
  const [anchor, setAnchor] = useState<LocalDate | null>(null);
  const hourScroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  useEffect(() => {
    if (scrolled.current || now === null || hourScroller.current === null) {
      return;
    }
    scrolled.current = true;
    hourScroller.current.scrollTop =
      (Math.max(OPENING_HOUR * 60, now - 90) / 60) * HOUR_PX;
  }, [now]);

  if (today === null) {
    return null;
  }

  const days = shownDays(view, anchor ?? today);
  const title = rangeTitle(days);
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

      <section aria-label={title} className="mt-9 overflow-x-auto pb-2">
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
              // Untimed Tasks and all-day Events will sit here (#42, #43).
              <div
                key={day}
                className="min-h-[30px] border-b border-l border-border"
              />
            ))}
          </div>

          <div
            ref={hourScroller}
            className="max-h-[calc(100dvh-21rem)] min-h-80 overflow-y-auto"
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
              {days.map((day) => (
                <div
                  key={day}
                  className="relative border-l border-border"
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
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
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

/** The Calendar as a Panel: what is next today. No Events exist until #41. */
export function CalendarSummary() {
  const today = useLocalDate();
  if (today === null) {
    return null;
  }
  return (
    <>
      <p className="font-serif text-sm text-muted-foreground italic">
        Nothing on your Calendar today
      </p>
      <p className="mt-2 font-serif text-[13px] text-faint italic">
        {format(today, { weekday: "long", day: "numeric", month: "long" })}
      </p>
    </>
  );
}
