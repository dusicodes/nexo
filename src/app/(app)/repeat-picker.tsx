"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { repeatLabel, REPEATS, type Repeat } from "@/calendar/repeat";
import type { LocalDate } from "@/tasks/local-date";

/**
 * The Repeat menu (issue #53): the six presets, worded for the day an Event
 * first happens on ("Weekly on Tuesday"). A rule made elsewhere that is none
 * of them shows as "Custom repeat", which the menu cannot choose. Built like
 * CalendarPicker, so it can sit beside a new Event's title: its controls are
 * marked `data-keeps-title` when `keepsTitle` is set.
 */

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function RepeatPicker({
  label,
  value,
  day,
  onChoose,
  keepsTitle = false,
}: {
  label: string;
  value: Repeat | "custom";
  /** The Event's first day, which the presets' words are for. */
  day: LocalDate;
  onChoose: (repeat: Repeat) => void;
  /** True beside a new Event's title, which stays open while a repeat is chosen. */
  keepsTitle?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const chosen = repeatLabel(value, day);
  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        aria-label={`${label}: ${chosen}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-keeps-title={keepsTitle || undefined}
        className={cn(
          "inline-flex max-w-[260px] items-center gap-1.5 rounded border-b-[1.5px] border-foreground pb-px font-sans text-[12.5px] text-foreground not-italic",
          focusRing,
        )}
        onClick={() => setOpen((shown) => !shown)}
      >
        <span className="truncate">{chosen}</span>
        <span aria-hidden="true" className="text-[11px] text-muted-foreground">
          ▾
        </span>
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute top-full left-0 z-30 mt-1 flex w-[260px] max-w-[calc(100vw-3rem)] flex-col gap-0.5 rounded-2xl border border-border bg-background p-2 shadow-[0_10px_26px_var(--panel-shadow)]"
        >
          {REPEATS.map((repeat) => (
            <button
              key={repeat}
              type="button"
              role="option"
              aria-selected={repeat === value}
              data-keeps-title={keepsTitle || undefined}
              className={cn(
                "w-full min-w-0 truncate rounded-lg px-2 py-1 text-left font-sans text-[12.5px] not-italic hover:bg-muted",
                focusRing,
                repeat === value ? "text-foreground" : "text-muted-foreground",
              )}
              onClick={() => {
                setOpen(false);
                onChoose(repeat);
              }}
            >
              {repeatLabel(repeat, day)}
            </button>
          ))}
          {value === "custom" && (
            <p className="px-2 pt-1 font-serif text-xs text-faint italic">
              Its custom repeat was made in Google; choosing one here replaces it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
