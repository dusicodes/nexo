/**
 * The colours a Calendar can have (GLOSSARY.md, Calendar). Each names a theme
 * token in globals.css (`--calendar-<colour>`) with a value for both themes,
 * and is what the database stores. Free of the database so the browser can
 * import it.
 */
export const CALENDAR_COLOURS = ["clay", "moss", "sea", "plum", "ochre"] as const;

export type CalendarColour = (typeof CALENDAR_COLOURS)[number];

export function isCalendarColour(value: unknown): value is CalendarColour {
  return CALENDAR_COLOURS.includes(value as CalendarColour);
}

/** The id of nexo's own Calendar, the default one, which is always there. */
export const NEXO_CALENDAR_ID = "nexo";

/** nexo's own Calendar starts clay, the colour its Events have had since #41; the owner can change it. */
export const NEXO_COLOUR: CalendarColour = "clay";

/** The first colour no Calendar has yet, so a new one stands apart; once all are taken, they repeat. */
export function nextColour(taken: CalendarColour[]): CalendarColour {
  return (
    CALENDAR_COLOURS.find((colour) => !taken.includes(colour)) ??
    CALENDAR_COLOURS[taken.length % CALENDAR_COLOURS.length]
  );
}
