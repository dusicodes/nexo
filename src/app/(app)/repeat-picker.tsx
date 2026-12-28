"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import {
  customOf,
  describeRule,
  isRepeatChoice,
  repeatLabel,
  repeatOf,
  REPEATS,
  ruleOfChoice,
  WEEK,
  weekdayOf,
  type CustomRepeat,
  type RepeatChoice,
  type RepeatRule,
  type Weekday,
} from "@/calendar/repeat";
import type { LocalDate } from "@/tasks/local-date";

/**
 * The Repeat menu (issue #53): the six presets, worded for the day an Event
 * first happens on ("Weekly on Tuesday"), and Custom…, a small form for every
 * n days, weeks, months or years, on chosen weekdays, ending never, on a day or
 * after n times. Built like CalendarPicker, so it can sit beside a new Event's
 * title: with `keepsTitle`, the whole menu is marked `data-keeps-title`, so
 * using it does not end the title it takes the focus from.
 */

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function RepeatPicker({
  label,
  rule,
  repeats = false,
  day,
  onChoose,
  keepsTitle = false,
}: {
  label: string;
  /** How the Event repeats now; null when it does not, or when Google did not say. */
  rule: RepeatRule | null;
  /** True when the Event repeats though its rule is not known (Google did not give it). */
  repeats?: boolean;
  /** The Event's first day, which the presets' words are for. */
  day: LocalDate;
  onChoose: (repeat: RepeatChoice) => void;
  /** True beside a new Event's title, which stays open while a repeat is chosen. */
  keepsTitle?: boolean;
}) {
  const [open, setOpen] = useState<"list" | "custom" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) {
      return;
    }
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(null);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const value = rule === null && repeats ? "custom" : repeatOf(rule, day);
  const choose = (repeat: RepeatChoice) => {
    setOpen(null);
    onChoose(repeat);
  };
  const chosen = rule === null && repeats ? repeatLabel("custom", day) : describeRule(rule, day);
  return (
    // Below sm the menu opens from the left of the bar it sits in (which is relative), so it stays on screen.
    <div ref={root} className="inline-flex sm:relative" data-keeps-title={keepsTitle || undefined}>
      <button
        type="button"
        aria-label={`${label}: ${chosen}`}
        aria-haspopup="listbox"
        aria-expanded={open !== null}
        className={cn(
          "inline-flex max-w-[300px] items-center gap-1.5 rounded border-b-[1.5px] border-foreground pb-px font-sans text-[12.5px] text-foreground not-italic",
          focusRing,
        )}
        onClick={() => setOpen((shown) => (shown === null ? "list" : null))}
      >
        <span className="truncate">{chosen}</span>
        <span aria-hidden="true" className="text-[11px] text-muted-foreground">
          ▾
        </span>
      </button>
      {open === "list" && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute top-full left-0 z-30 mt-1 flex w-[280px] max-w-[calc(100vw-3rem)] flex-col gap-0.5 rounded-2xl border border-border bg-background p-2 shadow-[0_10px_26px_var(--panel-shadow)]"
        >
          {REPEATS.map((repeat) => (
            <button
              key={repeat}
              type="button"
              role="option"
              aria-selected={repeat === value}
              className={cn(
                "w-full min-w-0 truncate rounded-lg px-2 py-1 text-left font-sans text-[12.5px] not-italic hover:bg-muted",
                focusRing,
                repeat === value ? "text-foreground" : "text-muted-foreground",
              )}
              onClick={() => choose(repeat)}
            >
              {repeatLabel(repeat, day)}
            </button>
          ))}
          {value === "custom" && (
            <button
              type="button"
              role="option"
              aria-selected
              className={cn("w-full min-w-0 truncate rounded-lg px-2 py-1 text-left font-sans text-[12.5px] text-foreground not-italic hover:bg-muted", focusRing)}
              onClick={() => setOpen("custom")}
            >
              {chosen}
            </button>
          )}
          <button
            type="button"
            role="option"
            aria-selected={false}
            className={cn(
              "w-full min-w-0 truncate rounded-lg px-2 py-1 text-left font-sans text-[12.5px] text-muted-foreground not-italic hover:bg-muted",
              focusRing,
            )}
            onClick={() => setOpen("custom")}
          >
            Custom…
          </button>
        </div>
      )}
      {open === "custom" && (
        <CustomForm
          start={(rule === null ? null : customOf(rule, day)) ?? fresh(day)}
          day={day}
          onDone={choose}
          onCancel={() => setOpen("list")}
        />
      )}
    </div>
  );
}

/** Where the Custom form starts for an Event that has no custom repeat yet: weekly on its own weekday. */
const fresh = (day: LocalDate): CustomRepeat => ({
  kind: "custom",
  every: 1,
  unit: "week",
  weekdays: [weekdayOf(day)],
  monthly: "date",
  ends: { kind: "never" },
});

const UNITS: CustomRepeat["unit"][] = ["day", "week", "month", "year"];

/** One-letter names of the weekdays, for the week's toggles; the full name is their label. */
const weekdayName = (weekday: Weekday, style: "narrow" | "long") => {
  // 7 December 2026 is a Monday.
  const monday = Date.UTC(2026, 11, 7);
  const date = new Date(monday + WEEK.indexOf(weekday) * 24 * 60 * 60_000);
  return new Intl.DateTimeFormat(undefined, { weekday: style, timeZone: "UTC" }).format(date);
};

/** A choice among a few words, set as nexo's quiet underlined toggles (like Week and Day). */
function Choice({ pressed, onClick, children, label }: { pressed: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      className={cn(
        "rounded border-b-[1.5px] pb-px font-serif text-sm italic transition-colors",
        focusRing,
        pressed ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const fieldClass = cn(
  "rounded border-b-[1.5px] border-foreground bg-transparent px-0.5 pb-px font-sans text-[12.5px] text-foreground tabular-nums",
  focusRing,
);

/**
 * The Custom repeat form: "Repeat every [2] weeks, on M T W T F S S, ends
 * never / on a day / after n times". Done is offered once the repeat is
 * whole: a count of 1 to 99, a weekday for a weekly one, an end day on or
 * after the first day, and 1 to 999 times.
 */
function CustomForm({
  start,
  day,
  onDone,
  onCancel,
}: {
  start: CustomRepeat;
  day: LocalDate;
  onDone: (repeat: CustomRepeat) => void;
  onCancel: () => void;
}) {
  const [repeat, setRepeat] = useState(start);
  // The counts as typed, so a field can be emptied on the way to a new number.
  const [every, setEvery] = useState(String(start.every));
  const [times, setTimes] = useState(start.ends.kind === "after" ? String(start.ends.times) : "10");
  const [until, setUntil] = useState(start.ends.kind === "on" ? start.ends.day : day);
  const done: CustomRepeat = {
    ...repeat,
    every: Number(every),
    ends:
      repeat.ends.kind === "after"
        ? { kind: "after", times: Number(times) }
        : repeat.ends.kind === "on"
          ? { kind: "on", day: until }
          : repeat.ends,
  };
  const whole = isRepeatChoice(done, day);
  const change = (changes: Partial<CustomRepeat>) => setRepeat((current) => ({ ...current, ...changes }));
  const plural = Number(every) === 1 ? "" : "s";
  const rule = whole ? ruleOfChoice(done, day) : null;
  return (
    <div
      role="dialog"
      aria-label="Custom repeat"
      className="absolute top-full left-0 z-30 mt-1 flex w-[320px] max-w-[calc(100vw-3rem)] flex-col gap-3 rounded-2xl border border-border bg-background p-4 font-serif text-sm text-muted-foreground not-italic shadow-[0_10px_26px_var(--panel-shadow)]"
      onKeyDown={(key) => {
        if (key.key === "Enter" && whole && (key.target as HTMLElement).tagName === "INPUT") {
          key.preventDefault();
          onDone(done);
        }
      }}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="italic">Repeat every</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={99}
          aria-label="Repeat every how many"
          autoFocus
          className={cn(fieldClass, "w-10")}
          value={every}
          onChange={(change) => setEvery(change.currentTarget.value)}
        />
        <span role="group" aria-label="Days, weeks, months or years" className="flex gap-2">
          {UNITS.map((unit) => (
            <Choice key={unit} pressed={repeat.unit === unit} onClick={() => change({ unit })}>
              {unit}
              {plural}
            </Choice>
          ))}
        </span>
      </div>

      {repeat.unit === "week" && (
        <div role="group" aria-label="On these days" className="flex items-center gap-1.5">
          <span className="mr-1 italic">on</span>
          {WEEK.map((weekday) => {
            const on = repeat.weekdays.includes(weekday);
            return (
              <button
                key={weekday}
                type="button"
                aria-pressed={on}
                aria-label={weekdayName(weekday, "long")}
                className={cn(
                  "grid size-[26px] place-items-center rounded-full border-[1.5px] font-sans text-[11.5px] not-italic transition-colors",
                  focusRing,
                  on ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground",
                )}
                onClick={() =>
                  change({
                    weekdays: on ? repeat.weekdays.filter((other) => other !== weekday) : [...repeat.weekdays, weekday],
                  })
                }
              >
                {weekdayName(weekday, "narrow")}
              </button>
            );
          })}
        </div>
      )}

      {repeat.unit === "month" && (
        <div role="group" aria-label="Which day of the month" className="flex flex-wrap gap-x-3 gap-y-1">
          {(["date", "weekday"] as const).map((monthly) => (
            <Choice key={monthly} pressed={repeat.monthly === monthly} onClick={() => change({ monthly })}>
              {describeRule(ruleOfChoice({ ...fresh(day), unit: "month", monthly }, day), day).replace(/^Monthly /, "")}
            </Choice>
          ))}
        </div>
      )}

      <div role="group" aria-label="Ends" className="flex flex-col gap-1.5">
        <span className="italic">Ends</span>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <Choice pressed={repeat.ends.kind === "never"} onClick={() => change({ ends: { kind: "never" } })}>
            never
          </Choice>
          <span className="inline-flex items-baseline gap-1.5">
            <Choice pressed={repeat.ends.kind === "on"} onClick={() => change({ ends: { kind: "on", day: until } })}>
              on
            </Choice>
            {repeat.ends.kind === "on" && (
              <input
                type="date"
                aria-label="Last day"
                min={day}
                className={fieldClass}
                value={until}
                onChange={(change) => setUntil(change.currentTarget.value)}
              />
            )}
          </span>
          <span className="inline-flex items-baseline gap-1.5">
            <Choice
              pressed={repeat.ends.kind === "after"}
              onClick={() => change({ ends: { kind: "after", times: Number(times) || 10 } })}
            >
              after
            </Choice>
            {repeat.ends.kind === "after" && (
              <>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={999}
                  aria-label="How many times"
                  className={cn(fieldClass, "w-12")}
                  value={times}
                  onChange={(change) => setTimes(change.currentTarget.value)}
                />
                <span className="italic">{Number(times) === 1 ? "time" : "times"}</span>
              </>
            )}
          </span>
        </div>
      </div>

      <p aria-live="polite" className="italic">
        {rule === null ? "Not whole yet: a number from 1, a day of the week, and no end before it starts." : describeRule(rule, day)}
      </p>

      <div className="flex justify-end gap-4">
        <button type="button" className={cn("rounded italic hover:text-foreground", focusRing)} onClick={onCancel}>
          Back
        </button>
        <button
          type="button"
          disabled={!whole}
          className={cn("rounded text-link italic hover:text-link-hover disabled:text-faint disabled:hover:text-faint", focusRing)}
          onClick={() => onDone(done)}
        >
          Done
        </button>
      </div>
    </div>
  );
}
