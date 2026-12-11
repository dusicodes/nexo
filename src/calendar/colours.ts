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

/** Each colour's hue on the colour wheel, in degrees. */
const HUES: Record<CalendarColour, number> = { clay: 15, ochre: 42, moss: 105, sea: 205, plum: 310 };

/**
 * The Calendar colour nearest to another calendar's `#rrggbb`, so a Calendar
 * from outside keeps its look within nexo's own palette. Greys, and anything
 * unreadable, get the default.
 */
export function nearestColour(hex: string | undefined): CalendarColour {
  const parts = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex ?? "");
  if (parts === null) {
    return NEXO_COLOUR;
  }
  const [r, g, b] = parts.slice(1).map((part) => parseInt(part, 16));
  const max = Math.max(r, g, b);
  const spread = max - Math.min(r, g, b);
  if (spread < 20) {
    return NEXO_COLOUR;
  }
  const sixths = max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const hue = (sixths * 60 + 360) % 360;
  const away = (colour: CalendarColour) => Math.min(Math.abs(HUES[colour] - hue), 360 - Math.abs(HUES[colour] - hue));
  return CALENDAR_COLOURS.reduce((best, colour) => (away(colour) < away(best) ? colour : best));
}
