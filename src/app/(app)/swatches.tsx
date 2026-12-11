"use client";

import { cn } from "cn";
import { CALENDAR_COLOURS, type CalendarColour } from "@/calendar/colours";

/** The Calendar colours to choose from, as a row of dots. */
export function Swatches({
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
