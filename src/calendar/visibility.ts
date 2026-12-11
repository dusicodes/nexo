/**
 * Whether a Calendar's entries show: its own switch, and for a Calendar from a
 * Calendar account also the account's. Free of the database so the browser can
 * import it.
 */
import type { OwnerCalendar } from "@/calendars/calendars";

export function isVisible(calendar: OwnerCalendar): boolean {
  return calendar.shown && (calendar.kind !== "account" || calendar.accountShown);
}
