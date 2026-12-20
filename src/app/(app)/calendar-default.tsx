"use client";

import { cn } from "cn";
import { NEXO_CALENDAR_ID } from "@/calendar/colours";
import { googleTargets, mainGoogleTarget, type DefaultFallback } from "@/calendar/targets";
import type { AccountCalendar, NexoCalendar } from "@/calendars/calendars";
import { CalendarPicker } from "./calendar-picker";
import type { useCalendars } from "./use-calendars";

/**
 * Where new Events go (GLOSSARY.md, Default calendar; ADR-0006): nexo's own
 * Calendar or Google, and which Google calendar. Shown once a Google calendar
 * can take Events; it starts on nexo.
 */

const FALLBACK: Record<DefaultFallback, string> = {
  gone: "Your default Google calendar is gone, so new Events go to nexo. Choose another.",
  "read-only": "nexo can't add Events to your default Google calendar, so new Events go to nexo.",
  reconnect: "Google stopped letting nexo in, so new Events go to nexo until you connect the account again.",
  hidden: "Your default Google calendar is switched off, so new Events go to nexo.",
};

export function DefaultCalendarChoice({ calendars }: { calendars: ReturnType<typeof useCalendars> }) {
  const all = calendars.calendars ?? [];
  const targets = googleTargets(all);
  const onGoogle = calendars.chosenDefault !== NEXO_CALENDAR_ID;
  if (targets.length === 0 && !onGoogle) {
    return null;
  }
  const main = mainGoogleTarget(all);
  // The chosen calendar stays listed while it cannot take Events, so the choice shows as it is.
  const chosen = all.find(
    (calendar): calendar is AccountCalendar => calendar.kind === "account" && calendar.id === calendars.chosenDefault,
  );
  const options: (NexoCalendar | AccountCalendar)[] =
    chosen === undefined || targets.includes(chosen) ? targets : [chosen, ...targets];
  const fallback = calendars.defaultTarget.fallback;
  const toggle = (google: boolean) =>
    google
      ? main !== null && calendars.chooseDefault(main.id)
      : calendars.chooseDefault(NEXO_CALENDAR_ID);

  return (
    <div className="mt-3">
      <div
        role="group"
        aria-label="Where new Events go"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-sm text-muted-foreground italic"
      >
        <span>New Events go to</span>
        {[false, true].map((google) => (
          <button
            key={String(google)}
            type="button"
            aria-pressed={onGoogle === google}
            disabled={google && main === null}
            className={cn(
              "border-b-[1.5px] pb-0.5 italic transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
              onGoogle === google
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onGoogle !== google && toggle(google)}
          >
            {google ? "Google" : "nexo"}
          </button>
        ))}
        {onGoogle && options.length > 0 && (
          <CalendarPicker
            label="Default calendar"
            value={calendars.chosenDefault}
            options={options}
            onChoose={calendars.chooseDefault}
          />
        )}
      </div>
      {fallback !== null && <p className="mt-1 font-serif text-[13px] text-faint italic">{FALLBACK[fallback]}</p>}
    </div>
  );
}
