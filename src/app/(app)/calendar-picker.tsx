"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import type { AccountCalendar, NexoCalendar } from "@/calendars/calendars";

/**
 * Choosing a Calendar for Events (ADR-0006): nexo's own first, then each
 * Google account's writable calendars under its address, each with its
 * colour. A disclosure button and a list of buttons, so it can sit beside a
 * new Event's title: a control marked `data-keeps-title` does not end the
 * title it takes the focus from (see TitleInput in calendar-events.tsx).
 */

export type PickableCalendar = NexoCalendar | AccountCalendar;

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Swatch({ colour }: { colour: string }) {
  return (
    <span data-calendar-colour={colour} aria-hidden="true" className="block size-2 shrink-0 rounded-full bg-(--calendar)" />
  );
}

export function CalendarPicker({
  label,
  value,
  options,
  onChoose,
  keepsTitle = false,
}: {
  label: string;
  value: string;
  options: PickableCalendar[];
  onChoose: (id: string) => void;
  /** True beside a new Event's title, which stays open while a Calendar is chosen. */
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

  const chosen = options.find((calendar) => calendar.id === value);
  const nexo = options.filter((calendar): calendar is NexoCalendar => calendar.kind === "nexo");
  const google = options.filter((calendar): calendar is AccountCalendar => calendar.kind === "account");
  const accounts = [...new Set(google.map((calendar) => calendar.account))];
  const option = (calendar: PickableCalendar) => (
    <button
      key={calendar.id}
      type="button"
      role="option"
      aria-selected={calendar.id === value}
      data-keeps-title={keepsTitle || undefined}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left font-sans text-[12.5px] not-italic hover:bg-muted",
        focusRing,
        calendar.id === value ? "text-foreground" : "text-muted-foreground",
      )}
      onClick={() => {
        setOpen(false);
        onChoose(calendar.id);
      }}
    >
      <Swatch colour={calendar.colour} />
      <span className="truncate">{calendar.name}</span>
    </button>
  );

  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        aria-label={`${label}: ${chosen?.name ?? "choose a calendar"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-keeps-title={keepsTitle || undefined}
        className={cn(
          "inline-flex max-w-[240px] items-center gap-1.5 rounded border-b-[1.5px] border-foreground pb-px font-sans text-[12.5px] text-foreground not-italic",
          focusRing,
        )}
        onClick={() => setOpen((shown) => !shown)}
      >
        {chosen !== undefined && <Swatch colour={chosen.colour} />}
        <span className="truncate">{chosen?.name ?? "Choose a calendar"}</span>
        <span aria-hidden="true" className="text-[11px] text-muted-foreground">
          ▾
        </span>
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute top-full left-0 z-30 mt-1 flex max-h-[min(360px,50vh)] w-[260px] max-w-[calc(100vw-3rem)] flex-col gap-0.5 overflow-y-auto rounded-2xl border border-border bg-background p-2 shadow-[0_10px_26px_var(--panel-shadow)]"
        >
          {nexo.map(option)}
          {accounts.map((account) => (
            <div key={account} role="group" aria-label={account} className="mt-1 flex flex-col gap-0.5">
              <span className="truncate px-2 pt-1 font-serif text-xs text-faint italic">{account}</span>
              {google.filter((calendar) => calendar.account === account).map(option)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
